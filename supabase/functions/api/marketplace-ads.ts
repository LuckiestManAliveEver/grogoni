import type { Transaction } from "./session-routes.ts";

/**
 * Marketplace advertising statuses, distributed by Grogoni Shop (docs/marketplace/advertising.md).
 *
 * - One shared batch of at most 10 placements per 12-hour UTC cycle, for every homepage feed.
 * - Two-stage random selection with no model call: eligible shops are shuffled, then each shop's
 *   eligible products; placements go round-robin across shops (one product from every shop before
 *   any shop gets a second), so a large catalogue cannot crowd out small shops, and a product
 *   appears at most once per cycle.
 * - The shuffle is seeded by the cycle ID (md5 of cycle and record ID) and the batch is stored on
 *   first use with `on conflict do nothing`: concurrent isolates, retries and restarts all end with
 *   the same single batch, and no scheduler or open app is needed.
 * - Every read re-checks each placement against the live records, so a withdrawn product, a shop
 *   that went private or opted out, or a sold-out offer disappears at once.
 *
 * Only data a shop already publishes on its public storefront is used: name, Grogoni ID, product
 * name and published selling price. No stock count, cost, customer or private record is read out.
 */

export const marketplaceAdCycleMs = 12 * 60 * 60 * 1000;
export const marketplaceAdLimit = 10;
/** Bumping this starts a fresh batch for the current cycle (selection rules changed). */
export const marketplaceAdSelectionVersion = 1;

export interface MarketplaceAdCycle {
  id: string;
  startsAt: string;
  endsAt: string;
}

/** The 12-hour UTC cycle containing `now` (00:00-12:00 and 12:00-24:00 UTC). */
export function marketplaceAdCycle(now: Date): MarketplaceAdCycle {
  const index = Math.floor(now.getTime() / marketplaceAdCycleMs);
  return {
    id: `ads-v${marketplaceAdSelectionVersion}-${index}`,
    startsAt: new Date(index * marketplaceAdCycleMs).toISOString(),
    endsAt: new Date((index + 1) * marketplaceAdCycleMs).toISOString()
  };
}

/**
 * A product the marketplace may advertise: in a shop whose storefront is public, not quarantined
 * and not opted out (`marketplacePromotion: false` on its presence), in stock, with a published
 * selling price above zero. Grogoni Shop's own demo products are never advertised.
 */
const eligibleOffers = `
  from cp2_products c
  join cp2_businesses b on b.entity_id = c.business_id
  left join cp2_shop_presences p on p.entity_id = b.entity_id
  where coalesce(p.record->>'status', 'online') <> 'private'
    and coalesce(p.record->>'marketplacePromotion', 'true') <> 'false'
    and coalesce(b.record->>'quarantined', 'false') <> 'true'
    and b.entity_id <> $1
    and (c.record->>'quantity')::numeric > 0
    and jsonb_typeof(c.record->'sellingPrice') = 'number'
    and (c.record->>'sellingPrice')::numeric > 0`;

interface Placement {
  productId: string;
  businessId: string;
}

export interface MarketplaceAd {
  placementId: string;
  productId: string;
  productName: string;
  unit: string | null;
  price: number;
  currency: string;
  seller: {
    businessId: string;
    name: string;
    grogoniId: string;
    commerceAddress: string;
  };
}

export function createMarketplaceAdsRoute(
  transaction: Transaction,
  options: { systemShopBusinessId: string; now?: () => Date }
) {
  return async (): Promise<Response> => {
    const cycle = marketplaceAdCycle(options.now?.() ?? new Date());
    const ads = await transaction(async (client) => {
      let stored = (
        await client.query("select placements from marketplace_ad_cycles where cycle_id = $1", [
          cycle.id
        ])
      ).rows[0]?.placements as Placement[] | undefined;
      if (stored === undefined) {
        // Stage 1 shuffles shops, stage 2 each shop's products; round-robin across shops.
        const selected = await client.query(
          `with offers as (
             select c.entity_id as product_id, b.entity_id as business_id,
               md5($2 || ':shop:' || b.entity_id) as shop_order,
               row_number() over (partition by b.entity_id
                 order by md5($2 || ':product:' || c.entity_id)) as product_round
             ${eligibleOffers}
           )
           select product_id, business_id from offers
           order by product_round, shop_order limit $3`,
          [options.systemShopBusinessId, cycle.id, marketplaceAdLimit]
        );
        const placements: Placement[] = selected.rows.map((row) => ({
          productId: String(row.product_id),
          businessId: String(row.business_id)
        }));
        // First writer wins; everyone then reads the same stored batch.
        await client.query(
          `insert into marketplace_ad_cycles (cycle_id, starts_at, ends_at, placements)
           values ($1, $2, $3, $4::jsonb) on conflict (cycle_id) do nothing`,
          [cycle.id, cycle.startsAt, cycle.endsAt, JSON.stringify(placements)]
        );
        stored = (
          await client.query("select placements from marketplace_ad_cycles where cycle_id = $1", [
            cycle.id
          ])
        ).rows[0]?.placements as Placement[];
      }
      if (!stored.length) return [] as MarketplaceAd[];
      // Live re-check: only placements whose offer is still eligible right now.
      const live = await client.query(
        `select c.entity_id as product_id, c.record->>'name' as product_name,
           c.record->>'unit' as unit, (c.record->>'sellingPrice')::numeric as price,
           coalesce(b.record->>'currency', 'KES') as currency,
           b.entity_id as business_id, b.record->>'name' as business_name,
           b.record->>'grogoniId' as grogoni_id
         ${eligibleOffers}
           and c.entity_id = any($2::text[])`,
        [options.systemShopBusinessId, stored.map((placement) => placement.productId)]
      );
      const byProduct = new Map(live.rows.map((row) => [String(row.product_id), row]));
      return stored.flatMap((placement): MarketplaceAd[] => {
        const row = byProduct.get(placement.productId);
        if (!row || String(row.business_id) !== placement.businessId) return [];
        const grogoniId = String(row.grogoni_id);
        return [
          {
            placementId: `${cycle.id}:${placement.productId}`,
            productId: placement.productId,
            productName: String(row.product_name),
            unit: row.unit === null ? null : String(row.unit),
            price: Number(row.price),
            currency: String(row.currency),
            seller: {
              businessId: placement.businessId,
              name: String(row.business_name),
              grogoniId,
              commerceAddress: `${grogoniId
                .trim()
                .toLowerCase()
                .replace(/^grogoni\./, "")}@grogoni.com`
            }
          }
        ];
      });
    });
    return Response.json(
      {
        cycleId: cycle.id,
        startsAt: cycle.startsAt,
        endsAt: cycle.endsAt,
        distributedBy: { name: "Grogoni Shop", handle: "@grogoni", label: "Marketplace ad" },
        ads: ads.slice(0, marketplaceAdLimit)
      },
      // Short: a withdrawn offer must not linger in caches.
      { headers: { "cache-control": "public, max-age=60" } }
    );
  };
}
