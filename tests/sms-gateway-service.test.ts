import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Pool as PgPool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  readSmsGatewayConfig,
  type SmsGatewayConfig
} from "../services/api/src/messaging/sms-gateway/config";
import {
  createPostgresSmsGatewayRepository,
  smsGatewayDatabaseFromPool
} from "../services/api/src/messaging/sms-gateway/postgres-repository";
import { createInMemorySmsGatewayRepository } from "../services/api/src/messaging/sms-gateway/repository";
import {
  agentIdempotencyKey,
  SmsGatewayService,
  type SmsCanonicalSink
} from "../services/api/src/messaging/sms-gateway/service";
import { SmsWebhookError } from "../services/api/src/messaging/sms-gateway/webhook";
import {
  FakeAndroidSmsGateway,
  fakePrivateBaseUrl,
  fakePrivateServerUrl,
  fakeRegistrationToken
} from "./fixtures/fake-android-sms-gateway";

/**
 * Set SMS_GATEWAY_SUITE_DATABASE_URL to a THROWAWAY database to run this whole suite against the
 * PostgreSQL repository (migration 147). It truncates the sms_* tables before every test.
 */
const suiteDatabaseUrl = process.env.SMS_GATEWAY_SUITE_DATABASE_URL;
let suitePool: PgPool | null = null;
if (suiteDatabaseUrl) {
  const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
  const { Pool } = requireApi("pg") as { Pool: typeof PgPool };
  suitePool = new Pool({ connectionString: suiteDatabaseUrl, max: 4 });
  beforeAll(async () => {
    await suitePool!.query(
      await readFile(
        new URL("../infra/db/migrations/147_sms_gateway_companion.sql", import.meta.url),
        "utf8"
      )
    );
  });
  beforeEach(async () => {
    await suitePool!.query("truncate sms_gateway_connections, sms_gateway_audit_events cascade");
  });
  afterAll(async () => {
    await suitePool!.end();
  });
}

const credentialKey = "test-credential-key-0123456789-abcdefghijklmnop";
const owner = { accountId: "acct-owner", userId: "user-owner" };
const businessId = "biz-1";

class RecordingSink implements SmsCanonicalSink {
  readonly states: Array<{ messageId: string; state: string; failureCode: string | null }> = [];
  readonly inbound: Array<{ sender: string; text: string; businessId: string }> = [];
  constructor(private readonly owners: Record<string, string>) {}
  accountForBusiness(id: string): string | null {
    return this.owners[id] ?? null;
  }
  applyDeliveryState(input: {
    messageId: string;
    state: string;
    failureCode: string | null;
  }): void {
    this.states.push({
      messageId: input.messageId,
      state: input.state,
      failureCode: input.failureCode
    });
  }
  ingestInbound(input: { sender: string; text: string; businessId: string }) {
    this.inbound.push({ sender: input.sender, text: input.text, businessId: input.businessId });
    return { conversationId: `conv-${input.sender}`, messageId: `msg-${this.inbound.length}` };
  }
  lastState(messageId: string): string | undefined {
    return this.states.filter((entry) => entry.messageId === messageId).at(-1)?.state;
  }
}

function config(overrides: Record<string, string> = {}): SmsGatewayConfig {
  return readSmsGatewayConfig({
    SMS_GATEWAY_ENABLED: "true",
    SMS_GATEWAY_PRIVATE_MODE_ENABLED: "true",
    SMS_BACKGROUND_DISPATCH_ENABLED: "true",
    SMS_GATEWAY_PRIVATE_BASE_URL: fakePrivateBaseUrl,
    SMS_GATEWAY_PRIVATE_SERVER_URL: fakePrivateServerUrl,
    SMS_GATEWAY_PRIVATE_TOKEN: fakeRegistrationToken,
    SMS_GATEWAY_PUBLIC_API_URL: "https://api.grogoni.test",
    SMS_GATEWAY_CREDENTIAL_KEY: credentialKey,
    ...overrides
  });
}

