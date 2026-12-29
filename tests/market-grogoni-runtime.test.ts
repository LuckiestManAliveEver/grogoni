// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createGrogoniMarketRuntime,
  loadMarketShops,
  type StorefrontListing
} from "../apps/web/src/market/grogoni-market";
import {
  deliveryNote,
  orderDelivery,
  readMarketOrders
} from "../apps/web/src/market/market-orders";
import { createBrowserMarketRuntime } from "../apps/web/src/market/market-runtime";
import { withoutShowcase } from "../apps/web/src/hooks/useBuyCartState";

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
    getAsGuest: (async () => ({ orders: [], messages: [] })) as never,
    visitorId: () => "visitor-1",
    ...overrides
  });
  return { created, post, sell, askDetails };
}

beforeEach(() => localStorage.clear());

describe("loadMarketShops", () => {
  it("leaves out Grogoni Shop, whose prices are made up", async () => {
    const showcase = {
      ...listing[0]!,
      agentId: "grogoni.grogoni",
      operatedBy: "marketplace_agent"
    };
    const shops = await loadMarketShops((async () => ({
      storefronts: [showcase, listing[0]]
    })) as never);
    expect(shops.map((shop) => shop.id)).toEqual(["agent-1"]);
  });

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

describe("a shopper's own orders", () => {
  const shops = [
    {
      id: "agent-1",
      name: "Wambui Greens",
      products: [
        { id: "p1", name: "Tomatoes", unit: "kg", price: 110, available: true, shelf: null }
      ],
      shelves: []
    }
  ];

  it("stay on this device after they are sent, without the buyer's phone", async () => {
    const { created } = runtime({ shops });
    await created.order({
      shopId: "agent-1",
      shopName: "Wambui Greens",
      items: [{ productId: "p1", quantity: 3 }],
      delivery: "boda"
    });
    expect(created.orders()).toEqual([
      expect.objectContaining({
        id: "abcdef123456",
        number: "#ABCDEF",
        items: [{ name: "Tomatoes", quantity: 3 }],
        total: 330,
        delivery: "boda",
        status: "requested",
        reply: null
      })
    ]);
    expect(JSON.stringify(localStorage)).not.toContain("+254700000001");
  });

  it("show the shop's answer and what a person there wrote, and keep them if a read fails", async () => {
    let online = true;
    const getAsGuest = vi.fn(async (path: string, token: string) => {
      expect(token).toBe("token-1");
      if (!online) throw new Error("offline");
      return path.endsWith("/orders")
        ? { orders: [{ id: "abcdef123456", status: "accepted", updatedAt: "2099-01-01" }] }
        : {
            messages: [
              { author: "shop", body: "Before the order", createdAt: "2000-01-01T00:00:00Z" },
              { author: "agent", body: "The helper", createdAt: "2099-01-01T00:00:01Z" },
              { author: "shop", body: "Come at four.", createdAt: "2099-01-01T00:00:02Z" }
            ]
          };
    });
    const { created } = runtime({ shops, getAsGuest: getAsGuest as never });
    await created.order({ shopId: "agent-1", shopName: "Wambui Greens", items: [] });
    await created.refreshOrders();
    expect(readMarketOrders()[0]).toMatchObject({ status: "accepted", reply: "Come at four." });
    online = false;
    await created.refreshOrders();
    expect(readMarketOrders()[0]).toMatchObject({ status: "accepted", reply: "Come at four." });
  });
});

describe("how the buyer wants the goods", () => {
  it("reaches the shop in words, and reads back for the shopkeeper's card", () => {
    expect(deliveryNote(undefined)).toBe("Ordered in the market. Pickup.");
    for (const [choice, read] of [
      ["pickup", "pickup"],
      ["boda", "boda"],
      ["lorry:thika", "Thika Road"]
    ] as const)
      expect(orderDelivery(deliveryNote(choice))).toBe(read);
    // Orders sent before the roads had names, and orders that did not come from the market.
    expect(
      orderDelivery("Ordered in the market. Delivery by the shared lorry (lorry:thika).")
    ).toBe("Thika Road");
    expect(orderDelivery("Pickup please")).toBeNull();
    expect(orderDelivery(null)).toBeNull();
  });
});

describe("a buyer's product search", () => {
  it("never puts Grogoni Shop's made-up prices beside real ones", () => {
    const feed = {
      query: "sugar",
      marketplaceConnectorAvailable: false,
      results: [{ sourceId: "grogoni.grogoni" }, { sourceId: "grogoni.wambui" }]
    };
    expect(withoutShowcase(feed as never).results).toEqual([{ sourceId: "grogoni.wambui" }]);
  });
});
