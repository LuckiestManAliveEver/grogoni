import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Client as PgClient, Pool as PgPool, PoolClient } from "pg";
import { createCp2Store } from "../services/api/src/cp2/store";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";
import { runEdgeJob, type EdgeJobDatabase } from "../services/api/src/edge-job-runner";
import { createJobTransaction } from "../supabase/functions/api/job-transaction";
import {
  FakeAndroidSmsGateway,
  fakePrivateBaseUrl,
  fakePrivateServerUrl,
  fakeRegistrationToken
} from "./fixtures/fake-android-sms-gateway";

// The SMS companion through the real Edge pipeline on a fully migrated PostgreSQL database:
// CP2_POSTGRES_TEST_DATABASE_URL=postgresql://... pnpm vitest run tests/sms-gateway-edge-postgres.test.ts
const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool, Client } = requireApi("pg") as { Pool: typeof PgPool; Client: typeof PgClient };

// The fake gateway's host is not in DNS; the URL guard still checks the address it resolves to.
vi.mock("node:dns/promises", () => ({
  lookup: async () => [{ address: "93.184.216.34", family: 4 }]
}));

const smsEnvironment = {
  SMS_GATEWAY_ENABLED: "true",
  SMS_GATEWAY_PRIVATE_MODE_ENABLED: "true",
  SMS_BACKGROUND_DISPATCH_ENABLED: "true",
  SMS_GATEWAY_PRIVATE_BASE_URL: fakePrivateBaseUrl,
  SMS_GATEWAY_PRIVATE_SERVER_URL: fakePrivateServerUrl,
  SMS_GATEWAY_PRIVATE_TOKEN: fakeRegistrationToken,
  SMS_GATEWAY_PUBLIC_API_URL: "https://grogoni.com/api",
  SMS_GATEWAY_CREDENTIAL_KEY: "edge-test-credential-key-0123456789-abcdef"
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.skipIf(!databaseUrl)("SMS companion on the Edge runtime (PostgreSQL)", () => {
  it("queues in the request transaction, sends from the cron job and records signed delivery", async () => {
    for (const [name, value] of Object.entries(smsEnvironment)) vi.stubEnv(name, value);
    const gateway = new FakeAndroidSmsGateway();
    vi.stubGlobal("fetch", gateway.fetch);
    const pool = new Pool({ connectionString: databaseUrl, max: 4 });
    async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(
          "select pg_advisory_xact_lock_shared(hashtext('grogoni.cp2.normalized_store'))"
        );
        const result = await work(client);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    }
    const jobs: EdgeJobDatabase = {
      jobTransaction: createJobTransaction({
        connect: async () => {
          const client = new Client({ connectionString: databaseUrl });
          await client.connect();
          return client;
        },
        onFailure: () => {}
      }) as unknown as EdgeJobDatabase["jobTransaction"]
    };
    try {
      const store = createCp2Store();
      const baseline = store.snapshot();
      const owner = store.continueWithChannelPin({
        channel: "email",
        destination: `sms-edge-owner-${randomUUID()}@example.invalid`,
        pin: "3927"
      });
      const shop = store.createBusiness({
        sessionId: owner.session.id,
        name: `SMS edge shop ${randomUUID()}`,
        language: "en",
        phoneNumber: `+25472${Date.now().toString().slice(-7)}`,
        phoneCountry: "KE"
      }).business;
      await transaction((client) =>
        saveTransactionalCp2Snapshot(client, store.snapshot(), baseline)
      );

      const edge = await createEdgeDomainRoutes({ transaction });
      const call = async (method: string, path: string, body?: unknown) => {
        const [pathname] = path.split("?");
        const response = await edge.routes(
          new Request(`https://grogoni.com${path}`, {
            method,
            headers: {
              cookie: `grogoni_session=${owner.session.id}`,
              ...(body === undefined ? {} : { "content-type": "application/json" })
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
          }),
          pathname!
        );
        expect(response?.status, await response?.clone().text()).toBe(200);
        return response!.json() as Promise<Record<string, unknown>>;
      };

      const status = await call("GET", `/v1/sms-gateway/status?businessId=${shop.id}`);
      expect(status).toMatchObject({ enabled: true, modes: ["private"], connection: null });

      const started = (await call("POST", "/v1/sms-gateway/connections", {
        businessId: shop.id,
        mode: "private",
        disclosureAccepted: true
      })) as { pairing: { pairingId: string }; pairingToken: string };
      gateway.pairDevice(gateway.onlyUser().login);
      const polled = await call(
        "POST",
        `/v1/sms-gateway/pairings/${started.pairing.pairingId}/poll`,
        {
          businessId: shop.id,
          pairingToken: started.pairingToken
        }
      );
      expect(polled.completed).toBe(true);

      const customer = (await call("POST", `/businesses/${shop.id}/customers`, {
        name: "Achieng",
        phone: "+254711224466",
        email: null,
        notes: null
      })) as { id: string };
      const sent = (await call("POST", `/businesses/${shop.id}/channel-messages`, {
        customerId: customer.id,
        provider: "native_sms",
        text: "Your parcel is at the shop.",
        idempotencyKey: `edge-sms-${randomUUID()}`
      })) as { message: { id: string; status: string } };
      expect(sent.message.status).toBe("queued");
      // Committed with the request: the outbox row and the canonical message.
      const outbox = await pool.query(
        "select state, business_id from sms_dispatch_outbox where message_id = $1",
        [sent.message.id]
      );
      expect(outbox.rows).toEqual([{ state: "queued", business_id: shop.id }]);
      // Readiness is read per request, so this went through the companion, not the device queue.
      expect(gateway.allMessages()).toHaveLength(0);

      const dispatched = await runEdgeJob(jobs, "sms_gateway_dispatch", {
        environment: { ...process.env }
      });
      expect(dispatched).toMatchObject({ status: "completed", result: { dispatched: 1 } });
      const upstream = gateway.allMessages();
      expect(upstream).toHaveLength(1);
      expect(upstream[0]).toMatchObject({
        text: "Your parcel is at the shop.",
        phoneNumbers: ["+254711224466"]
      });
      const idle = await runEdgeJob(jobs, "sms_gateway_dispatch", {
        environment: { ...process.env }
      });
      expect(idle).toMatchObject({ status: "completed", result: { idle: true } });

      const messageState = async () =>
        (
          await pool.query(
            "select record->>'status' as status, record->>'smsDeliveryState' as sms from cp2_conversation_messages where entity_id = $1",
            [sent.message.id]
          )
        ).rows[0];
      expect(await messageState()).toEqual({ status: "sending", sms: "accepted_by_gateway" });

      // The webhook has no session: its token alone scopes the request to the shop.
      const hook = gateway.webhook(gateway.onlyUser().login, "sms:delivered", {
        messageId: upstream[0]!.id,
        deliveredAt: new Date().toISOString()
      });
      const webhookPath = `/v1/sms-gateway/webhooks/${hook.token}`;
      const delivered = await edge.routes(
        new Request(`https://grogoni.com${webhookPath}`, {
          method: "POST",
          headers: hook.headers as Record<string, string>,
          body: hook.body
        }),
        webhookPath
      );
      expect(delivered?.status, await delivered?.clone().text()).toBe(200);
      expect(await messageState()).toEqual({ status: "delivered", sms: "delivered" });

      const forged = await edge.routes(
        new Request(`https://grogoni.com${webhookPath}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: hook.body
        }),
        webhookPath
      );
      expect(forged?.status).toBe(401);
    } finally {
      await pool.end();
    }
  });
});
