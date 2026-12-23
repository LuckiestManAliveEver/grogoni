/*
 * The market on Grogoni's data (docs/frontend/market.md, PR 2): public storefronts become the
 * market's shops, and an order goes to each shop as a storefront order. A storefront order creates
 * the shop's order and an unpaid invoice; nothing here takes or moves money.
 */
import type { KeeperRuntime } from "./market-keeper";
import type { MarketRuntime } from "./market-runtime";

/** One product as the public storefront directory lists it. */
export interface StorefrontProduct {
  id: string;
  name: string;
  unit: string;
  available: boolean;
  sellingPrice: number | null;
  /** The shelf its shopkeeper put it on (their own "Shelf" product field); absent on older APIs. */
  shelf?: string | null;
}

/** One shop as the public storefront directory lists it. */
export interface StorefrontListing {
  agentId: string;
  businessName: string;
  /** The shop's shelves in its own order; absent when it set none (or on older APIs). */
  shelves?: string[];
  products: StorefrontProduct[];
}

/** What the engine reads before it builds the world: every shop with its priced goods. */
export interface MarketPreload {
  shops: Array<{
    id: string;
    name: string;
    products: Array<{
      id: string;
      name: string;
      unit: string;
      price: number;
      available: boolean;
      shelf: string | null;
    }>;
    /** The order the shopkeeper walks their shelves in ("Rafu zangu"). */
    shelves: string[];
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
  /** Opens Grogoni's own screens (messages, orders, account) as a panel over the market. */
  panel?: () => void;
  /** A question to one shop's own agent (its storefront), answered on the shop's chosen model. */
  askShop: (shopId: string, text: string) => Promise<string | null>;
  /** Tells a shop what a shopper asked for that it does not list (a count for the shop). */
  want: (shopId: string, words: string) => Promise<void>;
  /** The signed-in person's own shop, when they have one: they stand behind its counter. */
  keeper?: KeeperRuntime;
}

export type MarketPurpose = "world" | "shop" | "host" | "keeper";

/**
 * Which of the market model's jobs a request is. The engine words each request itself (it was
 * written for claude.ai, where every call goes to one model); Grogoni sends each job with its own
 * instructions (services/api/src/cp2/domains/market).
 */
export function marketPurpose(prompt: string): MarketPurpose {
  if (/^You are the world model\b/u.test(prompt)) return "world";
  if (/^You are the shop designer\b/u.test(prompt)) return "shop";
  if (/^You are the stock clerk\b/u.test(prompt)) return "keeper";
  return "host";
}

/**
 * The engine's `sample` capability on Grogoni's market model (POST /v1/market/generate). Images are
 * not offered, so the engine hides the photo-inventory path. A refusal that needs sign-in reads as
 * `not_granted`, which turns the engine back to its rules for the rest of the visit.
 */
export function marketSample(post: PostJson) {
  return {
    limits: async () => ({ images: false, webSearch: false }),
    async json(prompt: string) {
      try {
        const result = await post<{ json: Record<string, unknown> }>("/v1/market/generate", {
          purpose: marketPurpose(prompt),
          prompt
        });
        return result.json;
      } catch (error) {
        const status = (error as { status?: number }).status;
        const code = (error as { code?: string }).code;
        if (status === 401 || code === "auth_required") {
          throw { code: "not_granted", message: "Sign in to use the market's model." };
        }
        if (status === 429 || code === "market_generation_limited") {
          throw { code: "rate_limited", message: "The market's model is busy for you." };
        }
        throw { code: "unavailable", message: "The market's model did not answer." };
      }
    }
  };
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
          available: product.available,
          shelf:
            typeof product.shelf === "string" && product.shelf.trim() ? product.shelf.trim() : null
        })),
      shelves: Array.isArray(shop.shelves)
        ? shop.shelves.filter((name): name is string => typeof name === "string")
        : []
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
  panel?: () => void;
  post: PostJson;
  visitorId: () => string;
  /** The market model; null keeps the engine on its rules (for example a signed-out visitor). */
  sample?: ReturnType<typeof marketSample> | null;
  keeper?: KeeperRuntime | null;
}): GrogoniMarketRuntime {
  let details: BuyerDetails | null = options.me;
  const sessions = new Map<string, Promise<string>>();
  const storefrontSession = (shopId: string) => {
    let token = sessions.get(shopId);
    if (token === undefined) {
      token = options
        .post<{ capabilityToken: string }>(
          `/public/storefronts/${encodeURIComponent(shopId)}/sessions`,
          { visitorId: options.visitorId(), displayName: details?.name ?? null }
        )
        .then((session) => session.capabilityToken);
      token.catch(() => sessions.delete(shopId));
      sessions.set(shopId, token);
    }
    return token;
  };
  return {
    use: (name) =>
      name === "sample" && options.sample !== undefined
        ? Promise.resolve(options.sample)
        : options.base.use(name),
    async askShop(shopId, text) {
      const capabilityToken = await storefrontSession(shopId);
      const result = await options.post<{ agentReply: { body: string } | null }>(
        `/public/storefronts/${encodeURIComponent(shopId)}/messages`,
        { capabilityToken, body: text, attachmentNames: [] }
      );
      return result.agentReply?.body ?? null;
    },
    async want(shopId, words) {
      const capabilityToken = await storefrontSession(shopId);
      await options.post(`/public/storefronts/${encodeURIComponent(shopId)}/wants`, {
        capabilityToken,
        words
      });
    },
    preload: { shops: options.shops, me: options.me },
    sell: options.sell,
    ...(options.keeper ? { keeper: options.keeper } : {}),
    ...(options.panel === undefined ? {} : { panel: options.panel }),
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
