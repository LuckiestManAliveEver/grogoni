import { createRequire } from "node:module";
import { randomInt } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import type { MarketplaceOnboardingView } from "../packages/shared-types/src";
import { deleteLiveFixtureAccounts } from "../scripts/live-fixture-cleanup.mjs";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";

// No model runs: onboarding, provisioning and handover are deterministic.
vi.mock("../services/api/src/edge-store-dependencies", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createEdgeStoreDependencies: () => ({})
}));

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

/**
 * The production path: each request runs in a fresh Edge domain runtime that loads only the
 * caller's scope from PostgreSQL, so this also proves onboarding resumes across isolates.
 */
describe.skipIf(!databaseUrl)(
  "marketplace onboarding through the Edge runtime on PostgreSQL",
  () => {
    it("creates a shop, provisions its agent once, and hands over across isolates", async () => {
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
      const accountIds = [owner.account.id];
      let businessId: string | null = null;
      try {
        await transaction((client) =>
          saveTransactionalCp2Snapshot(client, store.snapshot(), baseline)
        );
        // A new isolate for every request.
        const call = async (method: string, path: string, body?: unknown) => {
          const isolate = await createEdgeDomainRoutes({
            transaction,
            approvalTransaction: transaction
          });
          const response = await isolate.routes(
            new Request(`https://grogoni.com${path}`, {
              method,
              headers: {
                cookie: `grogoni_session=${owner.session.id}`,
                "content-type": "application/json",
                origin: "https://grogoni.com"
              },
              // As the web app sends them: a JSON body on every write.
              ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) })
            }),
            path
          );
          return response!;
        };
        const view = async (response: Response) => {
          expect(response.status, await response.clone().text()).toBe(200);
          return (await response.json()) as MarketplaceOnboardingView;
        };

        expect(
          await view(
            await call("PUT", "/v1/onboarding", {
              participantRoles: ["reseller"],
              acceptTerms: true,
              businessDescription: "Phone accessories, wholesale and retail."
            })
          )
        ).toMatchObject({ nextStep: "create_shop" });
        const created = await call("POST", "/businesses", {
          name: `Onboarding Edge ${randomInt(1000, 9999)}`,
          language: "en",
          viaAssistant: true
        });
        expect(created.status, await created.clone().text()).toBe(200);
        businessId = ((await created.json()) as { business: { id: string } }).business.id;
        expect(await view(await call("GET", "/v1/onboarding"))).toMatchObject({
          nextStep: "provision_agent",
          businessId
        });
        await view(await call("POST", "/v1/onboarding/provision"));
        await view(await call("POST", "/v1/onboarding/provision"));
        const done = await view(await call("POST", "/v1/onboarding/handover"));
        expect(done).toMatchObject({ status: "completed", introduction: { businessId } });

        const count = async (sql: string, values: unknown[]) =>
          Number(
            (await pool.query<{ n: string }>(`select count(*) as n from ${sql}`, values)).rows[0]!.n
          );
        expect(await count("cp2_agent_profiles where entity_id = $1", [businessId])).toBe(1);
        expect(
          await count(
            "cp2_agent_profiles where entity_id = $1 and record->>'knowledge' like '%Phone accessories%'",
            [businessId]
          )
        ).toBe(1);
        expect(await count("business_memberships where business_id = $1", [businessId])).toBe(1);
        expect(
          await count(
            "cp2_marketplace_intro_states where account_id = $1 and record->'onboarding'->'handover'->>'businessId' = $2",
            [owner.account.id, businessId]
          )
        ).toBe(1);
        // A later isolate still sees it complete.
        expect(await view(await call("GET", "/v1/onboarding"))).toMatchObject({
          status: "completed"
        });
      } finally {
        await transaction(async (client) => {
          await client.query(
            "select pg_advisory_xact_lock(hashtext('grogoni.cp2.normalized_store'))"
          );
          await deleteLiveFixtureAccounts(client, {
            accountIds,
            businessIds: businessId ? [businessId] : []
          });
        }).catch(() => undefined);
        await pool.end();
      }
    }, 180_000);
  }
);
