import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Pool as PgPool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";
import { readAccountDeletionProcessors } from "../services/api/src/cp2/account-deletion-processors";
import { transactionPool } from "../services/api/src/edge-transaction-pool";
import { createEdgeSmsErasureService } from "../services/api/src/edge-store-dependencies";
import { createCp2Store, type AccountDeletionProcessor } from "../services/api/src/cp2/store";
import { readSmsGatewayConfig } from "../services/api/src/messaging/sms-gateway/config";
import {
  createPostgresSmsGatewayRepository,
  smsGatewayDatabaseFromPool
} from "../services/api/src/messaging/sms-gateway/postgres-repository";
import {
  addCounts,
  createInMemorySmsGatewayRepository,
  type SmsGatewayRepository
} from "../services/api/src/messaging/sms-gateway/repository";
import {
  SmsErasurePendingError,
  SmsGatewayService,
  smsCompanionDeletionProcessorId,
  smsErasureFullTimeoutAfterMs,
  smsErasureGiveUpMs,
  type SmsCanonicalSink
} from "../services/api/src/messaging/sms-gateway/service";
import {
  FakeAndroidSmsGateway,
  fakePrivateBaseUrl,
  fakePrivateServerUrl,
  fakeRegistrationToken
} from "./fixtures/fake-android-sms-gateway";

/**
 * Account and shop purges erase the SMS companion's rows (migration 147), which live outside the
 * CP2 snapshot. Set SMS_GATEWAY_SUITE_DATABASE_URL to a THROWAWAY database to run the repository
 * cases against PostgreSQL; it truncates the sms_* tables before every test.
 */
const suiteDatabaseUrl = process.env.SMS_GATEWAY_SUITE_DATABASE_URL;
let suitePool: PgPool | null = null;
if (suiteDatabaseUrl) {
  const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
  const { Pool } = requireApi("pg") as { Pool: typeof PgPool };
  suitePool = new Pool({ connectionString: suiteDatabaseUrl, max: 4 });
  beforeAll(async () => {
    for (const migration of ["147_sms_gateway_companion.sql", "148_sms_gateway_erasure.sql"])
      await suitePool!.query(
        await readFile(new URL(`../infra/db/migrations/${migration}`, import.meta.url), "utf8")
      );
  });
  beforeEach(async () => {
    await suitePool!.query(
      "truncate sms_gateway_connections, sms_gateway_audit_events, sms_erasure_tallies cascade"
    );
  });
  afterAll(async () => {
    await suitePool!.end();
  });
}

const credentialKey = "test-credential-key-0123456789-abcdefghijklmnop";
const ownerA = { accountId: "acct-a", userId: "user-a" };
const ownerB = { accountId: "acct-b", userId: "user-b" };
const shopA = "biz-a";
const shopB = "biz-b";
const owners: Record<string, string> = { [shopA]: ownerA.accountId, [shopB]: ownerB.accountId };

const sink: SmsCanonicalSink = {
  accountForBusiness: (id) => owners[id] ?? null,
  applyDeliveryState: () => undefined,
  ingestInbound: () => null
};

function environment(overrides: Record<string, string> = {}) {
  return {
    SMS_GATEWAY_ENABLED: "true",
    SMS_GATEWAY_PRIVATE_MODE_ENABLED: "true",
    SMS_BACKGROUND_DISPATCH_ENABLED: "true",
    SMS_AGENT_DISPATCH_ENABLED: "true",
    SMS_GATEWAY_PRIVATE_BASE_URL: fakePrivateBaseUrl,
    SMS_GATEWAY_PRIVATE_SERVER_URL: fakePrivateServerUrl,
    SMS_GATEWAY_PRIVATE_TOKEN: fakeRegistrationToken,
    SMS_GATEWAY_PUBLIC_API_URL: "https://api.grogoni.test",
    SMS_GATEWAY_CREDENTIAL_KEY: credentialKey,
    ...overrides
  };
}

function repositoryUnderTest(): SmsGatewayRepository {
  return suitePool === null
    ? createInMemorySmsGatewayRepository()
    : createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(suitePool));
}

function serviceOver(
  repository: SmsGatewayRepository,
  gateway: FakeAndroidSmsGateway,
  overrides: Record<string, string> = {},
  serviceSink: SmsCanonicalSink | undefined = sink
) {
  return new SmsGatewayService({
    config: readSmsGatewayConfig(environment(overrides)),
    repository,
    ...(serviceSink === undefined ? {} : { sink: serviceSink }),
    fetcher: gateway.fetch,
    resolveHost: async () => ["93.184.216.34"],
    production: true
  });
}

async function connect(
  service: SmsGatewayService,
  gateway: FakeAndroidSmsGateway,
  actor: { accountId: string; userId: string },
  businessId: string
) {
  const started = await service.startConnection(actor, {
    mode: "private",
    businessId,
    disclosureAccepted: true
  });
  const login = [...gateway.users.values()].at(-1)!.login;
  gateway.pairDevice(login);
  const polled = await service.pollPairing(
    actor,
    started.pairing!.pairingId,
    started.pairingToken!
  );
  expect(polled.completed).toBe(true);
  return login;
}

