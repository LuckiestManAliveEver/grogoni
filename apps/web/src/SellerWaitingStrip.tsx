import type { ConversationInboxItem } from "@grogoni/shared-types";

import { pendingOrderCount } from "./merchant-workspace-dashboard";
import type { InvoiceSummary } from "./grogoni-application-shared";
import { merchantCopy } from "./merchant-copy";

/**
 * Customer chats with unread messages. Shop-link customers' chats are "storefront" chats (no
 * account behind them, so not marked as having a human recipient); people messaging from their
 * own accounts are.
 */
export function waitingChatCount(conversations: readonly ConversationInboxItem[]): number {
  return conversations.filter(
    (conversation) =>
      (conversation.kind === "storefront" || conversation.hasHumanRecipient) &&
      conversation.unreadCount > 0
  ).length;
}

/**
 * Once the owner has chatted with their assistant, home shows that chat instead of Today. This
 * one line keeps what customers are waiting on in view there: orders to confirm and customer chats
 * with unread messages, each one tap from where it is handled.
 */
export function SellerWaitingStrip(props: {
  invoices: InvoiceSummary[];
  conversations: ConversationInboxItem[];
  onOpenOrders: () => void;
  onOpenChats: () => void;
}) {
  const copy = merchantCopy().leo;
  const orders = pendingOrderCount(props.invoices);
  const chats = waitingChatCount(props.conversations);
  if (orders === 0 && chats === 0) return null;
  return (
    <div
      className="seller-waiting-strip"
      role="status"
      aria-label={copy.waitingForYou(orders + chats)}
    >
      {orders > 0 ? (
        <button type="button" onClick={props.onOpenOrders}>
          {copy.draftOrders(orders)} · <strong>{copy.confirm}</strong>
        </button>
      ) : null}
      {chats > 0 ? (
        <button type="button" onClick={props.onOpenChats}>
          {copy.waitingChats(chats)}
          {" · "}
          <strong>{copy.openChat}</strong>
        </button>
      ) : null}
    </div>
  );
}
