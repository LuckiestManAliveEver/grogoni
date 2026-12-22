/*
 * The market on Grogoni's data (docs/frontend/market.md, PR 2): public storefronts become the
 * market's shops, and an order goes to each shop as a storefront order. A storefront order creates
 * the shop's order and an unpaid invoice; nothing here takes or moves money.
 */
import type { MarketRuntime } from "./market-runtime";

/** One product as the public storefront directory lists it. */
export interface StorefrontProduct {
  id: string;
  name: string;
  unit: string;
  available: boolean;
  sellingPrice: number | null;
}

/** One shop as the public storefront directory lists it. */
export interface StorefrontListing {
  agentId: string;
  businessName: string;
  products: StorefrontProduct[];
}

/** What the engine reads before it builds the world: every shop with its priced goods. */
export interface MarketPreload {
  shops: Array<{
    id: string;
    name: string;
    products: Array<{ id: string; name: string; unit: string; price: number; available: boolean }>;
  }>;
  me: BuyerDetails | null;
}

export interface BuyerDetails {
  name: string;
  phone: string;
}

/** What the engine sends for one shop when the shopper says "send my order". */
export interface MarketOrderRequest {
  shopId: string;
  shopName: string;
  items: Array<{ productId: string; quantity: number }>;
  delivery?: string;
}

export interface MarketOrderResult {
  number: string;
}

export interface GrogoniMarketRuntime extends MarketRuntime {
  preload: MarketPreload;
  order: (request: MarketOrderRequest) => Promise<MarketOrderResult>;
  sell: () => void;
}

type GetJson = <T>(path: string) => Promise<T>;
type PostJson = <T>(path: string, body: Record<string, unknown>) => Promise<T>;

/** Shops for the market: up to 50 public storefronts, keeping only goods that have a price. */
export async function loadMarketShops(get: GetJson): Promise<MarketPreload["shops"]> {
  const { storefronts } = await get<{ storefronts: StorefrontListing[] }>(
    "/public/storefronts?limit=50"
  );
  return storefronts
    .filter((shop) => typeof shop.agentId === "string" && shop.businessName)
    .map((shop) => ({
      id: shop.agentId,
      name: shop.businessName,
      products: shop.products
        .filter((product) => typeof product.sellingPrice === "number" && product.sellingPrice > 0)
        .map((product) => ({
          id: product.id,
          name: product.name,
          unit: product.unit,
          price: product.sellingPrice as number,
          available: product.available
        }))
    }));
}

/** The delivery choice the engine keeps, as words the shop reads on the order. */
export function deliveryNote(delivery: string | undefined): string {
  if (delivery === undefined || delivery === "" || delivery === "pickup") {
    return "Ordered in the market. Pickup.";
  }
  if (delivery === "boda") return "Ordered in the market. Boda delivery.";
  return `Ordered in the market. Delivery by the shared lorry (${delivery}).`;
}

export function createGrogoniMarketRuntime(options: {
  base: MarketRuntime;
  shops: MarketPreload["shops"];
  me: BuyerDetails | null;
  askDetails: (shopName: string) => Promise<BuyerDetails | null>;
  sell: () => void;
  post: PostJson;
  visitorId: () => string;
}): GrogoniMarketRuntime {
  let details: BuyerDetails | null = options.me;
  return {
    use: (name) => options.base.use(name),
    preload: { shops: options.shops, me: options.me },
    sell: options.sell,
    async order(request) {
      if (details === null) details = await options.askDetails(request.shopName);
      if (details === null) {
        throw { code: "details_needed", message: "Name and phone are needed to order." };
      }
      const path = `/public/storefronts/${encodeURIComponent(request.shopId)}`;
      const session = await options.post<{ capabilityToken: string }>(`${path}/sessions`, {
        visitorId: options.visitorId(),
        displayName: details.name
      });
      const order = await options.post<{ id: string }>(`${path}/orders`, {
        capabilityToken: session.capabilityToken,
        customerName: details.name,
        phone: details.phone,
        note: deliveryNote(request.delivery),
        items: request.items
      });
      return { number: `#${order.id.slice(0, 6).toUpperCase()}` };
    }
  };
}
