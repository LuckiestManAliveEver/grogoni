import { describe, expect, it } from "vitest";

import { createGrogoniMarketRuntime, loadMarketShops } from "../apps/web/src/market/grogoni-market";
import { createBrowserMarketRuntime } from "../apps/web/src/market/market-runtime";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

// The 3D market's Grogoni runtime against the real API (docs/frontend/market.md, PR 2): the shop
// directory it stocks the market from, and the storefront order it places for each shop.
describe("the market on the Grogoni API", () => {
  it("stocks the market from public storefronts and orders through a storefront session", async () => {
    const store = createCp2Store();
    store.provisionSystemShop();
    const app = buildApi({ cp2: { store } });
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
    const shop = shops.find((candidate) => candidate.products.some((p) => p.available));
    expect(shop, "the Marketplace Agent's shop is public and has priced goods").toBeDefined();
    const product = shop!.products.find((p) => p.available)!;
    expect(product.price).toBeGreaterThan(0);

    const runtime = createGrogoniMarketRuntime({
      base: createBrowserMarketRuntime({ dictation: null, speech: null }),
      shops,
      me: { name: "Market shopper", phone: "+254700009188" },
      askDetails: async () => null,
      sell: () => undefined,
      post,
      visitorId: () => "market-visitor-1"
    });
    const before = store.snapshot().products.find((p) => p.id === product.id)!.quantity;
    const result = await runtime.order({
      shopId: shop!.id,
      shopName: shop!.name,
      items: [{ productId: product.id, quantity: 2 }],
      delivery: "pickup"
    });

    expect(result.number).toMatch(/^#[A-Z0-9-]{6}$/);
    const snapshot = store.snapshot();
    expect(snapshot.products.find((p) => p.id === product.id)!.quantity).toBe(before - 2);
    expect(snapshot.publicOrders).toHaveLength(1);
    expect(snapshot.publicOrders[0]).toMatchObject({ customerName: "Market shopper" });
    expect(snapshot.payments).toHaveLength(0);
    expect(snapshot.mpesaPayments).toHaveLength(0);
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
      visitorId: () => "market-visitor-2"
    });
    await expect(runtime.askShop(shops[0]!.id, "Are the wafers fresh?")).resolves.toBe(
      "Yes, they came in today."
    );
    await app.close();
  });
});
