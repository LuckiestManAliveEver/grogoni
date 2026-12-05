import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Pool as PgPool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readSmsGatewayConfig } from "../services/api/src/messaging/sms-gateway/config";
import {
  createPostgresSmsGatewayRepository,
  smsGatewayDatabaseFromPool
} from "../services/api/src/messaging/sms-gateway/postgres-repository";
import { SmsGatewayService } from "../services/api/src/messaging/sms-gateway/service";
import {
  FakeAndroidSmsGateway,
  fakePrivateBaseUrl,
  fakePrivateServerUrl,
  fakeRegistrationToken
} from "./fixtures/fake-android-sms-gateway";

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

describe.skipIf(!databaseUrl)("SMS gateway companion on PostgreSQL (migration 147)", () => {
  let pool: PgPool;
  const accounts: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, max: 6 });
    // Idempotent; in CI the tables already exist after `pnpm db:migrate`.
    await pool.query(
      await readFile(
        new URL("../infra/db/migrations/147_sms_gateway_companion.sql", import.meta.url),
        "utf8"
      )
    );
  });

  afterAll(async () => {
    if (accounts.length > 0) {
      await pool.query("delete from sms_gateway_audit_events where account_id = any($1)", [
        accounts
      ]);
      await pool.query("delete from sms_gateway_connections where account_id = any($1)", [
        accounts
      ]);
    }
    await pool.end();
  });

  function setup() {
    const accountId = `acct-${randomUUID()}`;
    const businessId = `biz-${randomUUID()}`;
    accounts.push(accountId);
    const gateway = new FakeAndroidSmsGateway();
    const repository = createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(pool));
    const sink = {
      states: [] as string[],
      accountForBusiness: (id: string) => (id === businessId ? accountId : null),
      applyDeliveryState(input: { state: string }) {
        this.states.push(input.state);
      },
      ingestInbound: () => null
    };
    const service = new SmsGatewayService({
      config: readSmsGatewayConfig({
        SMS_GATEWAY_ENABLED: "true",
        SMS_GATEWAY_PRIVATE_MODE_ENABLED: "true",
        SMS_BACKGROUND_DISPATCH_ENABLED: "true",
        SMS_GATEWAY_PRIVATE_BASE_URL: fakePrivateBaseUrl,
        SMS_GATEWAY_PRIVATE_SERVER_URL: fakePrivateServerUrl,
        SMS_GATEWAY_PRIVATE_TOKEN: fakeRegistrationToken,
        SMS_GATEWAY_PUBLIC_API_URL: "https://api.grogoni.test",
        SMS_GATEWAY_CREDENTIAL_KEY: "pg-test-credential-key-0123456789-abcdefghij"
      }),
      repository,
      sink,
      fetcher: gateway.fetch,
      resolveHost: async () => ["93.184.216.34"],
      production: true
    });
    return {
      accountId,
      businessId,
      gateway,
      repository,
      service,
      actor: { accountId, userId: `user-${accountId}` }
    };
  }

  async function connect(ctx: ReturnType<typeof setup>) {
    const started = await ctx.service.startConnection(ctx.actor, {
      mode: "private",
      businessId: ctx.businessId,
      disclosureAccepted: true
    });
    const login = ctx.gateway.onlyUser().login;
    ctx.gateway.pairDevice(login);
    await ctx.service.pollPairing(ctx.actor, started.pairing!.pairingId, started.pairingToken!);
    return login;
  }

  it("runs pairing, a send and signed delivery events end to end on SQL storage", async () => {
    const ctx = setup();
    const login = await connect(ctx);
    const queued = await ctx.service.enqueue({
      accountId: ctx.accountId,
      businessId: ctx.businessId,
      conversationId: "conv-pg",
      messageId: `msg-${randomUUID()}`,
      idempotencyKey: `key-${randomUUID()}`,
      recipient: "+254712345678",
      text: "Order ready at the counter."
    });
    await ctx.service.dispatchDue();
    await ctx.service.handleWebhook(
      ctx.gateway.webhook(login, "sms:sent", { messageId: queued.dispatchId })
    );
    const event = ctx.gateway.webhook(login, "sms:delivered", { messageId: queued.dispatchId });
    expect(await ctx.service.handleWebhook(event)).toEqual({ accepted: 1, ignored: 0 });
    expect(await ctx.service.handleWebhook(event)).toEqual({ accepted: 0, ignored: 1 });

    const { rows } = await pool.query(
      "select state, payload_envelope, record from sms_dispatch_outbox where id = $1",
      [queued.dispatchId]
    );
    expect(rows[0].state).toBe("delivered");
    expect(rows[0].payload_envelope).toMatch(/^v1:/u);
    expect(JSON.stringify(rows[0])).not.toContain("Order ready");
    const connection = await pool.query(
      "select credential_envelope, record from sms_gateway_connections where account_id = $1",
      [ctx.accountId]
    );
    expect(JSON.stringify(connection.rows)).not.toContain(ctx.gateway.onlyUser().password);
  });

  it("enforces one live connection per account and rejects plain secrets at the database", async () => {
    const ctx = setup();
    await connect(ctx);
    const live = (await ctx.repository.findActiveConnection(ctx.accountId))!;
    await expect(
      ctx.repository.insertConnection({
        ...live,
        id: randomUUID(),
        webhookTokenHash: "a".repeat(64)
      })
    ).rejects.toThrow();
    await expect(
      pool.query(
        `insert into sms_gateway_connections (id, account_id, mode, state, credential_envelope, credential_rotated_at, webhook_token_hash, record)
         values ($1, $2, 'private', 'connected', 'v1:x', now(), $3, '{"password":"plain"}'::jsonb)`,
        [randomUUID(), `${ctx.accountId}-x`, "b".repeat(64)]
      )
    ).rejects.toThrow(/no_plain_secrets/u);
  });

  it("never hands the same row to two concurrent workers and keeps idempotency keys unique", async () => {
    const ctx = setup();
    await connect(ctx);
    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const queued = await ctx.service.enqueue({
        accountId: ctx.accountId,
        businessId: ctx.businessId,
        conversationId: "conv-pg",
        messageId: `msg-${randomUUID()}`,
        idempotencyKey: `key-${randomUUID()}`,
        recipient: `+25471234560${index}`,
        text: `Hello ${index}`
      });
      ids.push(queued.dispatchId);
    }
    const now = new Date().toISOString();
    const leaseUntil = new Date(Date.now() + 60_000).toISOString();
    const [a, b, c] = await Promise.all(
      ["w1", "w2", "w3"].map((workerId) =>
        ctx.repository.claimDueDispatches({ now, limit: 4, workerId, leaseUntil })
      )
    );
    const claimed = [...a!, ...b!, ...c!].map((row) => row.id).filter((id) => ids.includes(id));
    expect(new Set(claimed).size).toBe(claimed.length);
    expect(claimed.length).toBe(6);

    const first = (await ctx.repository.getDispatch(ids[0]!))!;
    const duplicate = await ctx.repository.insertDispatch({
      ...first,
      id: randomUUID(),
      messageId: `msg-${randomUUID()}`
    });
    expect(duplicate).toMatchObject({ created: false, record: { id: first.id } });
  });
});
