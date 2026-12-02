import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import {
  marketplaceAdCycle,
  marketplaceAdCycleMs,
  marketplaceAdLimit
} from "../supabase/functions/api/marketplace-ads";
import {
  createPublicRoutes,
  pinnedSystemShopBusinessId
} from "../supabase/functions/api/public-routes";
import type { Transaction } from "../supabase/functions/api/session-routes";

describe("marketplace advertising cycles", () => {
  it("are fixed 12-hour UTC windows with stable IDs", () => {
    const morning = marketplaceAdCycle(new Date("2026-12-02T03:00:00Z"));
    expect(morning).toMatchObject({
      startsAt: "2026-12-02T00:00:00.000Z",
      endsAt: "2026-12-02T12:00:00.000Z"
    });
    expect(marketplaceAdCycle(new Date("2026-12-02T11:59:59.999Z")).id).toBe(morning.id);
    const evening = marketplaceAdCycle(new Date("2026-12-02T12:00:00Z"));
    expect(evening.id).not.toBe(morning.id);
    expect(evening.startsAt).toBe("2026-12-02T12:00:00.000Z");
    expect(marketplaceAdCycleMs).toBe(43_200_000);
    expect(marketplaceAdLimit).toBe(10);
  });
});

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

interface AdsBody {
  cycleId: string;
  startsAt: string;
  endsAt: string;
  distributedBy: { name: string; handle: string };
  ads: Array<{
    productId: string;
    productName: string;
    price: number;
    seller: { businessId: string; name: string; grogoniId: string; commerceAddress: string };
  }>;
}

