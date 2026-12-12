import { createRequire } from "node:module";
import { randomInt } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import { deleteLiveFixtureAccounts } from "../scripts/live-fixture-cleanup.mjs";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";

vi.mock("../services/api/src/edge-store-dependencies", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createEdgeStoreDependencies: () => ({})
}));

// OpenRouter is not called from tests: every key is accepted.
vi.mock("../services/api/src/inference/openrouter-key-check", () => ({
  checkOpenRouterKey: async () => ({
    status: "accepted",
    spend: { limit: 5, limitRemaining: 5, limitReset: null, usageDaily: 0, usageMonthly: 0 }
  })
}));

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

/**
 * The owner's own model key through Edge (docs/agents/own-model-key.md): saved in one isolate,
 * read back in another, stored sealed, and refused by the table if ever written in clear text.
 */
describe.skipIf(!databaseUrl)("own model key through the Edge runtime on PostgreSQL", () => {
  it("persists sealed and comes back as a hint only", async () => {
    const pool = new Pool({ connectionString: databaseUrl, max: 4 });
    async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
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
    const store = createCp2Store();
    const baseline = store.snapshot();
    const owner = store.continueWithChannelPin({
      channel: "phone",
      destination: `+2547${String(randomInt(10_000_000, 99_999_999))}`,
      pin: "3927"
    });
    const shop = store.createBusiness({
      sessionId: owner.session.id,
      name: "Duka la ufunguo",
      language: "sw"
    }).business;
    const key = "sk-or-v1-edge0123456789abcdef0123456789QRST";
    try {
      await transaction((client) =>
        saveTransactionalCp2Snapshot(client, store.snapshot(), baseline)
      );
      const call = async (method: string, body?: unknown) => {
        const isolate = await createEdgeDomainRoutes({
          transaction,
          approvalTransaction: transaction
        });
        const path = `/businesses/${shop.id}/own-model-key`;
        const response = await isolate.routes(
          new Request(`https://grogoni.com${path}`, {
            method,
            headers: {
              cookie: `grogoni_session=${owner.session.id}`,
              "content-type": "application/json",
              origin: "https://grogoni.com"
            },
            ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) })
          }),
          path
        );
        expect(response!.status, await response!.clone().text()).toBe(200);
        return response!.json();
      };
      await call("PUT", { apiKey: key, enabled: true });
      expect(await call("GET")).toMatchObject({ configured: true, enabled: true, hint: "QRST" });
      const stored = await pool.query<{ record: { secret: string } }>(
        "select record from cp2_own_model_keys where entity_id = $1",
        [shop.id]
      );
      expect(stored.rows[0]!.record.secret).toMatch(/^v1:/u);
      expect(JSON.stringify(stored.rows[0]!.record)).not.toContain(key);
      await expect(
        pool.query(
          "update cp2_own_model_keys set record = jsonb_set(record, '{secret}', to_jsonb($2::text)) where entity_id = $1",
          [shop.id, key]
        )
      ).rejects.toThrow(/cp2_own_model_keys_sealed/u);
      expect(await call("DELETE")).toMatchObject({ configured: false, enabled: false });
    } finally {
      await transaction((client) =>
        deleteLiveFixtureAccounts(client, {
          accountIds: [owner.account.id],
          businessIds: [shop.id]
        })
      );
      await pool.end();
    }
  }, 120_000);
});
