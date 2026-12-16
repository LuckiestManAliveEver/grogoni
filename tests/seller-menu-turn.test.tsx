// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationView } from "@grogoni/shared-types";

// The seller canvas's menu turns (docs/frontend/frontend.md, "Seller canvas", PR 4): asking for the
// shop or the settings answers with a card in the conversation instead of opening a page.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args),
  fetchFreshJson: vi.fn(),
  getJson: vi.fn(),
  putJson: vi.fn()
}));

const { sellerCanvasNavigation, sellerHomeConversation, SellerMenuTurn } =
  await import("../apps/web/src/seller-menu-turn");
const { shopHubQuickJobs } = await import("../apps/web/src/shop-hub-surfaces");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  postJson.mockReset();
  localStorage.clear();
});

function render(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(element));
  return host;
}

function view(conversation: Partial<ConversationView["conversation"]> = {}): ConversationView {
  return {
    conversation: {
      id: "home-1",
      kind: "personal",
      isPermanentDaemon: true,
      activeShopId: "shop-a",
      ...conversation
    } as ConversationView["conversation"],
    participants: [],
    messages: []
  };
}

describe("the shop's home conversation", () => {
  it("is My Assistant, for this shop or no shop, and never an agent session", () => {
    expect(sellerHomeConversation(view(), "shop-a")).toEqual({
      conversationId: "home-1",
      shopId: "shop-a"
    });
    expect(sellerHomeConversation(view({ activeShopId: null }), "shop-a")).not.toBeNull();
    expect(sellerHomeConversation(view({ activeShopId: "shop-b" }), "shop-a")).toBeNull();
    expect(sellerHomeConversation(view({ kind: "storefront" }), "shop-a")).toBeNull();
    expect(sellerHomeConversation(null, "shop-a")).toBeNull();
    expect(sellerHomeConversation(view({ isPermanentDaemon: false }), "shop-a")).toBeNull();
  });
});

describe("asking for the shop or the settings", () => {
  const home = { conversationId: "home-1", shopId: "shop-a" };

  it("posts a card for shop and settings and opens every other screen as before", async () => {
    postJson.mockResolvedValue({});
    const go = vi.fn();
    const onPosted = vi.fn();
    const navigation = sellerCanvasNavigation(
      { available: ["shop", "settings", "messages", "customers"], go },
      home,
      onPosted
    );
    expect(navigation.available).toEqual(["shop", "settings", "messages", "customers"]);
    navigation.go("settings");
    navigation.go("shop");
    navigation.go("messages");
    navigation.go("customers");
    await act(async () => {});
    expect(postJson.mock.calls.map(([, body]) => body.content)).toEqual([
      { type: "seller-menu", shopId: "shop-a", menu: "settings" },
      { type: "seller-menu", shopId: "shop-a", menu: "shop" },
      { type: "seller-menu", shopId: "shop-a", menu: "messages" }
    ]);
    expect(postJson.mock.calls[0]?.[1]).toMatchObject({
      conversationId: "home-1",
      author: "agent"
    });
    expect(postJson.mock.calls[0]?.[1].clientMessageId).not.toBe(
      postJson.mock.calls[1]?.[1].clientMessageId
    );
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith("customers");
    expect(onPosted).toHaveBeenCalledWith("home-1");
  });

  it("opens the page when the card cannot be posted", async () => {
    postJson.mockRejectedValue(new Error("offline"));
    const go = vi.fn();
    sellerCanvasNavigation({ available: ["shop"], go }, home, vi.fn()).go("shop");
    await act(async () => {});
    expect(go).toHaveBeenCalledWith("shop");
  });

  it("is the shell's navigation unchanged off the canvas", () => {
    const navigation = { available: ["shop" as const], go: vi.fn() };
    expect(sellerCanvasNavigation(navigation, null, vi.fn())).toBe(navigation);
  });
});

describe("the cards", () => {
  it("shows the shop's six quick jobs and opens their screens", () => {
    const onOpenSurface = vi.fn();
    const onOpenShopHub = vi.fn();
    const page = render(
      <SellerMenuTurn
        menu="shop"
        settings={null}
        messages={null}
        onOpenSurface={onOpenSurface}
        onOpenShopHub={onOpenShopHub}
        onOpenSettings={vi.fn()}
      />
    );
    const tiles = page.querySelectorAll<HTMLButtonElement>("[data-quick-job]");
    expect([...tiles].map((tile) => tile.dataset.quickJob)).toEqual(
      shopHubQuickJobs.map((job) => job.id)
    );
    act(() => tiles[0]!.click());
    expect(onOpenSurface).toHaveBeenCalledWith(shopHubQuickJobs[0]!.surface);
    act(() => page.querySelector<HTMLButtonElement>("button.merchant-wide")!.click());
    expect(onOpenShopHub).toHaveBeenCalled();
  });

  it("shows the quick settings, the canvas switch and a way to all settings", () => {
    const onOpenSettings = vi.fn();
    const page = render(
      <SellerMenuTurn
        menu="settings"
        settings={<p>helper switches</p>}
        messages={null}
        onOpenSurface={vi.fn()}
        onOpenShopHub={vi.fn()}
        onOpenSettings={onOpenSettings}
      />
    );
    expect(page.textContent).toContain("helper switches");
    expect(page.textContent).toContain("One-canvas home for my shop");
    act(() => page.querySelector<HTMLButtonElement>("button.merchant-wide")!.click());
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("shows the owner's chats and contacts for messages", () => {
    const page = render(
      <SellerMenuTurn
        menu="messages"
        settings={null}
        messages={<p>today inbox</p>}
        onOpenSurface={vi.fn()}
        onOpenShopHub={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );
    expect(page.querySelector("section.seller-menu-turn")?.textContent).toBe("today inbox");
  });

  it("is wired into the shell, its calls and typed phrases, and the thread", () => {
    const shell = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(shell).toMatch(/const canvasNavigation = sellerCanvasNavigation\(\s*voiceNavigation,/u);
    expect(shell).toContain("voiceNavigation={canvasNavigation}");
    expect(shell).toContain("openCanvasDestination(draft, canvasNavigation, [agentSettings.name])");
    // Declared after the navigation it wraps, or the shell would read it before it exists.
    expect(shell.indexOf("const canvasNavigation")).toBeGreaterThan(
      shell.indexOf("const voiceNavigation = shellVoiceNavigation(")
    );
    expect(thread).toMatch(/messages=\{\s*<TodayInbox \{\.\.\.todayInboxProps\} role="seller">/u);
    expect(shell).toContain("openMessages: openMessageHistory,");
    expect(thread).toMatch(
      /message\.content\?\.type === "seller-menu" &&\s*message\.content\.shopId === businessId \? \(\s*<SellerMenuTurn/u
    );
  });
});