function setup(
  overrides: Record<string, string> = {},
  owners: Record<string, string> = { [businessId]: owner.accountId }
) {
  const gateway = new FakeAndroidSmsGateway();
  const repository =
    suitePool === null
      ? createInMemorySmsGatewayRepository()
      : createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(suitePool));
  const sink = new RecordingSink(owners);
  const service = new SmsGatewayService({
    config: config(overrides),
    repository,
    sink,
    fetcher: gateway.fetch,
    resolveHost: async () => ["93.184.216.34"],
    production: true
  });
  return { gateway, repository, sink, service };
}

type Context = ReturnType<typeof setup>;

async function connect(
  ctx: Context,
  actor = owner,
  shop = businessId,
  device: Parameters<FakeAndroidSmsGateway["pairDevice"]>[1] = {}
) {
  const started = await ctx.service.startConnection(actor, {
    mode: "private",
    businessId: shop,
    disclosureAccepted: true
  });
  const login = [...ctx.gateway.users.values()].at(-1)!.login;
  const paired = ctx.gateway.pairDevice(login, device);
  const result = await ctx.service.pollPairing(
    actor,
    started.pairing!.pairingId,
    started.pairingToken!
  );
  expect(result.completed).toBe(true);
  return { login, device: paired, started };
}

let messageSequence = 0;
function message(
  text = "Your order #42 is ready for pickup.",
  recipient = "+254712345678",
  extra: Record<string, unknown> = {}
) {
  messageSequence += 1;
  return {
    accountId: owner.accountId,
    businessId,
    conversationId: "conv-1",
    messageId: `canonical-${messageSequence}`,
    idempotencyKey: `user-send-${messageSequence}`,
    recipient,
    text,
    ...extra
  };
}

