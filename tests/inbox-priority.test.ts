// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { ConversationInboxItem } from "@grogoni/shared-types";

import { conversationIntent, inboxIntent, sortInboxByValue } from "../apps/web/src/inbox-priority";

// Wateja, sorted by money (docs/frontend/merchant-shell.md).

function chat(
  id: string,
  text: string,
  overrides: { at?: string; unread?: number; mine?: boolean; pinned?: boolean } = {}
): ConversationInboxItem {
  return {
    id,
    accountId: "acct-owner",
    kind: "direct",
    activeShopId: null,
    runtimeBindingId: null,
    createdAt: "2026-12-06T06:00:00.000Z",
    updatedAt: overrides.at ?? "2026-12-06T07:00:00.000Z",
    unreadCount: overrides.unread ?? 0,
    hasHumanRecipient: true,
    participant: {
      id: `p-${id}`,
      conversationId: id,
      role: "member",
      accountId: "acct-owner",
      businessId: null,
      agentId: null,
      pinnedAt: overrides.pinned ? "2026-12-06T00:00:00.000Z" : null
    },
    lastMessage: {
      id: `m-${id}`,
      conversationId: id,
      clientMessageId: `c-${id}`,
      idempotencyKey: `k-${id}`,
      author: "user",
      authorId: overrides.mine ? "acct-owner" : "acct-customer",
      content: { type: "text", text },
      clientTimestamp: null,
      createdAt: overrides.at ?? "2026-12-06T07:00:00.000Z"
    }
  } as unknown as ConversationInboxItem;
}

describe("inbox priority", () => {
  it("reads what the customer wants in Swahili, Sheng and English", () => {
    expect(inboxIntent("Nipe unga 2 na sukari kilo 5")).toBe("order");
    expect(inboxIntent("I need 3 crates of soda")).toBe("order");
    expect(inboxIntent("Nimetuma pesa kwa M-Pesa")).toBe("payment");
    expect(inboxIntent("Bei ya mafuta ni ngapi?")).toBe("question");
    expect(inboxIntent("Asante sana!")).toBe("chat");
    expect(inboxIntent("")).toBe("chat");
  });

  it("puts orders, then payments, then questions first; unread and newest break ties", () => {
    const sorted = sortInboxByValue([
      chat("thanks", "Asante", { at: "2026-12-06T09:00:00.000Z", unread: 1 }),
      chat("question", "Mnayo pishori?", { at: "2026-12-06T08:00:00.000Z" }),
      chat("paid", "Nimelipa", { at: "2026-12-06T07:30:00.000Z" }),
      chat("order-old", "Niletee mafuta 1L", { at: "2026-12-06T05:00:00.000Z" }),
      chat("order-unread", "Nataka sukari", { at: "2026-12-06T04:00:00.000Z", unread: 2 })
    ]);
    expect(sorted.map((item) => item.id)).toEqual([
      "order-unread",
      "order-old",
      "paid",
      "question",
      "thanks"
    ]);
  });

  it("ranks a chat the shop answered last like any other, and keeps pinned chats on top", () => {
    expect(conversationIntent(chat("answered", "Nipe unga 2", { mine: true }))).toBe("chat");
    const sorted = sortInboxByValue([
      chat("order", "Nataka unga"),
      chat("pinned", "Habari", { pinned: true })
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["pinned", "order"]);
  });
});
