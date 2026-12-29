import { describe, expect, it, vi } from "vitest";

import { createGrogoniMarketRuntime, loadMarketShops } from "../apps/web/src/market/grogoni-market";
import { createBrowserMarketRuntime } from "../apps/web/src/market/market-runtime";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

// The 3D market's Grogoni runtime against the real API (docs/frontend/market.md, PR 2): the shop
// directory it stocks the market from, and the storefront order it places for each shop.
// The buyer's device: the market keeps their orders there.
const device = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => device.get(key) ?? null,
  setItem: (key: string, value: string) => void device.set(key, value)
});

describe("the market on the Grogoni API", () => {
  it("stocks the market from public storefronts and orders through a storefront session", async () => {
    const store = createCp2Store();
    store.provisionSystemShop();
    const owner = store.continueWithChannelPin({
      channel: "phone",
      destination: "+254700009187",
      pin: "3927"
    });
    const real = store.createBusiness({
      sessionId: owner.session.id,
      name: "Wambui Greens",
      language: "sw"
    }).business;
    store.createProduct({
      sessionId: owner.session.id,
      businessId: real.id,
      product: { name: "Tomatoes", sku: null, unit: "kg", quantity: 9, sellingPrice: 110 }
    });
    const app = buildApi({ cp2: { store } });
    const getAsGuest = async <T>(path: string, capabilityToken: string): Promise<T> => {
      const response = await app.inject({
        method: "GET",
        url: path,
        headers: { "x-grogoni-storefront-capability": capabilityToken }
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<T>();
    };
    const get = async <T>(path: string): Promise<T> => {
      const response = await app.inject({ method: "GET", url: path });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<T>();
    };
    const post = async <T>(path: string, body: Record<string, unknown>): Promise<T> => {
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { "content-type": "application/json" },
        payload: JSON.stringify(body)
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<T>();
    };

    const shops = await loadMarketShops(get);
    // Grogoni Shop is public too, but its prices are made up: only the real shop is stocked.
    expect(shops.map((candidate) => candidate.name)).toEqual(["Wambui Greens"]);
    const shop = shops[0];
    const product = shop!.products[0]!;
    expect(product.price).toBe(110);

    const runtime = createGrogoniMarketRuntime({
      base: createBrowserMarketRuntime({ dictation: null, speech: null }),
      shops,
      me: { name: "Market shopper", phone: "+254700009188" },
      askDetails: async () => null,
      sell: () => undefined,
      post,
      getAsGuest,
      visitorId: () => "market-visitor-1"
    });
    const result = await runtime.order({
      shopId: shop!.id,
      shopName: shop!.name,
      items: [{ productId: product.id, quantity: 2 }],
      delivery: "pickup"
    });

    expect(result.number).toMatch(/^#[A-Z0-9-]{6}$/);
    const snapshot = store.snapshot();
    // A request only: the goods stay in stock until the shop confirms the sale.
    expect(snapshot.products.find((p) => p.id === product.id)!.quantity).toBe(9);
    expect(snapshot.publicOrders).toHaveLength(1);
    expect(snapshot.publicOrders[0]).toMatchObject({ customerName: "Market shopper" });
    expect(snapshot.payments).toHaveLength(0);
    expect(snapshot.mpesaPayments).toHaveLength(0);

    // The buyer follows it from this device: the shop accepts, and the market says so.
    expect(runtime.orders()[0]).toMatchObject({ total: 220, status: "requested" });
    store.decidePublicOrder({
      sessionId: owner.session.id,
      businessId: real.id,
      orderId: snapshot.publicOrders[0]!.id,
      status: "accepted"
    });
    await runtime.refreshOrders();
    expect(runtime.orders()[0]).toMatchObject({ status: "accepted" });
    await app.close();
  });

  it("puts a shopper's question to the shop's own agent and returns its reply", async () => {
    const provider = {
      name: "test-provider",
      complete: async () => ({
        provider: "test-provider",
        status: "available" as const,
        outputText: JSON.stringify({ type: "response", message: "Yes, they came in today." }),
        durationMs: 1,
        errorCode: null,
        metadata: {}
      })
    };
    const store = createCp2Store({ runtimeModelProvider: provider as never });
    store.provisionSystemShop();
    const app = buildApi({ cp2: { store } });
    const post = async <T>(path: string, body: Record<string, unknown>): Promise<T> => {
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { "content-type": "application/json" },
        payload: JSON.stringify(body)
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<T>();
    };
    const get = async <T>(path: string): Promise<T> =>
      (await app.inject({ method: "GET", url: path })).json<T>();
    const shops = await loadMarketShops(get);
    const runtime = createGrogoniMarketRuntime({
      base: createBrowserMarketRuntime({ dictation: null, speech: null }),
      shops,
      me: null,
      askDetails: async () => null,
      sell: () => undefined,
      post,
      getAsGuest: (async () => ({ orders: [], messages: [] })) as never,
      visitorId: () => "market-visitor-2"
    });
    await expect(runtime.askShop("grogoni.grogoni", "Are the wafers fresh?")).resolves.toBe(
      "Yes, they came in today."
    );
    await app.close();
  });
});
