// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationInboxItem } from "@grogoni/shared-types";

// History on request (docs/frontend/frontend.md, "Seller canvas", PR 8).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postJson = vi.fn();
const getJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args),
  getJson: (...args: unknown[]) => getJson(...args),
  fetchFreshJson: vi.fn(),
  putJson: vi.fn()
}));

const { historySince, parseHistoryAsk, SellerHistoryTurn } =
  await import("../apps/web/src/seller-history");
const { openCanvasDestination } = await import("../apps/web/src/seller-canvas-navigation");
const { sellerCanvasNavigation } = await import("../apps/web/src/seller-menu-turn");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  postJson.mockReset();
  getJson.mockReset();
});

describe("asking for someone's history", () => {
  it.each([
    ["nionyeshe kila kitu na Kamau mwezi huu", "Kamau", "month"],
    ["Nionyeshe historia ya Mama Njeri wiki hii.", "Mama Njeri", "week"],
    ["nipe yote ya Duka la Kamau", "Duka la Kamau", "month"],
    ["show me everything with Kamau this month", "Kamau", "month"],
    ["Show me the history of Otieno today", "Otieno", "today"],
    ["give me everything for Akinyi this year", "Akinyi", "year"]
  ] as const)("%s → %s, %s", (text, name, period) => {
    expect(parseHistoryAsk(text)).toEqual({ name, period });
  });

  it.each([
    "una sukari 1kg?",
    "show me customers who owe me",
    'he said "show me everything with Kamau"',
    "nionyeshe kila kitu na",
    "show me everything with a b c d e f g"
  ])("%s → the agent", (text) => {
    expect(parseHistoryAsk(text)).toBeNull();
  });

  it("starts the period on the owner's own calendar", () => {
    const wednesday = new Date(2026, 11, 16, 9, 30);
    expect(historySince("today", wednesday)).toEqual(new Date(2026, 11, 16));
    expect(historySince("week", wednesday)).toEqual(new Date(2026, 11, 14));
    expect(historySince("month", wednesday)).toEqual(new Date(2026, 11, 1));
    expect(historySince("year", wednesday)).toEqual(new Date(2026, 0, 1));
  });
});

describe("on the canvas", () => {
  const home = { conversationId: "home-1", shopId: "shop-a" };

  it("posts a history card in My Assistant and sends nothing", async () => {
    postJson.mockResolvedValue({});
    const onPosted = vi.fn();
    const unhandled = vi.fn();
    const navigation = sellerCanvasNavigation({ available: [], go: vi.fn() }, home, onPosted);
    expect(
      openCanvasDestination("nionyeshe kila kitu na Kamau mwezi huu", navigation, [], unhandled)
    ).toBe(true);
    await act(async () => {});
    expect(postJson).toHaveBeenCalledWith(
      "/v1/messages",
      expect.objectContaining({
        conversationId: "home-1",
        author: "agent",
        content: expect.objectContaining({
          type: "seller-history",
          shopId: "shop-a",
          name: "Kamau"
        })
      })
    );
    expect(onPosted).toHaveBeenCalledWith("home-1");
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("sends the words to the agent when the card cannot be posted, or outside My Assistant", async () => {
    postJson.mockRejectedValue(new Error("offline"));
    const unhandled = vi.fn();
    const navigation = sellerCanvasNavigation({ available: [], go: vi.fn() }, home, vi.fn());
    openCanvasDestination("show me everything with Kamau", navigation, [], unhandled);
    await act(async () => {});
    expect(unhandled).toHaveBeenCalledTimes(1);
    const elsewhere = sellerCanvasNavigation({ available: [], go: vi.fn() }, null, vi.fn());
    expect(openCanvasDestination("show me everything with Kamau", elsewhere)).toBe(false);
  });

  it("draws the numbers, the matching chats and the orders", async () => {
    getJson.mockResolvedValue({
      orderCount: 2,
      orderTotal: 2000,
      paidAmount: 1000,
      orders: [
        { invoiceId: "i-2", invoiceNumber: "INV-2", status: "confirmed", total: 800 },
        { invoiceId: "i-1", invoiceNumber: "INV-1", status: "confirmed", total: 1200 }
      ]
    });
    const onSelectConversation = vi.fn();
    const chat = (id: string, title: string) =>
      ({
        id,
        title,
        kind: "personal",
        updatedAt: "2026-12-15T10:00:00.000Z",
        isPermanentDaemon: false
      }) as unknown as ConversationInboxItem;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <SellerHistoryTurn
          businessId="shop-a"
          name="Kamau"
          since="2026-12-01T00:00:00.000Z"
          conversations={[chat("c-1", "Duka la Kamau"), chat("c-2", "Otieno")]}
          devicePhonebook={[]}
          onSelectConversation={onSelectConversation}
        />
      )
    );
    await act(async () => {});
    expect(getJson).toHaveBeenCalledWith(
      "/businesses/shop-a/history?name=Kamau&since=2026-12-01T00%3A00%3A00.000Z"
    );
    expect(host.querySelector(".seller-history-numbers")?.textContent).toContain("2");
    const chats = [...host.querySelectorAll(".seller-history-chats button")];
    expect(chats.map((button) => button.querySelector("strong")?.textContent)).toEqual([
      "Duka la Kamau"
    ]);
    act(() => (chats[0] as HTMLButtonElement).click());
    expect(onSelectConversation).toHaveBeenCalledWith("c-1");
    expect(host.querySelectorAll(".seller-history-orders li")).toHaveLength(2);
  });

  it("is wired into the shell's send and the thread", () => {
    const shell = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(shell).toContain(
      "if (!openCanvasDestination(draft, canvasNavigation, names, send)) send();"
    );
    expect(thread).toMatch(
      /message\.content\?\.type === "seller-history" &&\s*message\.content\.shopId === businessId \? \(\s*<SellerHistoryTurn/u
    );
  });
});