let sequence = 0;
async function sendAndAccept(
  service: SmsGatewayService,
  actor: { accountId: string },
  businessId: string
) {
  sequence += 1;
  const queued = await service.enqueue({
    accountId: actor.accountId,
    businessId,
    conversationId: `conv-${businessId}`,
    messageId: `msg-${businessId}-${sequence}`,
    idempotencyKey: `send-${businessId}-${sequence}`,
    recipient: "+254712345678",
    text: `Order ${sequence} is ready.`
  });
  return queued;
}

async function grant(service: SmsGatewayService, actor: typeof ownerA, businessId: string) {
  return service.createAgentGrant(actor, {
    businessId,
    agentId: "agent-1",
    categories: ["order_confirmation"],
    contacts: ["+254712345678"],
    conversationIds: [],
    simNumbers: [],
    maxPerHour: 5,
    maxPerDay: 20,
    maxSegmentsPerMessage: 2,
    maxSegmentsPerDay: 40,
    canReadConversations: false,
    expiresInDays: 7
  });
}

/** Two shops, each with a paired phone, a sent SMS, a queued SMS, a grant and audit rows. */
async function twoConnectedShops() {
  const gateway = new FakeAndroidSmsGateway();
  const repository = repositoryUnderTest();
  const service = serviceOver(repository, gateway);
  const loginA = await connect(service, gateway, ownerA, shopA);
  const loginB = await connect(service, gateway, ownerB, shopB);
  for (const [actor, shop] of [
    [ownerA, shopA],
    [ownerB, shopB]
  ] as const) {
    await sendAndAccept(service, actor, shop);
    await grant(service, actor, shop);
  }
  // Hands the queued rows to the gateway: they become accepted_by_gateway, still Pending there.
  expect(await service.dispatchDue()).toBe(2);
  for (const [actor, shop] of [
    [ownerA, shopA],
    [ownerB, shopB]
  ] as const)
    await sendAndAccept(service, actor, shop); // stays queued
  return { gateway, repository, service, loginA, loginB };
}

async function snapshotOf(repository: SmsGatewayRepository, accountId: string) {
  const connection = await repository.findActiveConnection(accountId);
  return {
    connection,
    dispatches:
      connection === null ? [] : await repository.listDispatchesForConnection(connection.id, 100),
    grants: await repository.listGrants(accountId),
    audit: await repository.listAudit(accountId, 100)
  };
}

const erasedNothing = {
  connections: 0,
  dispatches: 0,
  grants: 0,
  auditEvents: 0,
  upstreamAbandoned: 0,
  pendingConnections: 0
};

