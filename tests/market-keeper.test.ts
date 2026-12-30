// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import type { ProductFieldDefinition, ProductSummary } from "@grogoni/shared-types";
import {
  createKeeperRuntime,
  keeperShelves,
  keeperToday,
  shelfField
} from "../apps/web/src/market/market-keeper";
import { spokenReply } from "../apps/web/src/market/counter-assistant";
import { withoutSettledApprovals } from "../apps/web/src/messaging/settled-approvals";
import { createGrogoniMarketRuntime } from "../apps/web/src/market/grogoni-market";
import { marketSell, marketShop } from "../apps/web/src/market/MarketShell";

/*
 * The seller's side of the market (docs/frontend/market.md, "Selling"): what the shopkeeper sees
 * behind their counter comes from Grogoni's records, and every change is one of Grogoni's own
 * routes, made only when the market asks after the shopkeeper said yes.
 */
const now = new Date("2026-12-22T15:00:00+03:00");
const product = (id: string, name: string, quantity: number, more: Partial<ProductSummary> = {}) =>
  ({
    id,
    businessId: "b1",
    name,
    sku: null,
    unit: "each",
    quantity,
    buyingPrice: 300,
    sellingPrice: 340,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...more
  }) as ProductSummary;
const shelf: ProductFieldDefinition = {
  id: "rafu",
  label: "Rafu",
  inputType: "select",
  required: false,
  options: ["Breakfast", "Sukari na unga"]
};

describe("today behind the counter", () => {
  it("counts today's confirmed sales, answered orders, what is low and what shoppers asked", () => {
    const today = keeperToday({
      products: [
        product("p1", "Kabras Sugar", 4),
        product("p2", "Brookside Milk", 1, { sellingPrice: 70 }),
        product("p3", "Jembe", 40)
      ],
      invoices: [
        {
          status: "confirmed",
          confirmedAt: now.toISOString(),
          total: 1020,
          items: [{ productName: "Kabras Sugar", quantity: 3 }]
        },
        {
          status: "confirmed",
          confirmedAt: "2026-12-21T10:00:00+03:00",
          total: 999,
          items: [{ productName: "Jembe", quantity: 9 }]
        },
        { status: "draft", confirmedAt: null, total: 500, items: [] }
      ] as never,
      orders: [
        {
          id: "o1",
          conversationId: "c1",
          customerName: "Akinyi Otieno",
          phone: "+254700811811",
          note: "Ordered in the market. Pickup.",
          status: "requested",
          items: [
            { productId: "p1", productName: "Kabras Sugar", unit: "each", quantity: 2 },
            { productId: "p2", productName: "Brookside Milk", unit: "each", quantity: 2 }
          ],
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        },
        { id: "o2", status: "accepted", items: [], updatedAt: now.toISOString() },
        { id: "o3", status: "rejected", items: [], updatedAt: now.toISOString() }
      ] as never,
      shoppers: [
        {
          conversationId: "c9",
          visitorId: "v",
          lastMessageAt: now.toISOString(),
          takeover: { active: false },
          call: { active: false, startedAt: null },
          messages: [
            { author: "customer", body: "Unga wa ngano upo?" },
            { author: "agent", body: "Hatuna." }
          ]
        }
      ] as never,
      wants: [{ words: "unga wa ngano", shoppers: 3, lastAskedAt: now.toISOString() }],
      presence: { status: "online" },
      now
    });
    expect(today).toMatchObject({
      open: true,
      products: 3,
      takings: 1020,
      sales: 1,
      accepted: 1,
      declined: 1,
      best: [{ name: "Kabras Sugar", count: 3 }],
      low: [
        { name: "Brookside Milk", left: 1 },
        { name: "Kabras Sugar", left: 4 }
      ],
      wants: [{ words: "unga wa ngano", shoppers: 3 }]
    });
    // An order shows what is short, at today's prices; nothing about payment is assumed.
    expect(today.orders).toEqual([
      {
        id: "o1",
        conversationId: "c1",
        customer: "Akinyi Otieno",
        items: [
          { name: "Kabras Sugar", quantity: 2, price: 340, left: 4 },
          { name: "Brookside Milk", quantity: 2, price: 70, left: 1 }
        ],
        total: 820,
        phone: "+254700811811",
        delivery: "pickup",
        at: now.toISOString()
      }
    ]);
    expect(today.shoppers[0]?.messages).toEqual([
      { from: "shopper", text: "Unga wa ngano upo?" },
      { from: "helper", text: "Hatuna." }
    ]);
    expect(keeperToday({ ...emptyDay(), presence: { status: "offline" } }).open).toBe(false);
  });

  it("walks shelves in the shop's order, then shelves named only on goods", () => {
    expect(shelfField([{ ...shelf, label: "Colour" }])).toBeNull();
    expect(
      keeperShelves(
        [
          product("p1", "Kabras Sugar", 4, { fieldValues: { rafu: "sukari na unga" } }),
          product("p2", "Brookside Milk", 1, { fieldValues: { rafu: "Breakfast" } }),
          product("p3", "Jembe", 3, { fieldValues: { rafu: "Shamba tools" } }),
          product("p4", "Envelopes", 3)
        ],
        [shelf]
      )
    ).toEqual({
      shelves: [
        { name: "Breakfast", count: 1, examples: ["Brookside Milk"] },
        { name: "Sukari na unga", count: 1, examples: ["Kabras Sugar"] },
        { name: "Shamba tools", count: 1, examples: ["Jembe"] }
      ],
      unshelved: 1
    });
  });
});