describe("SMS gateway companion: pairing", () => {
  it("provisions an isolated gateway user, removes the placeholder device and completes once", async () => {
    const ctx = setup();
    const started = await ctx.service.startConnection(owner, {
      mode: "private",
      businessId,
      disclosureAccepted: true
    });
    expect(started.connection.state).toBe("pairing");
    expect(started.pairing?.code).toMatch(/^\d{6}$/u);
    expect(started.pairing?.serverUrl).toBe(fakePrivateServerUrl);
    const user = ctx.gateway.onlyUser();
    expect(user.devices).toHaveLength(0);

    // No phone yet: nothing completes.
    const pending = await ctx.service.pollPairing(
      owner,
      started.pairing!.pairingId,
      started.pairingToken!
    );
    expect(pending.completed).toBe(false);

    ctx.gateway.pairDevice(user.login);
    const done = await ctx.service.pollPairing(
      owner,
      started.pairing!.pairingId,
      started.pairingToken!
    );
    expect(done.completed).toBe(true);
    expect(done.connection.state).toBe("connected");
    expect(user.signingKey).toMatch(/^[A-Za-z0-9_-]{32,64}$/u);
    const events = [...user.webhooks.values()].map((hook) => hook.event).sort();
    expect(events).toEqual([
      "sms:cancelled",
      "sms:delivered",
      "sms:failed",
      "sms:sent",
      "system:ping"
    ]);
    for (const hook of user.webhooks.values()) {
      expect(hook.url.startsWith("https://api.grogoni.test/v1/sms-gateway/webhooks/")).toBe(true);
    }

    // Single use.
    await expect(
      ctx.service.pollPairing(owner, started.pairing!.pairingId, started.pairingToken!)
    ).rejects.toMatchObject({ statusCode: 410 });
  });

  it("rejects a wrong pairing token, another account and an expired session", async () => {
    const ctx = setup();
    const now = new Date();
    const started = await ctx.service.startConnection(
      owner,
      { mode: "private", businessId, disclosureAccepted: true },
      now
    );
    await expect(
      ctx.service.pollPairing(owner, started.pairing!.pairingId, "x".repeat(43), now)
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      ctx.service.pollPairing(
        { accountId: "acct-intruder", userId: "u2" },
        started.pairing!.pairingId,
        started.pairingToken!,
        now
      )
    ).rejects.toMatchObject({ statusCode: 404 });
    const later = new Date(now.getTime() + 11 * 60_000);
    await expect(
      ctx.service.pollPairing(owner, started.pairing!.pairingId, started.pairingToken!, later)
    ).rejects.toMatchObject({ statusCode: 410 });
  });

  it("requires the disclosure, the shop owner and the feature flags", async () => {
    const ctx = setup();
    await expect(
      ctx.service.startConnection(owner, { mode: "private", businessId, disclosureAccepted: false })
    ).rejects.toMatchObject({ code: "sms_gateway_disclosure_required" });
    await expect(
      ctx.service.startConnection(
        { accountId: "acct-staff", userId: "u" },
        { mode: "private", businessId, disclosureAccepted: true }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      ctx.service.startConnection(owner, {
        mode: "cloud",
        businessId,
        disclosureAccepted: true,
        cloudCredentials: { login: "abc", password: "secret1" }
      })
    ).rejects.toMatchObject({ code: "sms_gateway_cloud_disabled" });
    const disabled = setup({ SMS_GATEWAY_ENABLED: "false" });
    await expect(
      disabled.service.startConnection(owner, {
        mode: "private",
        businessId,
        disclosureAccepted: true
      })
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("never stores or returns gateway secrets in plain text", async () => {
    const ctx = setup();
    const { login } = await connect(ctx);
    const user = ctx.gateway.users.get(login)!;
    const connection = (await ctx.repository.findActiveConnection(owner.accountId))!;
    const stored = JSON.stringify(connection);
    expect(connection.credentialEnvelope.startsWith("v1:")).toBe(true);
    for (const secret of [user.password, user.signingKey!]) expect(stored).not.toContain(secret);
    const status = JSON.stringify(await ctx.service.status(owner));
    for (const secret of [user.password, user.signingKey!, login])
      expect(status).not.toContain(secret);
    const token = new URL([...user.webhooks.values()][0]!.url).pathname.split("/").pop()!;
    expect(stored).not.toContain(token);
    expect(status).not.toContain(token);
  });
});

describe("SMS gateway companion: outbox", () => {
  it("sends a queued SMS once, with the outbox id as the upstream id and no plain text at rest", async () => {
    const ctx = setup();
    await connect(ctx);
    const request = message();
    const queued = await ctx.service.enqueue(request);
    expect(queued.created).toBe(true);
    const row = (await ctx.repository.getDispatch(queued.dispatchId))!;
    expect(row.payloadEnvelope?.startsWith("v1:")).toBe(true);
    expect(JSON.stringify(row)).not.toContain(request.text);

    // A retried POST from the client returns the same row.
    const replay = await ctx.service.enqueue(request);
    expect(replay).toMatchObject({ dispatchId: queued.dispatchId, created: false });

    expect(await ctx.service.dispatchDue()).toBe(1);
    const sent = ctx.gateway.allMessages();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      id: queued.dispatchId,
      text: request.text,
      phoneNumbers: ["+254712345678"],
      simNumber: 1
    });
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe(
      "accepted_by_gateway"
    );
    expect(ctx.sink.lastState(request.messageId)).toBe("accepted_by_gateway");
  });

  it("reconciles a lost gateway response instead of sending twice", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "lost_response" });
    await ctx.service.dispatchDue();
    const afterLoss = (await ctx.repository.getDispatch(queued.dispatchId))!;
    expect(afterLoss.state).toBe("dispatching");
    expect(afterLoss.lastErrorCode).toBe("SMS_DELIVERY_UNKNOWN");

    await ctx.service.dispatchDue(new Date(Date.now() + 10 * 60_000));
    expect(ctx.gateway.allMessages()).toHaveLength(1);
    const posts = ctx.gateway.requests.filter(
      (entry) => entry.method === "POST" && entry.path.endsWith("/messages")
    );
    expect(posts).toHaveLength(1);
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe(
      "accepted_by_gateway"
    );
  });

  it("resends with the same id when the gateway never received the request", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "network" });
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()).toHaveLength(0);
    await ctx.service.dispatchDue(new Date(Date.now() + 10 * 60_000));
    expect(ctx.gateway.allMessages().map((entry) => entry.id)).toEqual([queued.dispatchId]);
  });

  it("treats a duplicate (409) as the same message, not a second SMS", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "lost_response" });
    await ctx.service.dispatchDue();
    // Simulate a resend racing the reconciliation: force the row back to a plain send.
    const row = (await ctx.repository.getDispatch(queued.dispatchId))!;
    await ctx.repository.updateDispatch({
      ...row,
      state: "queued",
      nextAttemptAt: new Date().toISOString()
    });
    await ctx.service.dispatchDue(new Date(Date.now() + 60_000));
    expect(ctx.gateway.allMessages()).toHaveLength(1);
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe(
      "accepted_by_gateway"
    );
  });

  it("dead-letters after repeated retryable failures and marks the message failed", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    let now = Date.now();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "status", status: 429 });
      await ctx.service.dispatchDue(new Date(now));
      now += 20 * 60_000;
    }
    const row = (await ctx.repository.getDispatch(queued.dispatchId))!;
    expect(row.state).toBe("failed");
    expect(row.deadLetteredAt).not.toBeNull();
    expect(row.attempts).toBe(6);
    expect(ctx.gateway.allMessages()).toHaveLength(0);
  });

  it("parks an unresolved uncertain send as delivery_uncertain and lets the owner decide", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    let now = Date.now();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "status", status: 502 });
      ctx.gateway.failNext(/^GET .*\/messages\//u, { kind: "network" });
      await ctx.service.dispatchDue(new Date(now));
      now += 20 * 60_000;
    }
    const row = (await ctx.repository.getDispatch(queued.dispatchId))!;
    expect(row.state).toBe("delivery_uncertain");
    expect(ctx.sink.lastState(row.messageId)).toBe("delivery_uncertain");
    ctx.gateway.clearFaults();
    const retried = await ctx.service.resolveUncertain(owner, row.id, "retry");
    expect(retried.state).toBe("dispatching");
    await ctx.service.dispatchDue(new Date(now));
    expect(ctx.gateway.allMessages().map((entry) => entry.id)).toEqual([row.id]);
  });

  it("queues while the phone is offline and sends through the gateway queue", async () => {
    const ctx = setup();
    await connect(ctx, owner, businessId, {
      lastSeen: new Date(Date.now() - 2 * 60 * 60_000).toISOString()
    });
    expect(ctx.service.readinessForBusiness(businessId)).toMatchObject({
      present: true,
      status: "offline"
    });
    const queued = await ctx.service.enqueue(message());
    expect(queued.waitingForDevice).toBe(true);
    await ctx.service.dispatchDue();
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe(
      "accepted_by_gateway"
    );
  });

  it("expires a message that waited past its lifetime", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    await ctx.service.dispatchDue(new Date(Date.now() + 7 * 60 * 60_000));
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe("expired");
    expect(ctx.gateway.allMessages()).toHaveLength(0);
  });

  it("enforces per-recipient and segment limits", async () => {
    const ctx = setup();
    await connect(ctx);
    for (let index = 0; index < 10; index += 1)
      await ctx.service.enqueue(message(`Hello ${index}`));
    await expect(ctx.service.enqueue(message("One more"))).rejects.toMatchObject({
      code: "CHANNEL_RATE_LIMITED"
    });
    await expect(
      ctx.service.enqueue(message("x".repeat(1_000), "+254711111111"))
    ).rejects.toMatchObject({ code: "CHANNEL_RATE_LIMITED" });
    await expect(ctx.service.enqueue(message(" ", "+254711111111"))).rejects.toMatchObject({
      code: "SMS_SEND_FAILED"
    });
  });

  it("lets the owner cancel a queued SMS before the phone takes it", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    const cancelled = await ctx.service.cancelDispatch(owner, queued.dispatchId);
    expect(cancelled.state).toBe("cancelled");
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()).toHaveLength(0);
  });
});