describe("SMS companion erasure: account scope", () => {
  it("releases the gateway and deletes every row the account owns, and nothing else", async () => {
    const { gateway, repository, service, loginA, loginB } = await twoConnectedShops();
    const before = await snapshotOf(repository, ownerA.accountId);
    expect(before.dispatches).toHaveLength(2);
    expect(before.grants).toHaveLength(1);
    expect(before.audit.length).toBeGreaterThan(0);
    const connectionId = before.connection!.id;
    const accepted = before.dispatches.find((row) => row.state === "accepted_by_gateway")!;
    expect(gateway.users.get(loginA)!.webhooks.size).toBeGreaterThan(0);
    // A delivery report for A's send, filed under B's connection: erased with A's outbox row.
    const crossEvent = {
      id: `${(await repository.findActiveConnection(ownerB.accountId))!.id}:cross-1`,
      connectionId: (await repository.findActiveConnection(ownerB.accountId))!.id,
      outboxId: accepted.id,
      kind: "sms:sent",
      state: null,
      occurredAt: new Date().toISOString(),
      receivedAt: new Date().toISOString()
    };
    expect(await repository.recordEvent(crossEvent)).toBe(true);
    const otherBefore = await snapshotOf(repository, ownerB.accountId);

    const result = await service.eraseAccount(ownerA.accountId);

    expect(result).toEqual({
      connections: 1,
      dispatches: 2,
      grants: 1,
      auditEvents: before.audit.length,
      upstreamAbandoned: 0,
      pendingConnections: 0
    });
    // Upstream: Grogoni's webhooks are gone and the not-yet-sent SMS is cancelled at the gateway.
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
    expect(gateway.users.get(loginA)!.messages.get(accepted.providerMessageId!)!.state).toBe(
      "Cancelled"
    );
    // Locally: nothing of the account is left, revoked or not.
    expect(await repository.getConnection(connectionId)).toBeNull();
    expect(await repository.listDevices(connectionId)).toEqual([]);
    for (const row of before.dispatches) expect(await repository.getDispatch(row.id)).toBeNull();
    expect(await repository.listGrants(ownerA.accountId)).toEqual([]);
    expect(await repository.listAudit(ownerA.accountId, 100)).toEqual([]);
    expect(await repository.recordEvent(crossEvent)).toBe(true); // it was deleted
    expect(service.readinessForBusiness(shopA)).toMatchObject({ present: false });
    // The other shop is untouched, upstream and locally.
    expect(gateway.users.get(loginB)!.webhooks.size).toBeGreaterThan(0);
    expect(await snapshotOf(repository, ownerB.accountId)).toEqual(otherBefore);
  });

  it("is idempotent: a retry after success erases nothing and calls no gateway", async () => {
    const { gateway, service } = await twoConnectedShops();
    await service.eraseAccount(ownerA.accountId);
    const requests = gateway.requests.length;
    expect(await service.eraseAccount(ownerA.accountId)).toEqual(erasedNothing);
    expect(gateway.requests.length).toBe(requests);
  });

  it("erases revoked connections too: a disconnected phone still left rows behind", async () => {
    const { repository, service } = await twoConnectedShops();
    const connectionId = (await repository.findActiveConnection(ownerA.accountId))!.id;
    await service.disconnect(ownerA);
    expect(await repository.getConnection(connectionId)).not.toBeNull();
    const result = await service.eraseAccount(ownerA.accountId);
    expect(result).toMatchObject({ connections: 1, upstreamAbandoned: 0 });
    expect(await repository.getConnection(connectionId)).toBeNull();
    expect(await repository.listAudit(ownerA.accountId, 100)).toEqual([]);
  });

  it("reports a phone disconnected while the gateway failed as abandoned, not released", async () => {
    const { gateway, service, loginA } = await twoConnectedShops();
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await service.disconnect(ownerA);
    // The credentials were destroyed on disconnect; the webhooks are still there.
    expect(gateway.users.get(loginA)!.webhooks.size).toBeGreaterThan(0);
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      upstreamAbandoned: 1,
      pendingConnections: 0
    });
  });

  it("owner disconnect stays best effort: a failed webhook listing still removes the phone", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    expect(gateway.users.get(loginA)!.devices).toHaveLength(1);
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await service.disconnect(ownerA);
    expect(gateway.users.get(loginA)!.devices).toHaveLength(0);
    expect((await repository.listAudit(ownerA.accountId, 1))[0]).toMatchObject({
      action: "connection.revoked",
      detail: { upstream: "retry", upstreamFailure: "webhook_list_failed" }
    });
  });

  it("a disconnect whose credentials cannot be opened fails and destroys nothing, as before", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    const before = (await repository.findActiveConnection(ownerA.accountId))!;
    // A different, valid key: sealing would succeed, but the stored credentials cannot be read.
    const otherKey = serviceOver(repository, gateway, {
      SMS_GATEWAY_CREDENTIAL_KEY: "another-credential-key-0123456789-abcdefghijk"
    });
    const requests = gateway.requests.length;
    await expect(otherKey.disconnect(ownerA)).rejects.toMatchObject({
      statusCode: 503,
      code: "sms_gateway_storage_unconfigured"
    });
    expect(gateway.requests.length).toBe(requests);
    expect(await repository.getConnection(before.id)).toEqual(before);
    // With the right key the account's purge can still clean up upstream.
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      upstreamAbandoned: 0
    });
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
  });

  it("gives a slow gateway the full timeout again from day 3, so it is released in time", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    const start = new Date("2026-12-01T00:00:00.000Z");
    // Day 0: the gateway is down, the cleanup fails and the window starts.
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await expect(service.eraseAccount(ownerA.accountId, start)).rejects.toBeInstanceOf(
      SmsErasurePendingError
    );
    // From now on it answers, but its webhook listing takes 2 s: longer than the 1.5 s retry
    // timeout, well inside the full 5 s.
    const fetch = gateway.fetch;
    const slow = serviceOver(repository, {
      ...gateway,
      fetch: (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        // Only the webhook listing is slow, which keeps the test short and far from the budget.
        const url = String(input instanceof Request ? input.url : input);
        if ((init?.method ?? "GET") !== "GET" || !url.endsWith("/webhooks"))
          return fetch(input, init);
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 2_000);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new TypeError("aborted"));
          });
        });
        return fetch(input, init);
      }) as typeof fetch
    } as FakeAndroidSmsGateway);
    // Day 1: still the short timeout, still pending.
    await expect(
      slow.eraseAccount(ownerA.accountId, new Date(start.getTime() + 86_400_000))
    ).rejects.toBeInstanceOf(SmsErasurePendingError);
    // Day 3 and later: the full timeout; the slow gateway is released, not abandoned.
    await expect(
      slow.eraseAccount(ownerA.accountId, new Date(start.getTime() + smsErasureFullTimeoutAfterMs))
    ).resolves.toMatchObject({ connections: 1, upstreamAbandoned: 0 });
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
  }, 15_000);

  it("one purge run shares a single gateway time budget across all its erasures", async () => {
    const { gateway, repository, service } = await twoConnectedShops();
    service.beginErasureRun(-1); // already spent
    const requests = gateway.requests.length;
    await expect(service.eraseAccount(ownerA.accountId)).rejects.toBeInstanceOf(
      SmsErasurePendingError
    );
    await expect(service.eraseAccount(ownerB.accountId)).rejects.toBeInstanceOf(
      SmsErasurePendingError
    );
    // No gateway call at all past the budget. Both are frozen, but their give-up window has not
    // started: nothing was tried.
    expect(gateway.requests.length).toBe(requests);
    for (const owner of [ownerA, ownerB]) {
      const [connection] = await repository.listConnectionsInScope({ accountId: owner.accountId });
      expect(connection!.suspendedAt).not.toBeNull();
      expect(connection!.erasurePendingSince ?? null).toBeNull();
    }
    service.endErasureRun();
    // Outside a run each erasure has its own budget again.
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      pendingConnections: 0
    });
  });

  it("never abandons a connection that was never tried, however long it waits", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    const start = new Date("2026-12-01T00:00:00.000Z");
    const requests = gateway.requests.length;
    for (const days of [0, 3, 8, 30]) {
      service.beginErasureRun(-1);
      await expect(
        service.eraseAccount(ownerA.accountId, new Date(start.getTime() + days * 86_400_000))
      ).rejects.toBeInstanceOf(SmsErasurePendingError);
      service.endErasureRun();
    }
    expect(gateway.requests.length).toBe(requests);
    expect(await repository.listConnectionsInScope({ accountId: ownerA.accountId })).toHaveLength(
      1
    );
    expect(gateway.users.get(loginA)!.webhooks.size).toBeGreaterThan(0);
    // The first real attempt starts the window; it succeeds here.
    await expect(
      service.eraseAccount(ownerA.accountId, new Date(start.getTime() + 31 * 86_400_000))
    ).resolves.toMatchObject({ connections: 1, upstreamAbandoned: 0 });
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
  });

  it("treats a cancel the gateway refuses with another 4xx as nothing left to cancel", async () => {
    const { gateway, service } = await twoConnectedShops();
    gateway.failNext(/^DELETE .*\/messages\//u, { kind: "status", status: 400 });
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      pendingConnections: 0
    });
  });

  it("keeps the rows and freezes the connection while the gateway is down, then retries", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    const before = await repository.findActiveConnection(ownerA.accountId);
    const queued = (await repository.listDispatchesForConnection(before!.id, 100)).find(
      (row) => row.state === "queued"
    )!;
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    const requests = gateway.requests.length;

    const failure = await service.eraseAccount(ownerA.accountId).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SmsErasurePendingError);
    expect((failure as SmsErasurePendingError).result).toMatchObject({
      connections: 0,
      pendingConnections: 1
    });
    // One call, not one per webhook, device and message: the gateway proved unreachable.
    expect(gateway.requests.length - requests).toBe(1);
    const frozen = (await repository.getConnection(before!.id))!;
    expect(frozen.suspendedAt).not.toBeNull();
    expect(frozen.erasurePendingSince).not.toBeNull();
    expect(frozen.webhookTokenHash).not.toBe(before!.webhookTokenHash);
    expect(await repository.findConnectionByWebhookTokenHash(before!.webhookTokenHash)).toBeNull();
    expect((await repository.getDispatch(queued.id))!.state).toBe("cancelled");
    expect(service.readinessForBusiness(shopA)).toMatchObject({ status: "unavailable" });
    expect((await repository.listAudit(ownerA.accountId, 5))[0]).toMatchObject({
      action: "erasure.upstream_pending",
      detail: { reason: "webhook_list_failed" }
    });
    expect(gateway.users.get(loginA)!.webhooks.size).toBeGreaterThan(0);

    // The gateway is back: the next purge removes the webhooks and erases everything.
    const retried = await service.eraseAccount(ownerA.accountId);
    expect(retried).toMatchObject({ connections: 1, pendingConnections: 0, upstreamAbandoned: 0 });
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
    expect(await repository.getConnection(before!.id)).toBeNull();
  });

  it("does not report success when listing works but a webhook delete fails", async () => {
    const { gateway, repository, service, loginA } = await twoConnectedShops();
    gateway.failNext(/^DELETE .*\/webhooks\//u, { kind: "status", status: 503 });
    await expect(service.eraseAccount(ownerA.accountId)).rejects.toBeInstanceOf(
      SmsErasurePendingError
    );
    expect(await repository.findActiveConnection(ownerA.accountId)).not.toBeNull();
    expect(gateway.users.get(loginA)!.webhooks.size).toBeGreaterThan(0);
  });

  it("treats an already-removed webhook (404) as released", async () => {
    const { gateway, service } = await twoConnectedShops();
    gateway.failNext(/^DELETE .*\/webhooks\//u, { kind: "status", status: 404 });
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      pendingConnections: 0
    });
  });

  it("abandons upstream cleanup at once when the gateway rejects the credentials", async () => {
    const { gateway, repository, service } = await twoConnectedShops();
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "status", status: 401 });
    await expect(service.eraseAccount(ownerA.accountId)).resolves.toMatchObject({
      connections: 1,
      upstreamAbandoned: 1,
      pendingConnections: 0
    });
    expect(await repository.findActiveConnection(ownerA.accountId)).toBeNull();
  });

  it("gives up on an unreachable gateway after the window and erases locally", async () => {
    const { gateway, repository, service } = await twoConnectedShops();
    const start = new Date("2026-12-01T00:00:00.000Z");
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await expect(service.eraseAccount(ownerA.accountId, start)).rejects.toBeInstanceOf(
      SmsErasurePendingError
    );
    // Still down a day later: still pending, and the first failure time is kept.
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await expect(
      service.eraseAccount(ownerA.accountId, new Date(start.getTime() + 24 * 60 * 60_000))
    ).rejects.toBeInstanceOf(SmsErasurePendingError);
    expect(
      (await repository.listConnectionsInScope({ accountId: ownerA.accountId }))[0]
    ).toMatchObject({ erasurePendingSince: start.toISOString() });
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    await expect(
      service.eraseAccount(ownerA.accountId, new Date(start.getTime() + smsErasureGiveUpMs))
    ).resolves.toMatchObject({ connections: 1, upstreamAbandoned: 1, pendingConnections: 0 });
    expect(await repository.findActiveConnection(ownerA.accountId)).toBeNull();
  });

  it("stops calling the gateway when the time budget runs out", async () => {
    const { gateway, repository } = await twoConnectedShops();
    const connection = (await repository.findActiveConnection(ownerA.accountId))!;
    // Every gateway call takes 6 s of the 20 s budget; the webhooks alone need more calls than that.
    expect(gateway.users.size).toBe(2);
    let clock = Date.now();
    const now = vi.spyOn(Date, "now").mockImplementation(() => clock);
    const fetch = gateway.fetch;
    const slow = serviceOver(repository, {
      ...gateway,
      fetch: (async (...args: Parameters<typeof fetch>) => {
        clock += 6_000;
        return fetch(...args);
      }) as typeof fetch
    } as FakeAndroidSmsGateway);
    const requests = gateway.requests.length;
    try {
      const failure = await slow.eraseAccount(ownerA.accountId).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(SmsErasurePendingError);
    } finally {
      now.mockRestore();
    }
    expect(gateway.requests.length - requests).toBeLessThanOrEqual(4);
    // Frozen until the next run; no call failed, so the give-up window does not start.
    const frozen = (await repository.getConnection(connection.id))!;
    expect(frozen.suspendedAt).not.toBeNull();
    expect(frozen.erasurePendingSince ?? null).toBeNull();
    expect((await repository.listAudit(ownerA.accountId, 1))[0]).toMatchObject({
      detail: { reason: "time_budget_exhausted" }
    });
  });

  it("works with the companion switched off", async () => {
    const { gateway, repository } = await twoConnectedShops();
    // What the purge job builds once SMS is turned off again: no flag, same tables and key.
    const disabled = serviceOver(repository, gateway, { SMS_GATEWAY_ENABLED: "false" });
    const result = await disabled.eraseAccount(ownerA.accountId);
    expect(result).toMatchObject({ connections: 1, dispatches: 2, pendingConnections: 0 });
    expect(await repository.findActiveConnection(ownerA.accountId)).toBeNull();
    expect(await repository.findActiveConnection(ownerB.accountId)).not.toBeNull();
  });

  it("without the credential key it cannot clean up upstream, so it waits instead of erasing", async () => {
    const { gateway, repository } = await twoConnectedShops();
    const keyless = serviceOver(repository, gateway, { SMS_GATEWAY_CREDENTIAL_KEY: "" });
    const start = new Date("2026-12-01T00:00:00.000Z");
    const requests = gateway.requests.length;
    const failure = await keyless
      .eraseAccount(ownerA.accountId, start)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SmsErasurePendingError);
    expect(
      (await repository.listAudit(ownerA.accountId, 100)).find(
        (entry) => entry.action === "erasure.upstream_pending"
      )
    ).toMatchObject({ detail: { reason: "credential_key_unavailable", since: null } });
    // Without a key nothing was tried, so it never ages: still pending long after the window.
    await expect(
      keyless.eraseAccount(ownerA.accountId, new Date(start.getTime() + smsErasureGiveUpMs * 2))
    ).rejects.toBeInstanceOf(SmsErasurePendingError);
    expect(gateway.requests.length).toBe(requests);
    expect(await repository.listConnectionsInScope({ accountId: ownerA.accountId })).toHaveLength(
      1
    );
  });
});