describe("changes from behind the counter", () => {
  function api(fields: ProductFieldDefinition[], products: ProductSummary[] = []) {
    const calls: Array<[string, string, unknown?]> = [];
    return {
      calls,
      api: {
        get: vi.fn(async (path: string) => {
          calls.push(["GET", path]);
          if (path.endsWith("/products/fields")) return { businessId: "b1", fields, updatedAt: "" };
          if (path.endsWith("/products")) return products;
          return [];
        }),
        post: vi.fn(async (path: string, body: Record<string, unknown>) => {
          calls.push(["POST", path, body]);
          return {};
        }),
        patch: vi.fn(async (path: string, body: Record<string, unknown>) => {
          calls.push(["PATCH", path, body]);
          return {};
        }),
        put: vi.fn(async (path: string, body: Record<string, unknown>) => {
          calls.push(["PUT", path, body]);
          return {};
        }),
        del: vi.fn(async (path: string) => {
          calls.push(["DELETE", path]);
          return {};
        })
      } as never
    };
  }
  const keeper = (wired: ReturnType<typeof api>, language: "en" | "sw" = "sw") =>
    createKeeperRuntime({
      businessId: "b1",
      shopId: "kwa-mama",
      name: "Kwa Mama Wanjiru",
      language: () => language,
      api: wired.api
    });

  it("adds a good with the shopkeeper's own price, count and shelf, making the shelf field once", async () => {
    const wired = api([{ id: "colour", label: "Colour", inputType: "text", required: false }]);
    await keeper(wired).addGood({
      name: "Kabras Sugar 2 kg",
      price: 340,
      quantity: 12,
      unit: "each",
      shelf: "Sukari na unga"
    });
    expect(wired.calls.filter(([method]) => method !== "GET")).toEqual([
      [
        "POST",
        "/businesses/b1/products/fields",
        {
          fields: [
            { id: "colour", label: "Colour", inputType: "text", required: false },
            {
              id: "shelf",
              label: "Rafu",
              inputType: "select",
              required: false,
              options: ["Sukari na unga"]
            }
          ]
        }
      ],
      [
        "POST",
        "/businesses/b1/products",
        {
          name: "Kabras Sugar 2 kg",
          sku: null,
          unit: "each",
          quantity: 12,
          sellingPrice: 340,
          fieldValues: { shelf: "Sukari na unga" }
        }
      ]
    ]);
  });

  it("uses an existing shelf as it is spelled, and adds no field for a good without a shelf", async () => {
    const wired = api([shelf]);
    await keeper(wired).addGood({
      name: "Weetabix",
      price: 845,
      quantity: 6,
      unit: "each",
      shelf: "breakfast"
    });
    await keeper(wired).addGood({
      name: "Jembe",
      price: 650,
      quantity: 3,
      unit: "each",
      shelf: null
    });
    const writes = wired.calls.filter(([method]) => method !== "GET");
    expect(writes.map(([method, path]) => `${method} ${path}`)).toEqual([
      "POST /businesses/b1/products",
      "POST /businesses/b1/products"
    ]);
    expect(writes[0]?.[2]).toMatchObject({ fieldValues: { rafu: "Breakfast" } });
    expect(writes[1]?.[2]).not.toHaveProperty("fieldValues");
  });

  it("moves goods to a shelf, sending each product back whole so nothing else changes", async () => {
    const wired = api(
      [shelf],
      [
        product("p1", "Blueband 500g", 9, { sku: "BB", fieldValues: { colour: "yellow" } }),
        product("p2", "Kabras Sugar", 4)
      ]
    );
    const runtime = keeper(wired);
    expect(await runtime.findGoods("blueband")).toEqual([{ id: "p1", name: "Blueband 500g" }]);
    expect(await runtime.findGoods("")).toEqual([]);
    await runtime.moveGoods(["p1"], "Breakfast");
    expect(wired.calls.filter(([method]) => method === "PATCH")).toEqual([
      [
        "PATCH",
        "/businesses/b1/products/p1",
        {
          name: "Blueband 500g",
          sku: "BB",
          unit: "each",
          quantity: 9,
          buyingPrice: 300,
          sellingPrice: 340,
          fieldValues: { colour: "yellow", rafu: "Breakfast" }
        }
      ]
    ]);
  });

  it("orders shelves, answers orders, writes to a shopper, takes over and opens or closes", async () => {
    const wired = api([shelf]);
    const runtime = keeper(wired);
    await runtime.orderShelves(["Sukari na unga", "Breakfast"]);
    await runtime.decide("o1", "accepted");
    await runtime.tell("c1", "  Asante kwa oda!  ");
    await runtime.takeOver("c9", true);
    await runtime.takeOver("c9", false);
    await runtime.setOpen(false);
    const writes = wired.calls.filter(([method]) => method !== "GET");
    expect(writes[0]).toEqual([
      "POST",
      "/businesses/b1/products/fields",
      { fields: [{ ...shelf, options: ["Sukari na unga", "Breakfast"] }] }
    ]);
    expect(writes[1]).toEqual([
      "PATCH",
      "/businesses/b1/storefront/orders/o1",
      { status: "accepted" }
    ]);
    expect(writes[2]).toEqual([
      "POST",
      "/v1/messages",
      expect.objectContaining({
        conversationId: "c1",
        content: { type: "text", text: "Asante kwa oda!" }
      })
    ]);
    expect(writes.slice(3).map(([method, path]) => `${method} ${path}`)).toEqual([
      "PUT /businesses/b1/storefront/conversations/c9/takeover",
      "DELETE /businesses/b1/storefront/conversations/c9/takeover",
      "PATCH /businesses/b1/presence"
    ]);
    expect(writes[5]?.[2]).toEqual({ status: "offline" });
  });

  it("still opens the day when the shop's asks or live shoppers cannot be read", async () => {
    const wired = api([shelf], [product("p1", "Kabras Sugar", 4)]);
    wired.api.get = vi.fn(async (path: string) => {
      if (path.endsWith("/products")) return [product("p1", "Kabras Sugar", 4)];
      throw new Error("not found");
    }) as never;
    const day = await keeper(wired).today();
    expect(day).toMatchObject({ products: 1, wants: [], shoppers: [], orders: [], open: true });
  });
});

