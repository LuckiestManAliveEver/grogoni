import type { ConversationInboxItem } from "@grogoni/shared-types";

import { conversationMessageText } from "./chat-message-plumbing";

/**
 * Wateja, sorted by money (docs/frontend/merchant-shell.md): a customer chat whose last message
 * is a buyer asking for goods comes first, then payments, then questions, then the rest. Plain
 * word rules in Swahili, Sheng and English, run on the last message only and only when the
 * customer sent it: a chat the shop already answered sorts like any other. Nothing leaves the
 * device; this is ordering, not a decision.
 */
export type InboxIntent = "order" | "payment" | "question" | "chat";

const paymentWords =
  /\b(nimelipa|nimetuma|nitalipa|lipa|malipo|paid|payment|pay|mpesa|m-pesa|till|paybill|deni|debt|mkopo|confirmed\.?\s+ksh|balance)\b/i;
const orderWords =
  /\b(nataka|nipe|niletee|nitumie|niwekee|nibebee|order|oda|agiza|naagiza|buy|nunua|nitanunua|deliver|leta)\b/i;
const quantity =
  /\b\d+(?:[.,]\d+)?\s*(?:kg|kilo|kilos|g|gm|l|lt|litre|liter|pcs|pieces|bags?|crates?|cartons?|dozen|packets?|pakiti|debe|gunia|tray)\b/i;
const questionWords = /\b(bei|price|how much|ngapi|gani|iko|ipo|mnayo|una|do you have|cost)\b/i;

export function inboxIntent(text: string): InboxIntent {
  const value = text.trim();
  if (!value) return "chat";
  if (orderWords.test(value)) return "order";
  if (paymentWords.test(value)) return "payment";
  // "Bei ya unga 2kg?" asks a price; a quantity alone ("3 crates of soda") is an order.
  if (questionWords.test(value) || value.endsWith("?")) return "question";
  if (quantity.test(value)) return "order";
  return "chat";
}

const rank: Record<InboxIntent, number> = { order: 0, payment: 1, question: 2, chat: 3 };

/** The intent of the chat's last message when the customer sent it; "chat" otherwise. */
export function conversationIntent(item: ConversationInboxItem): InboxIntent {
  const last = item.lastMessage;
  if (!last || last.author !== "user") return "chat";
  // The viewer's own (or the shop's) message: answered, nothing to rank.
  if (item.participant.accountId !== null && last.authorId === item.participant.accountId)
    return "chat";
  if (last.direction === "outbound") return "chat";
  return inboxIntent(conversationMessageText(last));
}

/** Important first: intent, then unread, then newest. Stable for equal keys. */
export function sortInboxByValue(items: readonly ConversationInboxItem[]): ConversationInboxItem[] {
  return items
    .map((item, index) => ({ item, index, intent: conversationIntent(item) }))
    .sort((left, right) => {
      // A chat the owner pinned stays on top, whatever it is about.
      const byPin =
        Number(!!right.item.participant.pinnedAt) - Number(!!left.item.participant.pinnedAt);
      if (byPin !== 0) return byPin;
      const byIntent = rank[left.intent] - rank[right.intent];
      if (byIntent !== 0) return byIntent;
      const byUnread = Number(right.item.unreadCount > 0) - Number(left.item.unreadCount > 0);
      if (byUnread !== 0) return byUnread;
      const leftAt = left.item.lastMessage?.createdAt ?? left.item.updatedAt;
      const rightAt = right.item.lastMessage?.createdAt ?? right.item.updatedAt;
      return rightAt.localeCompare(leftAt) || left.index - right.index;
    })
    .map((entry) => entry.item);
}
