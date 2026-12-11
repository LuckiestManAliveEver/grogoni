import { createRequire } from "node:module";
import { randomInt } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import { deleteLiveFixtureAccounts } from "../scripts/live-fixture-cleanup.mjs";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";
import { seedCatalogue } from "../services/api/src/cp2/domains/catalogue-sharing/seed-catalogue";

vi.mock("../services/api/src/edge-store-dependencies", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createEdgeStoreDependencies: () => ({})
}));

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

/**
 * Edge loads only the asking shop, so usual market-list prices are read in SQL across every
 * shop, and "Omba" reaches the asked shop through `recipient` (docs/commerce/stock-sources.md).
 */
describe.skipIf(!databaseUrl)("stock sources through the Edge runtime on PostgreSQL", () => {
  it("shows usual prices from other shops and delivers an Omba request", async () => {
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
    const item = seedCatalogue.products[0]!;
    const owners = [0, 1, 2, 3].map(() =>
      store.continueWithChannelPin({
        channel: "phone",
        destination: `+2547${String(randomInt(10_000_000, 99_999_999))}`,
        pin: "3927"
      })
    );
    const shops = owners.map(
      (owner, index) =>
        store.createBusiness({
          sessionId: owner.session.id,
          name: `Duka la bei ${index + 1}`,
          language: "sw"
        }).business
    );
    try {
      await transaction((client) =>
        saveTransactionalCp2Snapshot(client, store.snapshot(), baseline)
      );

      const call = async (ownerIndex: number, method: string, path: string, body?: unknown) => {
        const isolate = await createEdgeDomainRoutes({
          transaction,
          approvalTransaction: transaction
        });
        const response = await isolate.routes(
          new Request(`https://grogoni.com${path}`, {
            method,
            headers: {
              cookie: `grogoni_session=${owners[ownerIndex]!.session.id}`,
              "content-type": "application/json",
              origin: "https://grogoni.com"
            },
            ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) })
          }),
          path.split("?")[0]!
        );
        expect(response!.status, await response!.clone().text()).toBe(200);
        return response!.json();
      };

      // Three shops copy the same market-list item and price it, as the app does.
      for (const [index, price] of [100, 120, 200].entries()) {
        const [copy] = (await call(
          index,
          "POST",
          `/businesses/${shops[index]!.id}/catalogue-marketplace/shops/dataset%3A${seedCatalogue.id}/duplicate`,
          { productIds: [item.id] }
        )) as { id: string; name: string; unit: string }[];
        await call(index, "PATCH", `/businesses/${shops[index]!.id}/products/${copy!.id}`, {
          name: copy!.name,
          unit: copy!.unit,
          quantity: 0,
          buyingPrice: null,
          sellingPrice: price
        });
      }

      const products = (await call(
        3,
        "GET",
        `/businesses/${shops[3]!.id}/catalogue-marketplace/shops/dataset%3A${seedCatalogue.id}/products?search=${encodeURIComponent(item.name)}&limit=5`
      )) as { id: string; usualPrice?: unknown }[];
      expect(products.find((product) => product.id === item.id)?.usualPrice).toEqual({
        low: 110,
        high: 160,
        shops: 3
      });

      expect(
        await call(0, "POST", `/businesses/${shops[0]!.id}/catalogue-marketplace/requests`, {
          recipient: shops[1]!.grogoniId
        })
      ).toMatchObject({ status: "sent", businessId: shops[1]!.id });
      const inbox = (await call(1, "GET", `/businesses/${shops[1]!.id}/notifications`)) as {
        notifications: { type: string; sourceId: string | null }[];
      };
      expect(
        inbox.notifications.filter((notice) => notice.type === "catalogue_share_request")
      ).toEqual([expect.objectContaining({ sourceId: shops[0]!.id })]);
    } finally {
      await transaction((client) =>
        deleteLiveFixtureAccounts(client, {
          accountIds: owners.map((owner) => owner.account.id),
          businessIds: shops.map((shop) => shop.id)
        })
      );
      await pool.end();
    }
  }, 120_000);
});
