import { describe, it, expect, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { createCp2Store } from "../services/api/src/cp2/store";
import { MultiShopDiscoveryDomain } from "../services/api/src/cp2/domains/multi-shop-discovery/store";
import type { RuntimeModelProvider } from "@grogoni/shared-types";
import { vi } from "vitest";

describe("multi-shop discovery", () => {
  let store: ReturnType<typeof createCp2Store>;
  let discovery: MultiShopDiscoveryDomain;
  let shopperSessionId: string;
  let shop1Id: string;
  let shop2Id: string;

  beforeEach(() => {
    const provider: RuntimeModelProvider = {
      name: "openrouter",
      complete: vi.fn(async () => ({
        provider: "openrouter" as const,
        status: "available" as const,
        outputText: "{}",
        durationMs: 1,
        errorCode: null,
        metadata: {}
      }))
    };

    store = createCp2Store({ runtimeModelProvider: provider });
    discovery = new MultiShopDiscoveryDomain(store);

    const shopper = store.continueWithChannelPin({
      channel: "phone",
      destination: "+254700000721",
      pin: "3927"
    });
    shopperSessionId = shopper.session.id;

    const seller1 = store.continueWithChannelPin({
      channel: "phone",
      destination: "+254700000722",
      pin: "3927"
    });
    const seller2 = store.continueWithChannelPin({
      channel: "phone",
      destination: "+254700000723",
      pin: "3927"
    });

    const business1 = store.createBusiness({
      sessionId: seller1.session.id,
      name: "Kimani Wholesale",
      language: "en"
    }).business;
    shop1Id = business1.id;

    const business2 = store.createBusiness({
      sessionId: seller2.session.id,
      name: "Kioni Foods",
      language: "en"
    }).business;
    shop2Id = business2.id;

    store.createProduct({
      sessionId: seller1.session.id,
      businessId: shop1Id,
      product: {
        name: "Basmati Rice",
        unit: "kg",
        quantity: 100,
        buyingPrice: 80,
        sellingPrice: 120
      }
    });

    store.createProduct({
      sessionId: seller1.session.id,
      businessId: shop1Id,
      product: {
        name: "Jasmine Rice",
        unit: "kg",
        quantity: 50,
        buyingPrice: 70,
        sellingPrice: 110
      }
    });

    store.createProduct({
      sessionId: seller2.session.id,
      businessId: shop2Id,
      product: {
        name: "Basmati Rice",
        unit: "kg",
        quantity: 80,
        buyingPrice: 75,
        sellingPrice: 115
      }
    });

    store.createProduct({
      sessionId: seller2.session.id,
      businessId: shop2Id,
      product: {
        name: "Long Grain Rice",
        unit: "kg",
        quantity: 120,
        buyingPrice: 60,
        sellingPrice: 100
      }
    });
  });

  it("discovers products across multiple shops", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "Rice",
        maxResults: 10
      }
    });

    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results.some((r) => r.shopId === shop1Id)).toBe(true);
    expect(result.results.some((r) => r.shopId === shop2Id)).toBe(true);
    expect(result.searchedShopIds).toContain(shop1Id);
    expect(result.searchedShopIds).toContain(shop2Id);
  });

  it("filters by price range", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "Rice",
        priceMin: 100,
        priceMax: 115,
        maxResults: 10
      }
    });

    const allInRange = result.results.every((r) => r.sellingPrice >= 100 && r.sellingPrice <= 115);
    expect(allInRange).toBe(true);
  });

  it("sorts by price ascending", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "Rice",
        sortBy: "price_asc",
        maxResults: 10
      }
    });

    for (let i = 1; i < result.results.length; i++) {
      expect(result.results[i]!.sellingPrice).toBeGreaterThanOrEqual(
        result.results[i - 1]!.sellingPrice
      );
    }
  });

  it("respects maxResults limit", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "Rice",
        maxResults: 2
      }
    });

    expect(result.results.length).toBeLessThanOrEqual(2);
  });

  it("returns shop context for discovered shops", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "Rice",
        maxResults: 10
      }
    });

    const shops = discovery.getShopsFromResults({
      sessionId: shopperSessionId,
      results: result.results
    });

    expect(shops.length).toBeGreaterThan(0);
    expect(shops.some((s) => s.shopId === shop1Id)).toBe(true);
    expect(shops[0]?.shopName).toBeTruthy();
    expect(shops[0]?.rating).toBeTruthy();
    expect(shops[0]?.catalogSize).toBeGreaterThan(0);
  });

  it("creates unified checkout with multi-shop items", () => {
    const items = [
      {
        productId: randomUUID(),
        productName: "Basmati Rice",
        quantity: 2,
        sellingPrice: 120,
        shopId: shop1Id,
        shopName: "Kimani Wholesale",
        addedAt: new Date().toISOString()
      },
      {
        productId: randomUUID(),
        productName: "Long Grain Rice",
        quantity: 1,
        sellingPrice: 100,
        shopId: shop2Id,
        shopName: "Kioni Foods",
        addedAt: new Date().toISOString()
      }
    ];

    const checkout = discovery.createMultiShopCart({
      sessionId: shopperSessionId,
      items
    });

    expect(checkout.items.length).toBe(2);
    expect(checkout.itemsByShop[shop1Id]).toHaveLength(1);
    expect(checkout.itemsByShop[shop2Id]).toHaveLength(1);
    expect(checkout.subtotalByShop[shop1Id]).toBe(240); // 2 * 120
    expect(checkout.subtotalByShop[shop2Id]).toBe(100); // 1 * 100
    expect(checkout.grandTotal).toBe(340);
    expect(checkout.grandDelivery).toBeGreaterThan(0);
    expect(checkout.estimatedDelivery.earliest).toBeTruthy();
    expect(checkout.estimatedDelivery.latest).toBeTruthy();
  });

  it("tracks shop-specific subtotals and delivery costs", () => {
    const items = [
      {
        productId: randomUUID(),
        productName: "Basmati Rice",
        quantity: 3,
        sellingPrice: 120,
        shopId: shop1Id,
        shopName: "Kimani Wholesale",
        addedAt: new Date().toISOString()
      },
      {
        productId: randomUUID(),
        productName: "Jasmine Rice",
        quantity: 2,
        sellingPrice: 110,
        shopId: shop1Id,
        shopName: "Kimani Wholesale",
        addedAt: new Date().toISOString()
      },
      {
        productId: randomUUID(),
        productName: "Long Grain Rice",
        quantity: 1,
        sellingPrice: 100,
        shopId: shop2Id,
        shopName: "Kioni Foods",
        addedAt: new Date().toISOString()
      }
    ];

    const checkout = discovery.createMultiShopCart({
      sessionId: shopperSessionId,
      items
    });

    expect(checkout.itemsByShop[shop1Id]).toHaveLength(2);
    expect(checkout.itemsByShop[shop2Id]).toHaveLength(1);
    expect(checkout.subtotalByShop[shop1Id]).toBe(360 + 220); // 3*120 + 2*110
    expect(checkout.subtotalByShop[shop2Id]).toBe(100);
    expect(checkout.deliveryByShop[shop1Id]).toBe(300);
    expect(checkout.deliveryByShop[shop2Id]).toBe(300);
    expect(checkout.grandDelivery).toBe(600);
  });

  it("retrieves individual shop context", () => {
    const shop = discovery.getShopContext({
      sessionId: shopperSessionId,
      shopId: shop1Id
    });

    expect(shop).not.toBeNull();
    expect(shop?.shopId).toBe(shop1Id);
    expect(shop?.shopName).toBe("Kimani Wholesale");
    expect(shop?.isConnected).toBe(true);
    expect(shop?.catalogSize).toBe(2);
  });

  it("returns null for non-existent shop", () => {
    const shop = discovery.getShopContext({
      sessionId: shopperSessionId,
      shopId: randomUUID()
    });

    expect(shop).toBeNull();
  });

  it("handles empty search results gracefully", () => {
    const result = discovery.discoverProducts({
      sessionId: shopperSessionId,
      query: {
        query: "NonExistentProduct12345",
        maxResults: 10
      }
    });

    expect(result.results.length).toBe(0);
    expect(result.query).toBe("NonExistentProduct12345");
    expect(result.searchedShopIds.length).toBeGreaterThanOrEqual(0);
  });
});
