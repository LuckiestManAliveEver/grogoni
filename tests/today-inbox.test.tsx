// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationInboxItem } from "@grogoni/shared-types";

// Today as a contact book and messages in one (docs/frontend/frontend.md, "Today: contact book and
// messages"): people on top, the assistant's message first, the other chats after it, previews
// blurred until the owner shows them.

const { TodayInbox, todayConversations, todayPreviewsKey } =
  await import("../apps/web/src/TodayInbox");

function chat(id: string, overrides: Partial<ConversationInboxItem> = {}): ConversationInboxItem {
  return {
    id,
    accountId: "account-1",
    kind: "direct",
    activeShopId: null,
    runtimeBindingId: null,
    title: `Chat ${id}`,
    createdAt: "2026-12-12T08:00:00.000Z",
    updatedAt: "2026-12-12T11:30:00.000Z",
    lastMessage: {
      content: { type: "text", text: `Last words in ${id}` }
    },
    unreadCount: 0,
    participant: {},
    hasHumanRecipient: true,
    ...overrides
  } as unknown as ConversationInboxItem;
}

const home = chat("home", {
  isPermanentDaemon: true,
  hasHumanRecipient: false,
  title: "My Assistant"
});
const session = chat("agent-session", { hasHumanRecipient: false, kind: "personal" });
const help = chat("help", { helpTopic: "home" });
const mama = chat("mama", { title: "Mama Njeri", unreadCount: 2 });
const supplier = chat("supplier", { title: "Unga Suppliers" });

describe("Today inbox", () => {
  let host: HTMLDivElement;
  let root: Root;
  const handlers = {
    onSelectConversation: vi.fn(),
    onNewMessage: vi.fn(),
    onOpenContactBook: vi.fn(),
    onOpenAllMessages: vi.fn()
  };

  function render(conversations: ConversationInboxItem[], language: "en" | "sw" = "en") {
    act(() => {
      root.render(
        <TodayInbox
          role="seller"
          conversations={conversations}
          homeConversationId="home"
          language={language}
          {...handlers}
        >
          <p data-testid="leo">Leo</p>
        </TodayInbox>
      );
    });
  }

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    Object.values(handlers).forEach((handler) => handler.mockReset());
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("lists people and shops, never the home chat, agent sessions or help topics", () => {
    expect(
      todayConversations([home, session, help, mama, supplier], "home").map((c) => c.id)
    ).toEqual(["mama", "supplier"]);
    render([home, session, help, mama, supplier]);
    const people = [...host.querySelectorAll(".today-people .today-person")].map(
      (button) => button.textContent
    );
    expect(people).toEqual(["MMama Njeri", "UUnga Suppliers", "Contacts"]);
    const rows = [...host.querySelectorAll(".today-row")].map((row) =>
      row.getAttribute("data-conversation-id")
    );
    expect(rows).toEqual(["mama", "supplier"]);
    expect(host.querySelector('.today-row b[aria-label="2 unread messages"]')).not.toBeNull();
  });

  it("puts the assistant's message first, with Leo inside and a way to start a new message", () => {
    render([home, mama]);
    const inbox = host.querySelector('[data-testid="today-inbox"]')!;
    const message = inbox.querySelector(".today-assistant-message")!;
    expect(message.querySelector('[data-testid="leo"]')).not.toBeNull();
    expect(message.compareDocumentPosition(inbox.querySelector(".today-rows")!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    const start = [...message.querySelectorAll("button")].find(
      (button) => button.textContent === "Start a new message"
    )!;
    act(() => start.click());
    expect(handlers.onNewMessage).toHaveBeenCalledOnce();
  });

  it("opens a chat from its row or its face, and the contact book from the strip", () => {
    render([home, mama]);
    act(() =>
      host.querySelector<HTMLButtonElement>('.today-row[data-conversation-id="mama"]')!.click()
    );
    act(() => host.querySelector<HTMLButtonElement>(".today-people .today-person")!.click());
    expect(handlers.onSelectConversation.mock.calls).toEqual([["mama"], ["mama"]]);
    act(() => host.querySelector<HTMLButtonElement>(".today-contact-book")!.click());
    expect(handlers.onOpenContactBook).toHaveBeenCalledOnce();
  });

  it("hides previews until the eye shows them, and keeps the choice on the device", () => {
    render([home, mama]);
    const inbox = () => host.querySelector('[data-testid="today-inbox"]')!;
    const toggle = () => host.querySelector<HTMLButtonElement>(".today-previews-toggle")!;
    expect(inbox().getAttribute("data-previews")).toBe("hidden");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(toggle().getAttribute("aria-label")).toBe("Show message previews");
    act(() => toggle().click());
    expect(inbox().getAttribute("data-previews")).toBe("shown");
    expect(localStorage.getItem(todayPreviewsKey)).toBe("shown");

    act(() => root.unmount());
    root = createRoot(host);
    render([home, mama]);
    expect(inbox().getAttribute("data-previews")).toBe("shown");
  });

  it("caps the list and links to all messages", () => {
    const many = Array.from({ length: 15 }, (_, index) => chat(`c${index}`));
    render([home, ...many]);
    expect(host.querySelectorAll(".today-row")).toHaveLength(12);
    expect(host.querySelectorAll(".today-people .today-person")).toHaveLength(9);
    const all = host.querySelector<HTMLButtonElement>(".today-all-messages")!;
    expect(all.textContent).toBe("See all 15 messages");
    act(() => all.click());
    expect(handlers.onOpenAllMessages).toHaveBeenCalledOnce();
  });

  it("speaks Swahili when the device does", () => {
    render([home, mama], "sw");
    expect(host.querySelector(".today-messages-heading h2")?.textContent).toBe("Ujumbe");
    expect(host.querySelector(".today-new-message")?.textContent).toBe("Anza ujumbe mpya");
    expect(host.querySelector(".today-assistant-header small")?.textContent).toBe("Msaidizi wako");
  });
});