describe("SMS gateway companion: SIMs and devices", () => {
  const dualSim = {
    simCards: [
      { simNumber: 1, carrierName: "Safaricom", iccid: "8925400000000000001" },
      { simNumber: 2, carrierName: "Airtel", iccid: "8925400000000000002" }
    ]
  };

  it("pauses instead of letting Android pick between two SIMs, then sends on the chosen SIM", async () => {
    const ctx = setup();
    const { device } = await connect(ctx, owner, businessId, dualSim);
    const queued = await ctx.service.enqueue(message());
    expect(queued.waitingForDevice).toBe(true);
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()).toHaveLength(0);
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.lastErrorCode).toBe(
      "SMS_SIM_SELECTION_REQUIRED"
    );

    const stored = (
      await ctx.repository.listDevices(
        (await ctx.repository.findActiveConnection(owner.accountId))!.id
      )
    )[0]!;
    expect(stored.upstreamDeviceId).toBe(device.id);
    await ctx.service.setSimUsage(owner, stored.id, 2, "business");
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()[0]).toMatchObject({ simNumber: 2 });
  });

  it("never uses a SIM marked personal for shop messages", async () => {
    const ctx = setup();
    await connect(ctx, owner, businessId, dualSim);
    const connection = (await ctx.repository.findActiveConnection(owner.accountId))!;
    const stored = (await ctx.repository.listDevices(connection.id))[0]!;
    await ctx.service.setSimUsage(owner, stored.id, 1, "personal");
    const queued = await ctx.service.enqueue(
      message("Pickup today", "+254712345678", { simNumber: 1 })
    );
    expect(queued.waitingForDevice).toBe(true);
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()).toHaveLength(0);
  });

  it("holds a message when the SIM in the chosen slot is swapped", async () => {
    const ctx = setup();
    const { login } = await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    const user = ctx.gateway.users.get(login)!;
    user.devices[0]!.simCards = [
      { simNumber: 1, carrierName: "Telkom", iccid: "8925400000000000999" }
    ];
    await ctx.service.status(owner); // refreshes devices from the gateway
    await ctx.service.dispatchDue();
    expect(ctx.gateway.allMessages()).toHaveLength(0);
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.lastErrorCode).toBe(
      "SMS_SIM_SELECTION_REQUIRED"
    );
  });
});