describe("SMS companion erasure: durable tally", () => {
  it("reports the running total per deletion request, so a lost proof cannot understate", async () => {
    const { gateway, service } = await twoConnectedShops();
    // Attempt 1 abandons upstream cleanup (credentials rejected) and erases the rows; suppose
    // its deletion proof is then never saved.
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "status", status: 401 });
    const first = await service.eraseAccount(ownerA.accountId, new Date(), {
      tallyKey: "request-1"
    });
    expect(first).toMatchObject({ connections: 1, upstreamAbandoned: 1 });
    // Attempt 2 finds nothing left, yet reports what attempt 1 did.
    const second = await service.eraseAccount(ownerA.accountId, new Date(), {
      tallyKey: "request-1"
    });
    expect(second).toEqual({ ...first, pendingConnections: 0 });
    // Another request keeps its own tally.
    await expect(
      service.eraseAccount(ownerB.accountId, new Date(), { tallyKey: "request-2" })
    ).resolves.toMatchObject({ connections: 1, upstreamAbandoned: 0 });
  });
});

describe("SMS companion erasure: shop scope", () => {
  it("erases connections bound to the purged shop and rows recorded for it", async () => {
    const { gateway, repository, service, loginA, loginB } = await twoConnectedShops();
    const otherBefore = await snapshotOf(repository, ownerB.accountId);
    const result = await service.eraseBusinesses([shopA, "biz-never-connected"]);
    expect(result).toMatchObject({ connections: 1, dispatches: 2, grants: 1 });
    expect(gateway.users.get(loginA)!.webhooks.size).toBe(0);
    expect(await repository.findActiveConnection(ownerA.accountId)).toBeNull();
    expect(gateway.users.get(loginB)!.webhooks.size).toBeGreaterThan(0);
    expect(await snapshotOf(repository, ownerB.accountId)).toEqual(otherBefore);
  });

  it("erases the shops it can and leaves a shop whose gateway is down for the next run", async () => {
    const { gateway, repository, service } = await twoConnectedShops();
    gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    const result = await service.eraseBusinesses([shopA, shopB]);
    expect(result).toMatchObject({ connections: 1, pendingConnections: 1 });
    const left = [
      await repository.findActiveConnection(ownerA.accountId),
      await repository.findActiveConnection(ownerB.accountId)
    ].filter((connection) => connection !== null);
    expect(left).toHaveLength(1);
    expect(left[0]!.erasurePendingSince).not.toBeNull();
    // Its outbox and grants are kept with it for the retry.
    expect(await repository.listGrants(left[0]!.accountId)).toHaveLength(1);
    const retried = await service.eraseBusinesses([shopA, shopB]);
    expect(retried).toMatchObject({ connections: 1, pendingConnections: 0 });
  });

  it("does nothing for an empty list", async () => {
    const { gateway, service } = await twoConnectedShops();
    const requests = gateway.requests.length;
    expect(await service.eraseBusinesses([])).toEqual(erasedNothing);
    expect(gateway.requests.length).toBe(requests);
  });
});

