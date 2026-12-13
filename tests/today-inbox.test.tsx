// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationInboxItem } from "@grogoni/shared-types";

// Today as a contact book and messages in one (docs/frontend/frontend.md, "Today: contact book and
// messages"): saved phone contacts on top, the assistant's message first, the other chats after
// it, and nobody shown twice.

const { TodayInbox, todayConversations } = await import("../apps/web/src/TodayInbox");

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
    onCreateConversation: vi.fn(),
    onNewMessage: vi.fn(),
    onOpenContactBook: vi.fn(),
    onOpenAllMessages: vi.fn()
  };

  const phonebook = [
    { name: "Mama Njeri", phone: "+254700000001" },
    { name: "Baba Otieno", phone: "+254700000002" }
  ];

  function render(conversations: ConversationInboxItem[], language: "en" | "sw" = "en") {
    act(() => {
      root.render(
        <TodayInbox
          role="seller"
          conversations={conversations}
          homeConversationId="home"
          devicePhonebook={phonebook as never}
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
    // Mama Njeri has a chat, so she is only in the list; the strip has the saved contact without one.
    const people = [...host.querySelectorAll(".today-people .today-person")].map(
      (button) => button.textContent
    );
    expect(people).toEqual(["BBaba Otieno"]);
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

  it("opens a chat from its row, starts one with a saved contact, and opens the contact book", () => {
    render([home, mama]);
    act(() =>
      host.querySelector<HTMLButtonElement>('.today-row[data-conversation-id="mama"]')!.click()
    );
    expect(handlers.onSelectConversation.mock.calls).toEqual([["mama"]]);
    act(() => host.querySelector<HTMLButtonElement>(".today-people .today-person")!.click());
    expect(handlers.onCreateConversation.mock.calls).toEqual([["+254700000002", "Baba Otieno"]]);
    act(() => host.querySelector<HTMLButtonElement>(".today-contact-book")!.click());
    expect(handlers.onOpenContactBook).toHaveBeenCalledOnce();
  });

  it("blurs nothing and has no previews switch", () => {
    render([home, mama]);
    expect(host.querySelector("[data-previews]")).toBeNull();
    expect(host.querySelector(".today-previews-toggle")).toBeNull();
    expect(host.querySelector(".today-preview")?.textContent).toBe("Last words in mama");
  });

  it("lists a shop-link customer's chat, which has no account behind it", () => {
    const shopLink = chat("shop-link", {
      kind: "storefront",
      hasHumanRecipient: false,
      title: "Customer from your shop link",
      unreadCount: 1
    });
    expect(todayConversations([home, session, shopLink], "home").map((c) => c.id)).toEqual([
      "shop-link"
    ]);
    render([home, session, shopLink]);
    expect(
      [...host.querySelectorAll(".today-row")].map((row) =>
        row.getAttribute("data-conversation-id")
      )
    ).toEqual(["shop-link"]);
  });

  it("always offers the full message list, even with no chats yet", () => {
    render([home]);
    const all = host.querySelector<HTMLButtonElement>(".today-all-messages")!;
    expect(all.textContent).toBe("All messages");
    act(() => all.click());
    expect(handlers.onOpenAllMessages).toHaveBeenCalledOnce();
    render([home, mama], "sw");
    expect(host.querySelector(".today-all-messages")!.textContent).toBe("Ujumbe wote");
  });

  it("caps the list and links to all messages", () => {
    const many = Array.from({ length: 15 }, (_, index) => chat(`c${index}`));
    render([home, ...many]);
    expect(host.querySelectorAll(".today-row")).toHaveLength(12);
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