describe.skipIf(!databaseUrl)("marketplace advertising on PostgreSQL (Edge route)", () => {
  it("selects at most 10 across shops, stores one batch per cycle, and drops withdrawn offers", async () => {
    const pool = new Pool({ connectionString: databaseUrl, max: 2 });
    const client: PoolClient = await pool.connect();
    try {
      await client.query("begin");
      // The table exists in CI after `pnpm db:migrate`; the statement is idempotent.
      await client.query(
        await readFile(
          new URL("../infra/db/migrations/146_marketplace_ad_cycles.sql", import.meta.url),
          "utf8"
        )
      );
      // Only this test's shops are eligible inside this (rolled back) transaction.
      await client.query(
        `update cp2_products set record = jsonb_set(record, '{quantity}', '0'::jsonb)`
      );
      await client.query("delete from marketplace_ad_cycles");
      const tag = randomUUID().slice(0, 8);
      const shops: Array<{ id: string; name: string; products: string[] }> = [];
      const addShop = async (
        name: string,
        productCount: number,
        presence: Record<string, unknown> | null = { status: "online" }
      ) => {
        const id = randomUUID();
        await client.query(
          "insert into cp2_businesses (entity_id, business_id, record) values ($1, $1, $2)",
          [id, { id, name: `${name} ${tag}`, grogoniId: `grogoni.${name.toLowerCase()}-${tag}` }]
        );
        if (presence)
          await client.query(
            "insert into cp2_shop_presences (entity_id, business_id, record) values ($1, $1, $2)",
            [id, { businessId: id, ...presence }]
          );
        const products: string[] = [];
        for (let index = 0; index < productCount; index += 1) {
          const productId = randomUUID();
          products.push(productId);
          await client.query(
            "insert into cp2_products (entity_id, business_id, record) values ($1, $2, $3)",
            [
              productId,
              id,
              {
                id: productId,
                businessId: id,
                name: `${name} item ${index}`,
                unit: "unit",
                quantity: 5,
                sellingPrice: 100 + index
              }
            ]
          );
        }
        shops.push({ id, name: `${name} ${tag}`, products });
        return { id, products };
      };
      // A huge catalogue must not crowd out the small shops (two-stage selection).
      const big = await addShop("Bigmart", 40);
      for (const name of ["Amani", "Baraka", "Chai", "Duka", "Elimu"]) await addShop(name, 1);
      const hidden = await addShop("Hidden", 3, { status: "private" });
      const optedOut = await addShop("Optout", 3, {
        status: "online",
        marketplacePromotion: false
      });
      // A product without a published price is never advertised.
      const unpriced = randomUUID();
      await client.query(
        "insert into cp2_products (entity_id, business_id, record) values ($1, $2, $3)",
        [
          unpriced,
          shops[1]!.id,
          { id: unpriced, name: "No price", quantity: 9, sellingPrice: null }
        ]
      );

      let now = new Date("2026-12-02T05:00:00Z");
      const transaction = (async (work: (c: PoolClient) => Promise<unknown>) =>
        work(client)) as unknown as Transaction;
      const routes = createPublicRoutes(transaction, { now: () => now });
      const read = async () =>
        (await (await routes(
          new Request("https://grogoni.com/public/marketplace-ads"),
          "/public/marketplace-ads"
        ))!.json()) as AdsBody;

      const first = await read();
      expect(first.distributedBy).toMatchObject({ name: "Grogoni Shop", handle: "@grogoni" });
      expect(first.ads.length).toBe(10);
      const productIds = first.ads.map((ad) => ad.productId);
      expect(new Set(productIds).size).toBe(productIds.length);
      // Every one of the six eligible shops appears before any shop gets a second slot.
      const sellers = new Set(first.ads.map((ad) => ad.seller.businessId));
      expect(sellers.size).toBe(6);
      expect(first.ads.filter((ad) => ad.seller.businessId === big.id).length).toBe(5);
      expect(sellers.has(hidden.id)).toBe(false);
      expect(sellers.has(optedOut.id)).toBe(false);
      expect(sellers.has(pinnedSystemShopBusinessId)).toBe(false);
      expect(productIds).not.toContain(unpriced);
      // Seller attribution is complete.
      expect(first.ads[0]!.seller.commerceAddress).toMatch(/@grogoni\.com$/);

      // The same cycle returns the same stored batch, however often it is read.
      expect((await read()).ads.map((ad) => ad.productId)).toEqual(productIds);
      expect(
        Number((await client.query("select count(*) as n from marketplace_ad_cycles")).rows[0].n)
      ).toBe(1);

      // A withdrawn offer disappears at once, without a new batch.
      const withdrawn = first.ads[0]!.productId;
      await client.query(
        `update cp2_products set record = jsonb_set(record, '{quantity}', '0'::jsonb)
         where entity_id = $1`,
        [withdrawn]
      );
      const afterWithdrawal = await read();
      expect(afterWithdrawal.ads.map((ad) => ad.productId)).toEqual(productIds.slice(1));

      // A shop that opts out mid-cycle loses its placements at once.
      const optingOut = first.ads.find((ad) => ad.seller.businessId !== big.id)!.seller.businessId;
      await client.query(
        `update cp2_shop_presences set record = record || '{"marketplacePromotion": false}'::jsonb
         where entity_id = $1`,
        [optingOut]
      );
      expect((await read()).ads.some((ad) => ad.seller.businessId === optingOut)).toBe(false);

      // The next cycle is a new batch, and the old one has expired.
      now = new Date(now.getTime() + marketplaceAdCycleMs);
      const next = await read();
      expect(next.cycleId).not.toBe(first.cycleId);
      expect(next.startsAt).toBe(first.endsAt);
      expect(
        Number((await client.query("select count(*) as n from marketplace_ad_cycles")).rows[0].n)
      ).toBe(2);
    } finally {
      await client.query("rollback");
      client.release();
      await pool.end();
    }
  });

  it("two isolates starting the same cycle at once agree on one batch", async () => {
    const pool = new Pool({ connectionString: databaseUrl, max: 4 });
    const cycle = marketplaceAdCycle(new Date("2031-01-01T01:00:00Z"));
    try {
      await pool.query(
        await readFile(
          new URL("../infra/db/migrations/146_marketplace_ad_cycles.sql", import.meta.url),
          "utf8"
        )
      );
      await pool.query("delete from marketplace_ad_cycles where cycle_id = $1", [cycle.id]);
      const transaction = (async (work: (c: PoolClient) => Promise<unknown>) => {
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
      }) as unknown as Transaction;
      const routes = createPublicRoutes(transaction, {
        now: () => new Date("2031-01-01T01:00:00Z")
      });
      const bodies = (await Promise.all(
        [0, 1, 2].map(async () =>
          (await routes(
            new Request("https://grogoni.com/public/marketplace-ads"),
            "/public/marketplace-ads"
          ))!.json()
        )
      )) as AdsBody[];
      const batches = new Set(
        bodies.map((body) => JSON.stringify(body.ads.map((a) => a.productId)))
      );
      expect(batches.size).toBe(1);
      expect(
        Number(
          (
            await pool.query(
              "select count(*) as n from marketplace_ad_cycles where cycle_id = $1",
              [cycle.id]
            )
          ).rows[0].n
        )
      ).toBe(1);
    } finally {
      await pool.query("delete from marketplace_ad_cycles where cycle_id = $1", [cycle.id]);
      await pool.end();
    }
  });
});