describe("SMS gateway companion: webhooks", () => {
  async function sentMessage(ctx: Context) {
    const connected = await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    await ctx.service.dispatchDue();
    return { ...connected, dispatchId: queued.dispatchId };
  }

  it("advances sent then delivered from signed events and ignores replays", async () => {
    const ctx = setup();
    const { login, dispatchId } = await sentMessage(ctx);
    const sent = ctx.gateway.webhook(login, "sms:sent", {
      messageId: dispatchId,
      sentAt: new Date().toISOString()
    });
    expect(await ctx.service.handleWebhook(sent)).toEqual({ accepted: 1, ignored: 0 });
    expect(await ctx.service.handleWebhook(sent)).toEqual({ accepted: 0, ignored: 1 });
    expect((await ctx.repository.getDispatch(dispatchId))!.state).toBe("sent");

    const delivered = ctx.gateway.webhook(login, "sms:delivered", {
      messageId: dispatchId,
      deliveredAt: new Date().toISOString()
    });
    await ctx.service.handleWebhook(delivered);
    expect((await ctx.repository.getDispatch(dispatchId))!.state).toBe("delivered");
    // A late "sent" never downgrades delivered.
    await ctx.service.handleWebhook(
      ctx.gateway.webhook(login, "sms:sent", { messageId: dispatchId })
    );
    expect((await ctx.repository.getDispatch(dispatchId))!.state).toBe("delivered");
    expect(ctx.service.latency.summary().carrier_delivery.count).toBe(1);
  });

  it("maps a failure reason to an actionable code", async () => {
    const ctx = setup();
    const { login, dispatchId } = await sentMessage(ctx);
    await ctx.service.handleWebhook(
      ctx.gateway.webhook(login, "sms:failed", {
        messageId: dispatchId,
        reason: "RESULT_ERROR_NO_SERVICE"
      })
    );
    const row = (await ctx.repository.getDispatch(dispatchId))!;
    expect(row.state).toBe("failed");
    expect(row.lastErrorCode).toBe("SMS_NO_SERVICE");
  });

  it("rejects forged, stale, unknown and foreign-device webhooks", async () => {
    const ctx = setup();
    const { login, dispatchId } = await sentMessage(ctx);
    const forged = ctx.gateway.webhook(
      login,
      "sms:delivered",
      { messageId: dispatchId },
      { key: "not-the-key-0123456789abcdefghijkl" }
    );
    await expect(ctx.service.handleWebhook(forged)).rejects.toBeInstanceOf(SmsWebhookError);
    const stale = ctx.gateway.webhook(
      login,
      "sms:delivered",
      { messageId: dispatchId },
      { timestamp: Math.floor(Date.now() / 1000) - 3_600 }
    );
    await expect(ctx.service.handleWebhook(stale)).rejects.toMatchObject({ statusCode: 401 });
    const unsigned = ctx.gateway.webhook(login, "sms:delivered", { messageId: dispatchId });
    delete unsigned.headers["x-signature"];
    await expect(ctx.service.handleWebhook(unsigned)).rejects.toMatchObject({ statusCode: 401 });
    const unknown = ctx.gateway.webhook(login, "sms:delivered", { messageId: dispatchId });
    await expect(
      ctx.service.handleWebhook({ ...unknown, token: "A".repeat(43) })
    ).rejects.toMatchObject({ code: "webhook_unknown" });
    const foreignDevice = ctx.gateway.webhook(
      login,
      "sms:delivered",
      { messageId: dispatchId },
      { deviceId: "someone-elses-phone" }
    );
    await expect(ctx.service.handleWebhook(foreignDevice)).rejects.toMatchObject({
      code: "webhook_device_unknown"
    });
    expect((await ctx.repository.getDispatch(dispatchId))!.state).toBe("accepted_by_gateway");
  });

  it("keeps tenants apart: one account's webhook cannot touch another account's SMS", async () => {
    const other = { accountId: "acct-other", userId: "user-other" };
    const ctx = setup({}, { [businessId]: owner.accountId, "biz-2": other.accountId });
    const mine = await sentMessage(ctx);
    const theirs = await connect(ctx, other, "biz-2");
    const crossTenant = ctx.gateway.webhook(theirs.login, "sms:delivered", {
      messageId: mine.dispatchId
    });
    expect(await ctx.service.handleWebhook(crossTenant)).toEqual({ accepted: 0, ignored: 1 });
    expect((await ctx.repository.getDispatch(mine.dispatchId))!.state).toBe("accepted_by_gateway");
    await expect(ctx.service.cancelDispatch(other, mine.dispatchId)).rejects.toMatchObject({
      statusCode: 404
    });
  });

  it("rate-limits a flood of webhook events", async () => {
    const ctx = setup();
    const { login } = await sentMessage(ctx);
    const now = new Date();
    for (let index = 0; index < 120; index += 1) {
      await ctx.service.handleWebhook({ ...ctx.gateway.webhook(login, "system:ping", {}), now });
    }
    await expect(
      ctx.service.handleWebhook({ ...ctx.gateway.webhook(login, "system:ping", {}), now })
    ).rejects.toMatchObject({ statusCode: 429 });
  });

  it("rotation invalidates the old webhook URL and key", async () => {
    const ctx = setup();
    const { login, dispatchId } = await sentMessage(ctx);
    const before = ctx.gateway.webhook(login, "sms:sent", { messageId: dispatchId });
    await ctx.service.rotateWebhookSecrets(owner);
    await expect(ctx.service.handleWebhook(before)).rejects.toMatchObject({
      code: "webhook_unknown"
    });
    const after = ctx.gateway.webhook(login, "sms:sent", { messageId: dispatchId });
    expect(await ctx.service.handleWebhook(after)).toEqual({ accepted: 1, ignored: 0 });
  });
});

