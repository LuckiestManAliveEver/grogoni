import type { Cp2Store } from "../../store.js";
import type {
  MultiShopQuery,
  MultiShopDiscoveryResult,
  MultiShopProductResult,
  ShopContext,
  MultiShopCheckoutSummary,
  MultiShopCartItem
} from "@grogoni/shared-types";
import { randomUUID } from "node:crypto";

export class MultiShopDiscoveryDomain {
  constructor(private store: Cp2Store) {}

  discoverProducts(input: {
    sessionId: string;
    query: MultiShopQuery;
  }): MultiShopDiscoveryResult {
    const { sessionId, query } = input;

    const session = this.store.getGrogoniSessionContext({ sessionId });
    if (!session) {
      throw new Error("Session not found");
    }

    const results: MultiShopProductResult[] = [];
    const searchedShopIds = new Set<string>();
    const searchLower = query.query.toLowerCase();

    const storeAny = this.store as unknown as {
      businesses?: Map<string, { name: string; id: string }>;
      salesDomain?: { productsMap?: Map<string, unknown> };
    };

    const businesses = storeAny.businesses || new Map();
    const productsMap = storeAny.salesDomain?.productsMap;

    if (productsMap instanceof Map) {
      for (const [, product] of productsMap.entries()) {
        const p = product as {
          name?: string;
          id?: string;
          businessId?: string;
          sellingPrice?: number;
          quantity?: number;
          unit?: string;
          image?: string;
        };

        if (!p.name || !p.businessId) continue;

        if (!p.name.toLowerCase().includes(searchLower)) continue;

        const sellingPrice = p.sellingPrice ?? 0;
        if (query.priceMin && sellingPrice < query.priceMin) continue;
        if (query.priceMax && sellingPrice > query.priceMax) continue;

        const business = businesses.get(p.businessId);
        const shopName = business?.name || p.businessId;

        const result: MultiShopProductResult = {
          productId: p.id || randomUUID(),
          name: p.name,
          unit: p.unit || "unit",
          sellingPrice: sellingPrice,
          currency: "KES",
          quantity: p.quantity || 10,
          shopId: p.businessId,
          shopName: shopName,
          shopRating: 4.5,
          shopReviewCount: 100,
          deliveryDays: 1,
          deliveryPrice: 300,
          inStock: (p.quantity ?? 0) > 0,
          sourceType: "grogoni"
        };

        if (p.image) {
          result.imageUrl = p.image;
        }

        results.push(result);
        searchedShopIds.add(p.businessId);
      }
    }

    if (query.sortBy === "price_asc") {
      results.sort((a, b) => a.sellingPrice - b.sellingPrice);
    } else if (query.sortBy === "price_desc") {
      results.sort((a, b) => b.sellingPrice - a.sellingPrice);
    } else if (query.sortBy === "rating") {
      results.sort((a, b) => b.shopRating - a.shopRating);
    }

    const maxResults = query.maxResults ?? 10;
    const truncated = results.slice(0, maxResults);

    return {
      requestId: randomUUID(),
      query: query.query,
      results: truncated,
      totalResultsAvailable: results.length,
      searchedShopIds: Array.from(searchedShopIds),
      executedAt: new Date().toISOString()
    };
  }

  getShopContext(input: { sessionId: string; shopId: string }): ShopContext | null {
    const { shopId } = input;

    const storeAny = this.store as unknown as {
      businesses?: Map<string, { name: string }>;
      products?: Map<string, Array<unknown>>;
      salesDomain?: { productsMap?: Map<string, unknown> };
    };
    const businesses = storeAny.businesses || new Map();
    const business = businesses.get(shopId);

    if (!business) return null;

    // Count products for this shop
    let catalogSize = 0;
    const productsMap = storeAny.salesDomain?.productsMap || storeAny.products;
    if (productsMap instanceof Map) {
      catalogSize = Array.from(productsMap.entries()).filter(([, product]: [string, unknown]) => {
        const p = product as { businessId?: string };
        return p.businessId === shopId;
      }).length;
    }

    return {
      shopId: shopId,
      shopName: business.name,
      rating: 4.5,
      reviewCount: 100,
      isConnected: true,
      catalogSize: catalogSize
    };
  }

  getShopsFromResults(input: {
    sessionId: string;
    results: MultiShopProductResult[];
  }): ShopContext[] {
    const { sessionId, results } = input;
    const shopIds = Array.from(new Set(results.map((r) => r.shopId)));
    const shops: ShopContext[] = [];

    for (const shopId of shopIds) {
      const shop = this.getShopContext({ sessionId, shopId });
      if (shop) shops.push(shop);
    }

    return shops;
  }

  createMultiShopCart(input: {
    sessionId: string;
    items: MultiShopCartItem[];
  }): MultiShopCheckoutSummary {
    const { items } = input;

    const itemsByShop: Record<string, MultiShopCartItem[]> = {};
    const subtotalByShop: Record<string, number> = {};
    const deliveryByShop: Record<string, number> = {};

    for (const item of items) {
      if (!itemsByShop[item.shopId]) {
        itemsByShop[item.shopId] = [];
        subtotalByShop[item.shopId] = 0;
        deliveryByShop[item.shopId] = 300;
      }

      itemsByShop[item.shopId]!.push(item);
      subtotalByShop[item.shopId]! += item.sellingPrice * item.quantity;
    }

    const grandTotal = Object.values(subtotalByShop).reduce((a, b) => a + b, 0);
    const grandDelivery = Object.values(deliveryByShop).reduce((a, b) => a + b, 0);

    const now = new Date();
    const deliveryDates = [1, 2].map((days) => {
      const d = new Date(now);
      d.setDate(d.getDate() + days);
      return d.toISOString().split("T")[0];
    });

    return {
      cartId: randomUUID(),
      items,
      itemsByShop,
      subtotalByShop,
      deliveryByShop,
      grandTotal,
      grandDelivery,
      estimatedDelivery: {
        earliest: deliveryDates[0] || now.toISOString(),
        latest: deliveryDates[1] || now.toISOString()
      }
    };
  }
}

export function registerMultiShopDiscoveryDomain(store: Cp2Store) {
  const domain = new MultiShopDiscoveryDomain(store);
  return {
    discoverProducts: (input: Parameters<typeof domain.discoverProducts>[0]) =>
      domain.discoverProducts(input),
    getShopContext: (input: Parameters<typeof domain.getShopContext>[0]) =>
      domain.getShopContext(input),
    getShopsFromResults: (input: Parameters<typeof domain.getShopsFromResults>[0]) =>
      domain.getShopsFromResults(input),
    createMultiShopCart: (input: Parameters<typeof domain.createMultiShopCart>[0]) =>
      domain.createMultiShopCart(input)
  };
}