describe("the market's side of selling", () => {
  it("records a shopper's ask with their storefront session", async () => {
    const post = vi.fn(async (path: string) =>
      path.endsWith("/sessions") ? { capabilityToken: "token-1" } : { recorded: true }
    );
    const created = createGrogoniMarketRuntime({
      base: { use: async () => null },
      shops: [],
      me: null,
      askDetails: async () => null,
      sell: vi.fn(),
      post: post as never,
      getAsGuest: (async () => ({ orders: [], messages: [] })) as never,
      visitorId: () => "visitor-1"
    });
    await created.want("agent-1", "unga wa ngano");
    expect(post).toHaveBeenLastCalledWith("/public/storefronts/agent-1/wants", {
      capabilityToken: "token-1",
      words: "unga wa ngano"
    });
    expect(created.keeper).toBeUndefined();
  });

  it("opens setup for a newcomer and reloads the home for a shopkeeper whose shop is new", () => {
    const setup = vi.fn();
    const reload = vi.fn();
    marketSell(false, setup, reload);
    expect(setup).toHaveBeenCalledTimes(1);
    marketSell(true, setup, reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(marketShop(null)).toBeNull();
    expect(marketShop({ id: "b1", grogoniId: "kwa-mama", name: "Kwa Mama" })).toEqual({
      businessId: "b1",
      shopId: "kwa-mama",
      name: "Kwa Mama"
    });
  });
});

function emptyDay() {
  return {
    products: [],
    invoices: [],
    orders: [],
    shoppers: [],
    wants: [],
    presence: null,
    now
  };
}

describe("the shop's assistant at the counter", () => {
  const reply = (id: string, response: string, token?: string) => ({
    id: `m-${id}`,
    conversationId: "chat-1",
    agentMessage: {
      id,
      conversationId: "chat-1",
      content: token
        ? {
            type: "confirmation",
            confirmationToken: token,
            prompt: response,
            approvalScope: {
              businessId: "b1",
              runtimeSessionId: "s1",
              conversationId: "chat-1"
            }
          }
        : { type: "text", text: response }
    },
    runtime: { session: { id: "s1", turnCount: 1 } },
    processing: { status: "completed" }
  });
  const keeper = (answers: unknown[], polled: unknown[] = []) => {
    const post = vi.fn(async (path: string, body: Record<string, unknown>) => {
      if (path === "/v1/messages" && body.agent === undefined) return { id: "saved" };
      if (path.endsWith("/reject")) return { status: "REJECTED" };
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    });
    const get = vi.fn(async () => polled.shift());
    const none = vi.fn();
    const runtime = createKeeperRuntime({
      businessId: "b1",
      shopId: "s",
      name: "Kwa Mama",
      language: () => "en",
      api: { get: get as never, post: post as never, patch: none, put: none, del: none }
    });
    return { runtime, post, get };
  };

  it("talks in the permanent chat, and saves a tap and its outcome there once", async () => {
    const { runtime, post } = keeper([
      reply("a1", "Copy 1 product.", "t1"),
      { session: { id: "s1", turnCount: 2 }, turn: { response: "Done." } },
      reply("a2", "Anything else?")
    ]);
    expect(await runtime.ask("  copy   rice ")).toEqual({ text: "Copy 1 product.", asks: true });
    expect(await runtime.settle(true)).toEqual({ text: "Done.", asks: false });
    expect(await runtime.settle(true)).toEqual({ text: "", asks: false });
    expect(await runtime.ask("thanks")).toEqual({ text: "Anything else?", asks: false });
    const calls = post.mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls[0]!.slice(0, 2)).toMatchObject([
      "/v1/messages",
      { content: { type: "text", text: "copy rice" }, agent: { businessId: "b1" } }
    ]);
    // The server picks the account's own chat the first time.
    expect(calls[0]![1]).not.toHaveProperty("conversationId");
    expect(calls[1]!.slice(0, 2)).toEqual([
      "/businesses/b1/runtime/turns",
      {
        runtimeSessionId: "s1",
        conversationId: "chat-1",
        message: "confirm",
        confirmationToken: "t1"
      }
    ]);
    expect(calls[2]![1]).toMatchObject({
      conversationId: "chat-1",
      clientMessageId: "settled-a1",
      content: { text: "Confirm" }
    });
    expect(calls[3]![1]).toMatchObject({
      clientMessageId: "agent-reply-settled-a1",
      author: "agent",
      content: { text: "Done." }
    });
    expect(calls[4]![1]).toMatchObject({
      conversationId: "chat-1",
      agent: { runtimeSessionId: "s1" }
    });
  });

  it("a no withdraws the prepared change on the server and is saved in the chat", async () => {
    const { runtime, post } = keeper([reply("a1", "Copy 1 product.", "t1")]);
    await runtime.ask("copy rice");
    await runtime.settle(false);
    expect(post.mock.calls[1]).toEqual([
      "/businesses/b1/runtime/approvals/reject",
      { runtimeSessionId: "s1", conversationId: "chat-1", confirmationToken: "t1" }
    ]);
    expect(post.mock.calls[2]![1]).toMatchObject({
      clientMessageId: "settled-a1",
      content: { text: "Reject" }
    });
  });

  it("a change that was made is told as made even when the chat cannot save it", async () => {
    const { runtime, post } = keeper([
      reply("a1", "Copy 1 product.", "t1"),
      { session: { id: "s1" }, turn: { response: "Done." } },
      reply("a2", "Yes?")
    ]);
    await runtime.ask("copy rice");
    const answer = post.getMockImplementation()!;
    post.mockImplementation(async (path, body) => {
      if (body.clientMessageId === "settled-a1") throw new Error("offline");
      return answer(path, body);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await runtime.settle(true)).toEqual({ text: "Done.", asks: false });
    expect(await runtime.ask("hello")).toEqual({ text: "Yes?", asks: false });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("waits for a reply that runs after its message was accepted", async () => {
    const accepted = { ...reply("a1", ""), agentMessage: undefined };
    const { runtime, get } = keeper(
      [{ ...accepted, runtime: null, processing: { status: "pending", turnId: "turn-1" } }],
      [reply("a1", "You have 4 left.")]
    );
    expect(await runtime.ask("how much sugar")).toEqual({ text: "You have 4 left.", asks: false });
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining("/v1/agent-turns/turn-1"),
      expect.anything()
    );
  });

  it("a turn that failed is a failure, not an empty answer", async () => {
    const failed = { ...reply("a1", ""), agentMessage: undefined };
    const { runtime } = keeper([
      { ...failed, runtime: null, processing: { status: "failed", errorCode: "AGENT_TURN_FAILED" } }
    ]);
    await expect(runtime.ask("hello")).rejects.toThrow();
  });

  it("an approval settled at the counter offers no buttons in the chat", () => {
    const asked = {
      id: "a1",
      author: "grogoniclaw",
      body: "Copy?",
      confirmationToken: "t1"
    } as const;
    const other = { ...asked, id: "a2", confirmationToken: "t2" };
    const tap = { id: "m2", author: "merchant", body: "Confirm", clientMessageId: "settled-a1" };
    const shown = withoutSettledApprovals([asked, other, tap] as never);
    expect(shown.map((message) => message.confirmationToken)).toEqual([undefined, "t2", undefined]);
  });

  it("says a list as sentences", () => {
    expect(spokenReply("2 shops:\n• Kwa Mama: 3 products\n• Baraka\n\nAsk again?")).toBe(
      "2 shops: Kwa Mama: 3 products. Baraka. Ask again?"
    );
  });
});