describe("SMS gateway companion: incoming privacy", () => {
  const received = (sender: string, text: string) => ({
    messageId: `in-${sender}-${text.length}-${Math.random()}`,
    sender,
    message: text,
    receivedAt: new Date().toISOString()
  });

  it("keeps incoming sync off unless both the operator flag and the owner opt in", async () => {
    const off = setup();
    await connect(off);
    await expect(
      off.service.updatePreferences(owner, { incomingEnabled: true })
    ).rejects.toMatchObject({ code: "sms_incoming_sync_disabled" });
    await off.service.disconnect(owner);

    const ctx = setup({ SMS_INCOMING_SYNC_ENABLED: "true" });
    const { login } = await connect(ctx);
    await ctx.service.updatePreferences(owner, { allowedSenders: ["+254722000111"] });
    // Webhook is not even registered for sms:received yet; a forced event is still dropped.
    const user = ctx.gateway.users.get(login)!;
    expect([...user.webhooks.values()].some((hook) => hook.event === "sms:received")).toBe(false);
    await ctx.service.updatePreferences(owner, { incomingEnabled: true });
    expect([...user.webhooks.values()].some((hook) => hook.event === "sms:received")).toBe(true);
  });

  it("ingests only authorized, non-sensitive messages and never stores the rest", async () => {
    const ctx = setup({ SMS_INCOMING_SYNC_ENABLED: "true" });
    const { login } = await connect(ctx);
    await ctx.service.updatePreferences(owner, {
      incomingEnabled: true,
      allowedSenders: ["+254722000111"]
    });
    const deliver = (sender: string, text: string) =>
      ctx.service.handleWebhook(ctx.gateway.webhook(login, "sms:received", received(sender, text)));

    await deliver("+254722000111", "Do you have 2kg sugar?");
    await deliver("+254733999888", "Random stranger message");
    await deliver("MPESA", "QWE123 Confirmed. Ksh500 received");
    await deliver("+254722000111", "Your verification code is 482913");
    await deliver("+254722000111", "M-PESA: You have received Ksh 1,000 from JOHN");

    expect(ctx.sink.inbound).toEqual([
      { sender: "+254722000111", text: "Do you have 2kg sugar?", businessId }
    ]);
    const audit = JSON.stringify(await ctx.service.auditTrail(owner, 200));
    expect(audit).not.toContain("Random stranger message");
    expect(audit).not.toContain("482913");
    expect(audit).toContain("sender_not_authorized");
  });

  it("accepts replies from numbers the shop recently texted and records STOP opt-outs", async () => {
    const ctx = setup({ SMS_INCOMING_SYNC_ENABLED: "true", SMS_AGENT_DISPATCH_ENABLED: "true" });
    const { login } = await connect(ctx);
    await ctx.service.updatePreferences(owner, { incomingEnabled: true });
    await ctx.service.enqueue(message("Order ready", "+254744555666"));
    await ctx.service.handleWebhook(
      ctx.gateway.webhook(login, "sms:received", received("+254744555666", "STOP"))
    );
    expect(ctx.sink.inbound.map((entry) => entry.text)).toEqual(["STOP"]);
    const connection = (await ctx.repository.findActiveConnection(owner.accountId))!;
    expect(connection.optedOutRecipients).toContain("+254744555666");
  });
});

