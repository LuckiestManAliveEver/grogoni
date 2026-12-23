import { describe, expect, it, vi } from "vitest";

import {
  createGrogoniMarketRuntime,
  deliveryNote,
  loadMarketShops,
  type StorefrontListing
} from "../apps/web/src/market/grogoni-market";
import { createBrowserMarketRuntime } from "../apps/web/src/market/market-runtime";

const listing: StorefrontListing[] = [
  {
    agentId: "agent-1",
    businessName: "Wambui Greens",
    shelves: ["Greens", 7 as unknown as string, "Roots"],
    products: [
      { id: "p1", name: "Tomatoes", unit: "kg", available: true, sellingPrice: 110 },
      { id: "p2", name: "Mystery", unit: "each", available: true, sellingPrice: null },
      {
        id: "p3",
        name: "Spinach",
        unit: "bunch",
        available: false,
        sellingPrice: 40,
        shelf: " Greens "
      }
    ]
  }
];

function runtime(overrides: Partial<Parameters<typeof createGrogoniMarketRuntime>[0]> = {}) {
  const post = vi.fn(async (path: string) =>
    path.endsWith("/sessions") ? { capabilityToken: "token-1" } : { id: "abcdef123456" }
  );
  const sell = vi.fn();
  const askDetails = vi.fn(async () => ({ name: "Asha", phone: "+254700000001" }));
  const created = createGrogoniMarketRuntime({
    base: createBrowserMarketRuntime({ dictation: null, speech: null }),
    shops: [],
    me: null,
    askDetails,
    sell,
    post: post as never,
    visitorId: () => "visitor-1",
    ...overrides
  });
  return { created, post, sell, askDetails };
}

describe("loadMarketShops", () => {
  it("lists every public storefront with only the goods that have a price", async () => {
    const get = vi.fn(async () => ({ storefronts: listing }));
    const shops = await loadMarketShops(get as never);
    expect(get).toHaveBeenCalledWith("/public/storefronts?limit=50");
    expect(shops).toEqual([
      {
        id: "agent-1",
        name: "Wambui Greens",
        products: [
          { id: "p1", name: "Tomatoes", unit: "kg", price: 110, available: true, shelf: null },
          {
            id: "p3",
            name: "Spinach",
            unit: "bunch",
            price: 40,
            available: false,
            shelf: "Greens"
          }
        ],
        // The shop's own shelf order; anything but a name is dropped.
        shelves: ["Greens", "Roots"]
      }
    ]);
  });
});

describe("market orders", () => {
  it("opens a storefront session and places the shop's order under the buyer's name", async () => {
    const { created, post, askDetails } = runtime();
    const result = await created.order({
      shopId: "agent-1",
      shopName: "Wambui Greens",
      items: [{ productId: "p1", quantity: 3 }],
      delivery: "boda"
    });
    expect(askDetails).toHaveBeenCalledWith("Wambui Greens");
    expect(post).toHaveBeenNthCalledWith(1, "/public/storefronts/agent-1/sessions", {
      visitorId: "visitor-1",
      displayName: "Asha"
    });
    expect(post).toHaveBeenNthCalledWith(2, "/public/storefronts/agent-1/orders", {
      capabilityToken: "token-1",
      customerName: "Asha",
      phone: "+254700000001",
      note: "Ordered in the market. Boda delivery.",
      items: [{ productId: "p1", quantity: 3 }]
    });
    expect(result).toEqual({ number: "#ABCDEF" });
  });

  it("asks for name and phone once per visit, and not at all for a known buyer", async () => {
    const asked = runtime();
    await asked.created.order({ shopId: "a", shopName: "A", items: [] });
    await asked.created.order({ shopId: "b", shopName: "B", items: [] });
    expect(asked.askDetails).toHaveBeenCalledTimes(1);

    const known = runtime({ me: { name: "Baraka", phone: "+254700000002" } });
    await known.created.order({ shopId: "a", shopName: "A", items: [] });
    expect(known.askDetails).not.toHaveBeenCalled();
  });

  it("sends nothing when the buyer declines to give details", async () => {
    const { created, post } = runtime({ askDetails: async () => null });
    await expect(created.order({ shopId: "a", shopName: "A", items: [] })).rejects.toMatchObject({
      code: "details_needed"
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("hands selling to the seller side", () => {
    const { created, sell } = runtime();
    created.sell();
    expect(sell).toHaveBeenCalled();
  });

  it("opens Grogoni's panel only where the host has one", () => {
    expect(runtime().created.panel).toBeUndefined();
    const panel = vi.fn();
    runtime({ panel }).created.panel?.();
    expect(panel).toHaveBeenCalled();
  });
});

describe("deliveryNote", () => {
  it("tells the shop how the buyer wants the goods", () => {
    expect(deliveryNote(undefined)).toBe("Ordered in the market. Pickup.");
    expect(deliveryNote("pickup")).toBe("Ordered in the market. Pickup.");
    expect(deliveryNote("thika")).toBe(
      "Ordered in the market. Delivery by the shared lorry (thika)."
    );
  });
});
