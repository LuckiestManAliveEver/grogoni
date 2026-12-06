import type { BuyResultSummary, ProductSummary } from "@grogoni/shared-types";

import type { ChatMessage } from "./app-shell";
import { CustomerOrderCard } from "./CustomerOrderCard";
import { HelperSuggestion } from "./HelperSuggestion";

/**
 * The order card above the composer in a chat between a buyer and a shop: the seller's helper
 * draft in the shop's own customer chats (HelperSuggestion), or the buyer's "Agiza hii?" in their
 * chat with another shop (CustomerOrderCard). At most one shows; neither in other chats.
 */
export function ChatOrderSuggestion(props: {
  sellerHome: boolean;
  isHumanConversation: boolean;
  businessId: string | null;
  threadShopId: string | null;
  products: readonly ProductSummary[];
  messages: readonly ChatMessage[];
  onUseReply: (text: string) => void;
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
}) {
  if (!props.isHumanConversation) return null;
  if (props.sellerHome && props.businessId !== null)
    return (
      <HelperSuggestion
        businessId={props.businessId}
        products={props.products}
        messages={props.messages}
        onUseReply={props.onUseReply}
      />
    );
  if (props.threadShopId !== null)
    return (
      <CustomerOrderCard
        shopId={props.threadShopId}
        messages={props.messages}
        onAddToCart={props.onAddToCart}
      />
    );
  return null;
}