describe("SMS gateway companion: agents and revocation", () => {
  async function grant(
    ctx: Context,
    overrides: Partial<Parameters<SmsGatewayService["createAgentGrant"]>[1]> = {}
  ) {
    return ctx.service.createAgentGrant(owner, {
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
      expiresInDays: 7,
      ...overrides
    });
  }

  function agentMessage(
    grantId: string,
    recipient = "+254712345678",
    category: "order_confirmation" | "invoice_reminder" = "order_confirmation"
  ) {
    return message("Your order is confirmed.", recipient, {
      idempotencyKey: agentIdempotencyKey({
        grantId,
        category,
        agentId: "agent-1",
        actionId: `action-${messageSequence + 1}`
      })
    });
  }

  it("lets an agent send only within its grant, and only with the agent flag on", async () => {
    const disabled = setup();
    await connect(disabled);
    const blockedGrant = await grant(disabled);
    await expect(disabled.service.enqueue(agentMessage(blockedGrant.id))).rejects.toMatchObject({
      code: "CHANNEL_INITIATION_NOT_ALLOWED"
    });
    await disabled.service.disconnect(owner);

    const ctx = setup({ SMS_AGENT_DISPATCH_ENABLED: "true" });
    await connect(ctx);
    const allowed = await grant(ctx);
    const queued = await ctx.service.enqueue(agentMessage(allowed.id));
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.origin).toBe("agent");
    await expect(
      ctx.service.enqueue(agentMessage(allowed.id, "+254799000000"))
    ).rejects.toMatchObject({ code: "CHANNEL_INITIATION_NOT_ALLOWED" });
    await expect(
      ctx.service.enqueue(agentMessage(allowed.id, "+254712345678", "invoice_reminder"))
    ).rejects.toMatchObject({ code: "CHANNEL_INITIATION_NOT_ALLOWED" });
    await expect(
      ctx.service.enqueue(agentMessage("00000000-0000-0000-0000-000000000000"))
    ).rejects.toMatchObject({ code: "CHANNEL_INITIATION_NOT_ALLOWED" });
  });

  it("enforces the agent's hourly limit and the emergency stop", async () => {
    const ctx = setup({ SMS_AGENT_DISPATCH_ENABLED: "true" });
    await connect(ctx);
    const limited = await grant(ctx, { maxPerHour: 2 });
    const first = await ctx.service.enqueue(agentMessage(limited.id));
    await ctx.service.enqueue(agentMessage(limited.id));
    await expect(ctx.service.enqueue(agentMessage(limited.id))).rejects.toMatchObject({
      code: "CHANNEL_INITIATION_NOT_ALLOWED"
    });

    await ctx.service.setAgentEmergencyStop(owner, true);
    expect((await ctx.repository.getDispatch(first.dispatchId))!.state).toBe("cancelled");
    const fresh = await grant(ctx);
    await expect(ctx.service.enqueue(agentMessage(fresh.id))).rejects.toMatchObject({
      code: "CHANNEL_INITIATION_NOT_ALLOWED"
    });
    // People can still send while agents are stopped.
    await expect(
      ctx.service.enqueue(message("From the owner", "+254755000111"))
    ).resolves.toMatchObject({ created: true });
  });

  it("rejects grants beyond the platform ceilings", async () => {
    const ctx = setup({ SMS_AGENT_DISPATCH_ENABLED: "true" });
    await connect(ctx);
    await expect(grant(ctx, { maxPerDay: 10_000 })).rejects.toMatchObject({
      code: "sms_grant_limits_invalid"
    });
    await expect(grant(ctx, { contacts: [], conversationIds: [] })).rejects.toMatchObject({
      code: "sms_grant_scope_required"
    });
    await expect(grant(ctx, { categories: ["marketing_blast"] })).rejects.toMatchObject({
      code: "sms_grant_categories_invalid"
    });
  });

  it("disconnect cancels queued SMS, revokes grants and kills the webhook URL", async () => {
    const ctx = setup({ SMS_AGENT_DISPATCH_ENABLED: "true" });
    const { login } = await connect(ctx);
    const issued = await grant(ctx);
    const queued = await ctx.service.enqueue(message());
    const hook = ctx.gateway.webhook(login, "system:ping", {});
    await ctx.service.disconnect(owner);

    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe("cancelled");
    expect((await ctx.repository.getGrant(issued.id))!.revokedAt).not.toBeNull();
    await expect(ctx.service.handleWebhook(hook)).rejects.toMatchObject({
      code: "webhook_unknown"
    });
    await expect(ctx.service.enqueue(message())).rejects.toMatchObject({
      code: "SMS_SETUP_REQUIRED"
    });
    expect(ctx.gateway.users.get(login)!.devices).toHaveLength(0);
    expect(ctx.gateway.users.get(login)!.webhooks.size).toBe(0);
    expect(ctx.service.readinessForBusiness(businessId).present).toBe(false);
  });

  it("marks an in-flight send on a disconnected connection as uncertain, not cancelled", async () => {
    const ctx = setup();
    await connect(ctx);
    const queued = await ctx.service.enqueue(message());
    ctx.gateway.failNext(/^POST .*\/messages$/u, { kind: "lost_response" });
    await ctx.service.dispatchDue();
    await ctx.service.disconnect(owner);
    await ctx.service.dispatchDue(new Date(Date.now() + 10 * 60_000));
    expect((await ctx.repository.getDispatch(queued.dispatchId))!.state).toBe("delivery_uncertain");
  });
});
