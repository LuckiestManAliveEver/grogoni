import type { ProductSummary } from "@grogoni/shared-types";
import type { PoolClient } from "pg";
import type { MarketDirectory } from "./cp2/domains/catalogue-sharing/market-directory.js";
import { systemShop } from "./cp2/domains/system-shop/catalogue.js";

/**
 * Shops a seller may see (market-directory.ts), read in SQL inside the request's transaction.
 * $1 viewer, $2 Grogoni Shop, $3 shared stock lists only, $4 one shop or ''. Read only: other
 * shops are never loaded into the request's store nor locked, so one busy shop cannot hold up a
 * seller who is only looking.
 */
const visibleShops = `
  select b.entity_id as id, b.record->>'grogoniId' as grogoni_id, b.record->>'name' as name,
    coalesce(p.record->>'catalogueShareable', 'false') = 'true' as shareable,
    coalesce(p.record->>'status', 'online') <> 'private' as listed,
    p.record->>'updatedAt' as updated_at
  from cp2_businesses b left join cp2_shop_presences p on p.entity_id = b.entity_id
  where b.entity_id <> $1 and b.entity_id <> $2 and ($4 = '' or b.entity_id = $4)
    and coalesce(b.record->>'quarantined', 'false') <> 'true'
    and (coalesce(p.record->>'catalogueShareable', 'false') = 'true'
      or (not $3::boolean and coalesce(p.record->>'status', 'online') <> 'private'))`;

/** A shared stock list is read whole; any other shop only as buyers see it (in stock). */
const visibleProduct = `(shop.shareable or (c.record->>'quantity')::numeric > 0)`;

export function createEdgeMarketDirectory(client: Pick<PoolClient, "query">): MarketDirectory {
  return {
    async shops(input) {
      const result = await client.query<{
        id: string;
        grogoni_id: string;
        name: string;
        shareable: boolean;
        listed: boolean;
        updated_at: string | null;
        products: number;
      }>(
        `with shop as (${visibleShops})
        select shop.*, (select count(*)::int from cp2_products c
          where c.business_id = shop.id and ${visibleProduct}) as products
        from shop
        where $5 = '' or position($5 in lower(shop.name)) > 0
          or position($5 in lower(shop.grogoni_id)) > 0
          or ($6::boolean and exists (select 1 from cp2_products c where c.business_id = shop.id
            and ${visibleProduct} and position($5 in lower(c.record->>'name')) > 0))
        order by lower(shop.name), shop.id limit $7`,
        [
          input.viewerBusinessId,
          systemShop.businessId,
          input.shareableOnly,
          input.shopId ?? "",
          input.search,
          input.inProducts === true,
          input.limit
        ]
      );
      return result.rows.map((row) => ({
        id: row.id,
        grogoniId: row.grogoni_id,
        name: row.name,
        shareable: row.shareable,
        listed: row.listed,
        productCount: row.products,
        updatedAt: row.updated_at ?? new Date(0).toISOString()
      }));
    },
    async products(input) {
      const result = await client.query<{
        product: ProductSummary;
        id: string;
        grogoni_id: string;
        name: string;
        shareable: boolean;
      }>(
        `with shop as (${visibleShops})
        select c.record as product, shop.id, shop.grogoni_id, shop.name, shop.shareable
        from shop join cp2_products c on c.business_id = shop.id
        where ${visibleProduct}
          and ($5 = '' or position($5 in lower(c.record->>'name')) > 0)
          and ($6::text[] is null or c.entity_id = any($6::text[]))
        order by lower(shop.name), shop.id, c.record->>'createdAt', c.entity_id
        offset $7 limit $8`,
        [
          input.viewerBusinessId,
          systemShop.businessId,
          input.shareableOnly,
          input.shopId ?? "",
          input.search,
          input.productIds === undefined ? null : [...input.productIds],
          input.offset,
          input.limit
        ]
      );
      return result.rows.map((row) => ({
        product: row.product,
        shop: {
          id: row.id,
          grogoniId: row.grogoni_id,
          name: row.name,
          shareable: row.shareable
        }
      }));
    }
  };
}
