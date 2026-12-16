// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessageSummary, ConversationView } from "@grogoni/shared-types";

// The seller canvas's opening turn (docs/frontend/frontend.md, "Seller canvas", PR 2): today's
// summary is a real message in the home conversation, posted once per local day.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args)
}));

const {
  needsSellerTodayTurn,
  sellerTodayClientMessageId,
  sellerTodayDay,
  SellerTodayTurn,
  useSellerTodayTurn
} = await import("../apps/web/src/seller-today-turn");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  postJson.mockReset();
});

function render(element: React.ReactElement) {
  if (root === null) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(element));
  return host!;
}

function view(
  messages: Partial<ConversationMessageSummary>[] = [],
  conversation: Partial<ConversationView["conversation"]> = {}
): ConversationView {
  return {
    conversation: {
      id: "home-1",
      kind: "personal",
      isPermanentDaemon: true,
      activeShopId: "shop-a",
      ...conversation
    } as ConversationView["conversation"],
    participants: [],
    messages: messages as ConversationMessageSummary[]
  };
}

const today = sellerTodayDay();

describe("which day and which conversation", () => {
  it("writes the owner's local day as YYYY-MM-DD", () => {
    expect(sellerTodayDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(sellerTodayClientMessageId("shop-a", "2026-01-05")).toBe(
      "seller-today-shop-a-2026-01-05"
    );
  });

  it("needs a turn only in My Assistant, for this shop or none, without one for today", () => {
    expect(needsSellerTodayTurn(view(), "shop-a", today)).toBe(true);
    expect(needsSellerTodayTurn(view([], { activeShopId: null }), "shop-a", today)).toBe(true);
    expect(needsSellerTodayTurn(view([], { activeShopId: "shop-b" }), "shop-a", today)).toBe(false);
    expect(needsSellerTodayTurn(view([], { kind: "storefront" }), "shop-a", today)).toBe(false);
    // Only My Assistant: never an agent session, a help topic or a task under it.
    expect(needsSellerTodayTurn(view([], { isPermanentDaemon: false }), "shop-a", today)).toBe(
      false
    );
    expect(needsSellerTodayTurn(view([], { helpTopic: "pricing" } as never), "shop-a", today)).toBe(
      false
    );
    expect(
      needsSellerTodayTurn(view([], { taskParentConversationId: "home-0" }), "shop-a", today)
    ).toBe(false);
    expect(needsSellerTodayTurn(null, "shop-a", today)).toBe(false);
    expect(needsSellerTodayTurn(view(), null, today)).toBe(false);
    const posted = { content: { type: "seller-today" as const, shopId: "shop-a", day: today } };
    expect(needsSellerTodayTurn(view([posted]), "shop-a", today)).toBe(false);
    const yesterday = {
      content: { type: "seller-today" as const, shopId: "shop-a", day: "2000-01-01" }
    };
    expect(needsSellerTodayTurn(view([yesterday]), "shop-a", today)).toBe(true);
  });
});

function Poster(props: {
  enabled: boolean;
  view: ConversationView;
  onPosted: (id: string) => void;
}) {
  useSellerTodayTurn({ shopId: "shop-a", ...props });
  return null;
}

describe("posting today's summary", () => {
  it("posts once, as the agent, with an idempotent id, then reloads the thread", async () => {
    postJson.mockResolvedValue({});
    const onPosted = vi.fn();
    render(<Poster enabled view={view()} onPosted={onPosted} />);
    render(<Poster enabled view={view()} onPosted={onPosted} />);
    await act(async () => {});
    expect(postJson).toHaveBeenCalledTimes(1);
    expect(postJson).toHaveBeenCalledWith(
      "/v1/messages",
      expect.objectContaining({
        conversationId: "home-1",
        clientMessageId: `seller-today-shop-a-${today}`,
        author: "agent",
        content: { type: "seller-today", shopId: "shop-a", day: today }
      })
    );
    expect(onPosted).toHaveBeenCalledWith("home-1");
  });

  it("does nothing off the canvas, or when today's is already there", async () => {
    render(<Poster enabled={false} view={view()} onPosted={vi.fn()} />);
    const posted = { content: { type: "seller-today" as const, shopId: "shop-a", day: today } };
    render(<Poster enabled view={view([posted])} onPosted={vi.fn()} />);
    await act(async () => {});
    expect(postJson).not.toHaveBeenCalled();
  });

  it("keeps the canvas usable when posting fails", async () => {
    postJson.mockRejectedValue(new Error("offline"));
    const onPosted = vi.fn();
    render(<Poster enabled view={view()} onPosted={onPosted} />);
    await act(async () => {});
    expect(onPosted).not.toHaveBeenCalled();
  });
});

describe("drawing the turn", () => {
  it("draws today's card in full and refreshes its numbers once", () => {
    const onShown = vi.fn();
    const page = render(
      <SellerTodayTurn day={today} onShown={onShown}>
        <p>numbers</p>
      </SellerTodayTurn>
    );
    render(
      <SellerTodayTurn day={today} onShown={onShown}>
        <p>numbers</p>
      </SellerTodayTurn>
    );
    expect(page.querySelector("section.seller-canvas-opening")?.textContent).toBe("numbers");
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it("turns an older day's card into a one-line record", () => {
    const onShown = vi.fn();
    const page = render(
      <SellerTodayTurn day="2026-12-14" today="2026-12-15" onShown={onShown}>
        <p>numbers</p>
      </SellerTodayTurn>
    );
    expect(page.textContent).toBe("Summary for 2026-12-14");
    expect(onShown).not.toHaveBeenCalled();
  });

  it("is wired into the shell and the thread", () => {
    const shell = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(shell).toMatch(/const canvasTurns = \{\s*enabled: sellerCanvas,/u);
    expect(shell).toContain("useSellerTodayTurn(canvasTurns);");
    expect(thread).toMatch(
      /message\.content\?\.type === "seller-today" &&\s*message\.content\.shopId === businessId \? \(\s*<SellerTodayTurn day=\{message\.content\.day\} onShown=\{onRefreshInvoices\}>/u
    );
    expect(readFileSync("apps/web/src/chat-message-plumbing.ts", "utf8")).toContain(
      'if (message.content.type === "seller-today") return "Today\'s summary";'
    );
  });
});
