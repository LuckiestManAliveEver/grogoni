import { useEffect, useRef } from "react";
import type { ConversationInboxItem } from "@grogoni/shared-types";

/**
 * An order from the shop link arrives together with a message in that customer's chat. The inbox
 * is polled every few seconds, so when a shop-link chat changes, fetch the orders afresh at once:
 * the owner's Today and waiting strip then show a new order within seconds, not at the next
 * 30-second refresh.
 */
export function useOrdersFollowShopChats(
  businessId: string | null,
  conversations: readonly ConversationInboxItem[],
  loadOrders: (businessId: string, force: boolean) => Promise<void>
) {
  const signature = conversations
    .filter((conversation) => conversation.kind === "storefront")
    .map(
      (conversation) => `${conversation.id}:${conversation.updatedAt}:${conversation.unreadCount}`
    )
    .sort()
    .join("|");
  const seen = useRef<string | null>(null);
  const latestLoad = useRef(loadOrders);
  latestLoad.current = loadOrders;

  useEffect(() => {
    if (businessId === null) return;
    const previous = seen.current;
    seen.current = signature;
    // The first inbox read is the starting point, not news; the home loads orders itself.
    if (previous === null || previous === signature) return;
    void latestLoad.current(businessId, true);
  }, [businessId, signature]);
}