describe("SMS companion erasure: CP2 purges", () => {
  const purgeAt = () => new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);

  async function ownerWithConnectedShop(
    options: { failErase?: number; processors?: AccountDeletionProcessor[] } = {}
  ) {
    const store = createCp2Store(
      options.processors === undefined ? {} : { accountDeletionProcessors: options.processors }
    );
    const gateway = new FakeAndroidSmsGateway();
    const inner = createInMemorySmsGatewayRepository();
    let failures = options.failErase ?? 0;
    const repository: SmsGatewayRepository = {
      ...inner,
      // Bound to this wrapper, so erasures inside the transaction hit the failing eraseScope.
      async inTransaction(work) {
        return work(repository);
      },
      async eraseScope(scope) {
        if (failures > 0) {
          failures -= 1;
          throw new Error("database unavailable");
        }
        return inner.eraseScope(scope);
      }
    };
    // No sink here: buildApi attaches the store as the sink, as in production.
    const smsGateway = serviceOver(repository, gateway, {}, undefined);
    const app = buildApi({ cp2: { store, smsGateway } });
    const signup = await app.inject({
      method: "POST",
      url: "/auth/pin/signup",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ method: "phone", contact: "+254700000911", pin: "3927" })
    });
    expect(signup.statusCode).toBe(200);
    const body = signup.json<{
      account: { id: string };
      user?: { id: string };
      session: { id: string };
    }>();
    const setCookie = signup.headers["set-cookie"];
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)!.split(";")[0]!;
    const created = await app.inject({
      method: "POST",
      url: "/businesses",
      headers: { "content-type": "application/json", cookie },
      payload: JSON.stringify({ name: "SMS Purge Shop", language: "en" })
    });
    expect(created.statusCode).toBe(200);
    const business = created.json<{ business: { id: string; grogoniId: string } }>().business;
    const actor = { accountId: body.account.id, userId: body.user?.id ?? "owner-user" };
    await connect(smsGateway, gateway, actor, business.id);
    await sendAndAccept(smsGateway, actor, business.id);
    return {
      app,
      store,
      gateway,
      repository,
      smsGateway,
      actor,
      business,
      cookie,
      sessionId: body.session.id
    };
  }

  async function post(app: ReturnType<typeof buildApi>, url: string, cookie: string, payload = {}) {
    const response = await app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", cookie },
      payload: JSON.stringify(payload)
    });
    expect(response.statusCode).toBe(200);
    return response.json<Record<string, unknown>>();
  }

  it("an account purge erases the SMS companion and records its receipt in the proof", async () => {
    const ctx = await ownerWithConnectedShop();
    ctx.store.requestAccountDeletion({
      sessionId: ctx.sessionId,
      businessId: ctx.business.id,
      deletion: { confirmation: "DELETE", reason: "SMS erasure" }
    });
    const summary = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(summary).toMatchObject({ completed: 1, partiallyFailed: 0 });
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).toBeNull();
    expect(await ctx.repository.listAudit(ctx.actor.accountId, 100)).toEqual([]);
    const receipt = ctx.store
      .snapshot()
      .accountDeletionProofs?.[0]?.processorReceipts.find(
        (entry) => entry.processorId === smsCompanionDeletionProcessorId
      );
    expect(receipt).toMatchObject({ status: "completed", attempts: 1 });
    expect(receipt?.externalReference).toMatch(
      /^connections=1;dispatches=1;grants=0;audit=[1-9]\d*;upstream_abandoned=0$/u
    );
    // The proof carries counts only: no phone number, no account id.
    expect(JSON.stringify(ctx.store.snapshot().accountDeletionProofs)).not.toContain("+2547");
    await ctx.app.close();
  });

  it("a failed SMS erase leaves the account PARTIALLY_FAILED and the retry completes it", async () => {
    const ctx = await ownerWithConnectedShop({ failErase: 1 });
    ctx.store.requestAccountDeletion({
      sessionId: ctx.sessionId,
      businessId: ctx.business.id,
      deletion: { confirmation: "DELETE", reason: "SMS erasure retry" }
    });
    const first = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(first).toMatchObject({ completed: 0, partiallyFailed: 1 });
    // Nothing local was deleted while a data holder failed.
    expect(ctx.store.snapshot().businesses).toHaveLength(1);
    const second = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(second).toMatchObject({ completed: 1, partiallyFailed: 0 });
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).toBeNull();
    const receipt = ctx.store
      .snapshot()
      .accountDeletionProofs?.[0]?.processorReceipts.find(
        (entry) => entry.processorId === smsCompanionDeletionProcessorId
      );
    expect(receipt).toMatchObject({ status: "completed", attempts: 2 });
    await ctx.app.close();
  });

  it("a shop purge is followed by erasing that shop's SMS companion, idempotently", async () => {
    const ctx = await ownerWithConnectedShop();
    const deletion = await post(
      ctx.app,
      `/businesses/${ctx.business.id}/shop-deletion/request`,
      ctx.cookie,
      { shopId: ctx.business.grogoniId }
    );
    await post(
      ctx.app,
      `/businesses/${ctx.business.id}/shop-deletion/${(deletion.request as { id: string }).id}/finalize`,
      ctx.cookie,
      { pin: "3927", acknowledgement: true, idempotencyKey: "close-sms-shop" }
    );
    expect(await ctx.store.purgeSmsCompanionDataForPurgedShops()).toMatchObject({
      connections: 0
    });
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).not.toBeNull();

    expect(ctx.store.purgeExpiredShopDeletions(purgeAt())).toBe(1);
    expect(await ctx.store.purgeSmsCompanionDataForPurgedShops()).toMatchObject({
      connections: 1,
      dispatches: 1
    });
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).toBeNull();
    expect(await ctx.store.purgeSmsCompanionDataForPurgedShops()).toMatchObject({
      connections: 0,
      dispatches: 0
    });
    await ctx.app.close();
  });

  it("an account whose gateway is down stays PARTIALLY_FAILED, frozen, until cleanup succeeds", async () => {
    const ctx = await ownerWithConnectedShop();
    ctx.store.requestAccountDeletion({
      sessionId: ctx.sessionId,
      businessId: ctx.business.id,
      deletion: { confirmation: "DELETE", reason: "Gateway down" }
    });
    ctx.gateway.failNext(/^GET .*\/webhooks$/u, { kind: "network" });
    const first = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(first).toMatchObject({ completed: 0, partiallyFailed: 1 });
    expect(ctx.store.snapshot().businesses).toHaveLength(1);
    const frozen = (
      await ctx.repository.listConnectionsInScope({
        accountId: ctx.actor.accountId
      })
    )[0]!;
    expect(frozen.suspendedAt).not.toBeNull();
    const second = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(second).toMatchObject({ completed: 1, partiallyFailed: 0 });
    expect(await ctx.repository.getConnection(frozen.id)).toBeNull();
    expect([...ctx.gateway.users.values()].every((user) => user.webhooks.size === 0)).toBe(true);
    await ctx.app.close();
  });

  it("re-runs the SMS erasure on every attempt: a phone paired between attempts goes too", async () => {
    let brevoDown = true;
    const ctx = await ownerWithConnectedShop({
      processors: [
        {
          id: "brevo",
          async deleteAccount() {
            if (brevoDown) throw new Error("Brevo unavailable");
            return { externalReference: "brevo-ok" };
          }
        }
      ]
    });
    ctx.store.requestAccountDeletion({
      sessionId: ctx.sessionId,
      businessId: ctx.business.id,
      deletion: { confirmation: "DELETE", reason: "Retry with a new phone" }
    });
    const first = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(first).toMatchObject({ partiallyFailed: 1 });
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).toBeNull();
    // Between attempts the owner pairs a phone again.
    await connect(ctx.smsGateway, ctx.gateway, ctx.actor, ctx.business.id);
    expect(await ctx.repository.findActiveConnection(ctx.actor.accountId)).not.toBeNull();
    brevoDown = false;
    const second = await ctx.store.purgeExpiredAccountDeletions(purgeAt());
    expect(second).toMatchObject({ completed: 1 });
    expect(await ctx.repository.listConnectionsInScope({ accountId: ctx.actor.accountId })).toEqual(
      []
    );
    const receipt = ctx.store
      .snapshot()
      .accountDeletionProofs?.[0]?.processorReceipts.find(
        (entry) => entry.processorId === smsCompanionDeletionProcessorId
      );
    expect(receipt).toMatchObject({ status: "completed", attempts: 2 });
    await ctx.app.close();
  });

  it("keeps an abandoned upstream cleanup on the proof when a later attempt finds nothing", async () => {
    let brevoDown = true;
    const ctx = await ownerWithConnectedShop({
      processors: [
        {
          id: "brevo",
          async deleteAccount() {
            if (brevoDown) throw new Error("Brevo unavailable");
            return { externalReference: "brevo-ok" };
          }
        }
      ]
    });
    ctx.store.requestAccountDeletion({
      sessionId: ctx.sessionId,
      businessId: ctx.business.id,
      deletion: { confirmation: "DELETE", reason: "Abandoned then retried" }
    });
    // Attempt 1: the gateway rejects the credentials (abandoned), and Brevo is down.
    ctx.gateway.failNext(/^GET .*\/webhooks$/u, { kind: "status", status: 401 });
    expect(await ctx.store.purgeExpiredAccountDeletions(purgeAt())).toMatchObject({
      partiallyFailed: 1
    });
    brevoDown = false;
    expect(await ctx.store.purgeExpiredAccountDeletions(purgeAt())).toMatchObject({
      completed: 1
    });
    const proof = ctx.store.snapshot().accountDeletionProofs?.[0];
    expect(proof?.status).toBe("COMPLETED");
    const receipt = proof?.processorReceipts.find(
      (entry) => entry.processorId === smsCompanionDeletionProcessorId
    );
    expect(receipt?.externalReference).toMatch(/^connections=1;.*;upstream_abandoned=1$/u);
    await ctx.app.close();
  });

  it("adds erasure counts key by key, keeping keys from either side", () => {
    expect(
      addCounts(
        { connections: 1, dispatches: 2, legacy: 4, upstreamAbandoned: 1 },
        { connections: 1, grants: 1, upstreamAbandoned: 0 }
      )
    ).toEqual({ connections: 2, dispatches: 2, legacy: 4, grants: 1, upstreamAbandoned: 1 });
  });

  it("returns null when no companion is attached", async () => {
    expect(await createCp2Store().purgeSmsCompanionDataForPurgedShops()).toBeNull();
  });

  it("refuses a configured deletion processor that would shadow the built-in receipt", () => {
    expect(() =>
      readAccountDeletionProcessors({
        ACCOUNT_DELETION_PROCESSORS_JSON: JSON.stringify([
          { id: smsCompanionDeletionProcessorId, type: "brevo" }
        ]),
        BREVO_API_KEY: "test-key"
      })
    ).toThrow("reserved");
  });
});

