import { describe, it, expect, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { createCp2Store } from "../services/api/src/cp2/store";
import { buildApi } from "../services/api/src/app";
import type { RuntimeModelProvider } from "@grogoni/shared-types";
import { vi } from "vitest";

describe("multi-shop unified chat integration", () => {
  let store: ReturnType<typeof createCp2Store>;
  let api: ReturnType<typeof buildApi>;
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
    api = buildApi({ cp2: { store } });

    // Create shopper and sellers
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

    // Create businesses
    const business1 = store.createBusiness({
      sessionId: seller1.session.id,
      name: "Fresh Farms",
      language: "en"
    }).business;
    shop1Id = business1.id;

    const business2 = store.createBusiness({
      sessionId: seller2.session.id,
      name: "Market Hub",
      language: "en"
    }).business;
    shop2Id = business2.id;

    // Add products
    store.createProduct({
      sessionId: seller1.session.id,
      businessId: shop1Id,
      product: { name: "Tomatoes", unit: "kg", quantity: 50, buyingPrice: 30, sellingPrice: 50 }
    });
    store.createProduct({
      sessionId: seller1.session.id,
      businessId: shop1Id,
      product: { name: "Lettuce", unit: "head", quantity: 100, buyingPrice: 15, sellingPrice: 25 }
    });

    store.createProduct({
      sessionId: seller2.session.id,
      businessId: shop2Id,
      product: { name: "Tomatoes", unit: "kg", quantity: 60, buyingPrice: 25, sellingPrice: 45 }
    });
    store.createProduct({
      sessionId: seller2.session.id,
      businessId: shop2Id,
      product: { name: "Onions", unit: "kg", quantity: 80, buyingPrice: 20, sellingPrice: 35 }
    });
  });

  it("API routes are registered and accessible", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "tomatoes", maxResults: 5, sortBy: "price_asc" }
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.discovery).toBeDefined();
    expect(body.discovery.results).toBeInstanceOf(Array);
    expect(body.discovery.results.length).toBeGreaterThan(0);
    expect(body.activeShops).toBeInstanceOf(Array);
  });

  it("multi-shop discovery returns products from all shops", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "tomatoes", maxResults: 10 }
    });

    const body = JSON.parse(response.body) as {
      discovery: { results: Array<{ shopId: string; name: string }> };
    };
    const results = body.discovery.results;

    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.shopId === shop1Id)).toBe(true);
    expect(results.some((r) => r.shopId === shop2Id)).toBe(true);
    expect(results.every((r) => r.name.toLowerCase().includes("tomato"))).toBe(true);
  });

  it("cart endpoint aggregates items from multiple shops", async () => {
    const items = [
      {
        productId: randomUUID(),
        productName: "Tomatoes",
        quantity: 2,
        sellingPrice: 50,
        shopId: shop1Id,
        shopName: "Fresh Farms",
        addedAt: new Date().toISOString()
      },
      {
        productId: randomUUID(),
        productName: "Onions",
        quantity: 1,
        sellingPrice: 35,
        shopId: shop2Id,
        shopName: "Market Hub",
        addedAt: new Date().toISOString()
      }
    ];

    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/cart",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { items }
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body) as {
      itemsByShop: Record<string, unknown[]>;
      grandTotal: number;
    };
    expect(body.itemsByShop[shop1Id]).toHaveLength(1);
    expect(body.itemsByShop[shop2Id]).toHaveLength(1);
    expect(body.grandTotal).toBe(2 * 50 + 1 * 35);
  });

  it("shop context endpoint returns shop information", async () => {
    const response = await api.inject({
      method: "GET",
      url: `/buy/multi-shop/shops/${shop1Id}`,
      headers: { cookie: `grogoni_session=${shopperSessionId}` }
    });

    expect(response.statusCode).toBe(200);
    const shop = JSON.parse(response.body);
    expect(shop.shopName).toBe("Fresh Farms");
    expect(shop.catalogSize).toBe(2);
    expect(shop.isConnected).toBe(true);
  });

  it("price filtering works correctly", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "tomatoes", priceMin: 48, priceMax: 52 }
    });

    const body = JSON.parse(response.body) as {
      discovery: { results: Array<{ sellingPrice: number }> };
    };
    const results = body.discovery.results;
    const allInRange = results.every((r) => r.sellingPrice >= 48 && r.sellingPrice <= 52);
    expect(allInRange).toBe(true);
  });

  it("sorting by price works", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "tomatoes", sortBy: "price_asc" }
    });

    const body = JSON.parse(response.body) as {
      discovery: { results: Array<{ sellingPrice: number }> };
    };
    const results = body.discovery.results;
    for (let i = 1; i < results.length; i++) {
      expect(results[i].sellingPrice).toBeGreaterThanOrEqual(results[i - 1].sellingPrice);
    }
  });

  it("maxResults limit is respected", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "tomatoes", maxResults: 1 }
    });

    const body = JSON.parse(response.body);
    expect(body.discovery.results.length).toBeLessThanOrEqual(1);
  });

  it("requires authentication", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: { "content-type": "application/json" },
      payload: { query: "tomatoes" }
    });

    expect(response.statusCode).toBe(401);
  });

  it("handles empty search results gracefully", async () => {
    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/discover",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { query: "nonexistent-product-xyz" }
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.discovery.results).toHaveLength(0);
  });

  it("unified checkout aggregates delivery costs", async () => {
    const items = [
      {
        productId: randomUUID(),
        productName: "Tomatoes",
        quantity: 1,
        sellingPrice: 50,
        shopId: shop1Id,
        shopName: "Fresh Farms",
        addedAt: new Date().toISOString()
      },
      {
        productId: randomUUID(),
        productName: "Onions",
        quantity: 1,
        sellingPrice: 35,
        shopId: shop2Id,
        shopName: "Market Hub",
        addedAt: new Date().toISOString()
      }
    ];

    const response = await api.inject({
      method: "POST",
      url: "/buy/multi-shop/cart",
      headers: {
        cookie: `grogoni_session=${shopperSessionId}`,
        "content-type": "application/json"
      },
      payload: { items }
    });

    const body = JSON.parse(response.body);
    expect(body.grandDelivery).toBeGreaterThan(0);
    expect(body.estimatedDelivery.earliest).toBeTruthy();
    expect(body.estimatedDelivery.latest).toBeTruthy();
  });
});
