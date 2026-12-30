import type { BusinessSummary, ProductSummary, ShopPresenceSummary } from "@grogoni/shared-types";
import { isSystemShopBusinessId } from "../system-shop/catalogue.js";

/**
 * The other shops a seller can see: whose stock list may be copied, and what is for sale in the
 * market. It is the one place catalogue sharing and the assistant read another shop from.
 *
 * The Edge API loads only the asking seller's own shop into its store, so there the directory is
 * read in SQL (edge-market-directory.ts). Reading it from the store's maps would show no other
 * shop at all, and would refuse every copy as not found.
 */
export interface MarketDirectoryShop {
  id: string;
  grogoniId: string;
  name: string;
  /** The owner turned on sharing the stock list: it may be copied. */
  shareable: boolean;
  /** Open to buyers in the market (every shop that is not private). */
  listed: boolean;
  /** Everything on the stock list when shared; otherwise only what buyers see, in stock. */
  productCount: number;
  updatedAt: string;
}

export interface MarketDirectoryProduct {
  product: ProductSummary;
  shop: Pick<MarketDirectoryShop, "id" | "grogoniId" | "name" | "shareable">;
}

export interface MarketDirectory {
  /** Never the viewer's shop, Grogoni Shop, a quarantined shop, or one neither listed nor shared. */
  shops(input: {
    viewerBusinessId: string;
    shareableOnly: boolean;
    /** Lower-cased; matches the name and Grogoni ID, and with `inProducts` what is for sale. */
    search: string;
    inProducts?: boolean;
    shopId?: string;
    limit: number;
  }): Promise<MarketDirectoryShop[]>;
  /**
   * Products of one shop or of the whole market, by name. A shared stock list is read whole;
   * any other shop only as buyers see it (in stock).
   */
  products(input: {
    viewerBusinessId: string;
    shopId?: string;
    shareableOnly: boolean;
    search: string;
    productIds?: readonly string[];
    offset: number;
    limit: number;
  }): Promise<MarketDirectoryProduct[]>;
}

/** The directory of a store that holds every shop (the Node API and tests). */
export function createStoreMarketDirectory(deps: {
  businesses: Map<string, BusinessSummary>;
  quarantinedBusinessIds: Set<string>;
  shopPresenceForBusiness: (businessId: string) => ShopPresenceSummary;
  productsForBusiness: (businessId: string) => ProductSummary[];
}): MarketDirectory {
  const visible = (viewerBusinessId: string, shareableOnly: boolean, shopId?: string) =>
    (shopId === undefined
      ? [...deps.businesses.values()]
      : [deps.businesses.get(shopId)].filter((shop) => shop !== undefined)
    )
      .filter(
        (business) =>
          business.id !== viewerBusinessId &&
          !isSystemShopBusinessId(business.id) &&
          !deps.quarantinedBusinessIds.has(business.id)
      )
      .map((business) => {
        const presence = deps.shopPresenceForBusiness(business.id);
        const shareable = presence.catalogueShareable;
        const products = deps
          .productsForBusiness(business.id)
          .filter((product) => shareable || product.quantity > 0);
        const shop: MarketDirectoryShop = {
          id: business.id,
          grogoniId: business.grogoniId,
          name: business.name,
          shareable,
          listed: presence.status !== "private",
          productCount: products.length,
          updatedAt: presence.updatedAt
        };
        return { shop, products };
      })
      .filter(({ shop }) => shop.shareable || (!shareableOnly && shop.listed))
      .sort((left, right) => left.shop.name.localeCompare(right.shop.name));
  return {
    async shops(input) {
      return visible(input.viewerBusinessId, input.shareableOnly, input.shopId)
        .filter(
          ({ shop, products }) =>
            input.search === "" ||
            [
              shop.name,
              shop.grogoniId,
              ...(input.inProducts ? products.map((product) => product.name) : [])
            ].some((value) => value.toLowerCase().includes(input.search))
        )
        .slice(0, input.limit)
        .map(({ shop }) => shop);
    },
    async products(input) {
      const wanted = input.productIds === undefined ? null : new Set(input.productIds);
      return visible(input.viewerBusinessId, input.shareableOnly, input.shopId)
        .flatMap(({ shop, products }) =>
          products
            .filter(
              (product) =>
                product.name.toLowerCase().includes(input.search) &&
                (wanted === null || wanted.has(product.id))
            )
            .map((product) => ({
              product,
              shop: {
                id: shop.id,
                grogoniId: shop.grogoniId,
                name: shop.name,
                shareable: shop.shareable
              }
            }))
        )
        .slice(input.offset, input.offset + input.limit);
    }
  };
}