describe.skipIf(suitePool === null)("SMS companion erasure: inside an Edge job transaction", () => {
  it("the Edge erasure service never falls back to the development key", async () => {
    // A connection sealed under the development key (a service with no key outside production).
    const gateway = new FakeAndroidSmsGateway();
    const repository = repositoryUnderTest();
    const development = new SmsGatewayService({
      config: readSmsGatewayConfig(environment({ SMS_GATEWAY_CREDENTIAL_KEY: "" })),
      repository,
      sink,
      fetcher: gateway.fetch,
      resolveHost: async () => ["93.184.216.34"],
      production: false
    });
    await connect(development, gateway, ownerA, shopA);
    const edge = createEdgeSmsErasureService(
      suitePool as unknown as Parameters<typeof createEdgeSmsErasureService>[0],
      environment({ SMS_GATEWAY_CREDENTIAL_KEY: "" })
    );
    const failure = await edge.eraseAccount(ownerA.accountId).catch((error: unknown) => error);
    // It refused to open the credentials at all. With the development key it would have opened
    // them and gone on to call the gateway (unreachable from here: "webhook_list_failed").
    expect(failure).toBeInstanceOf(SmsErasurePendingError);
    expect(
      (await repository.listAudit(ownerA.accountId, 100)).find(
        (entry) => entry.action === "erasure.upstream_pending"
      )
    ).toMatchObject({ detail: { reason: "credential_key_unavailable" } });
  });

  it("concurrent first writes to one tally both count", async () => {
    const repository = repositoryUnderTest();
    await Promise.all([
      repository.addErasureTally("request-concurrent", { connections: 1, upstreamAbandoned: 1 }),
      repository.addErasureTally("request-concurrent", { connections: 1, dispatches: 3 })
    ]);
    expect(await repository.addErasureTally("request-concurrent", {})).toEqual({
      connections: 2,
      dispatches: 3,
      upstreamAbandoned: 1
    });
  });

  it("a failing statement rolls back the erasure only; the job's transaction stays usable", async () => {
    const { gateway } = await twoConnectedShops();
    const client = await suitePool!.connect();
    try {
      await client.query("begin");
      const pool = transactionPool(client);
      const database = smsGatewayDatabaseFromPool(pool);
      // Poison the scope lookup, a plain query outside eraseScope's own savepoint, with a real
      // PostgreSQL error, as a statement timeout would.
      const poisoned = (sql: string) =>
        sql ===
        "select record, credential_envelope from sms_gateway_connections where account_id = $1";
      const failing = createPostgresSmsGatewayRepository({
        ...database,
        query: (sql, values) =>
          poisoned(sql) ? database.query("select 1/0", []) : database.query(sql, values),
        transaction: (work) =>
          database.transaction((inner) =>
            work({
              query: (sql, values) =>
                poisoned(sql) ? inner.query("select 1/0", []) : inner.query(sql, values)
            })
          )
      });
      const edge = serviceOver(failing, gateway);
      await expect(edge.eraseAccount(ownerA.accountId)).rejects.toThrow(/division by zero/u);
      // Without the savepoint this would fail with "current transaction is aborted".
      const alive = await client.query<{ ok: number }>("select 1 as ok");
      expect(alive.rows[0]!.ok).toBe(1);
      // Nothing of the erasure was applied.
      const kept = await client.query<{ n: string }>(
        "select count(*) as n from sms_gateway_connections where account_id = $1",
        [ownerA.accountId]
      );
      expect(Number(kept.rows[0]!.n)).toBe(1);
      await client.query("commit");
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release();
    }
  });
});
