import { ChatComposerLazyPanel, ShopTagPicker } from "./chat-composer-lazy-panels";
import type { ActiveBusiness } from "./grogoni-application-shared";
import { asksOtherShop, completeShopTag, readShopTag, shopTagQuery } from "./shop-tags";

/** Who answers what is being typed: the chat's assistant, or a shop tagged with "@". */
export function ComposerAudience(props: {
  draft: string;
  business: ActiveBusiness | null;
  inShop: boolean;
  /** False in a chat with people, where "@" tags nobody. */
  tagsAvailable: boolean;
  /** What the line says when no shop is tagged. */
  label: string;
  onDraft: (draft: string) => void;
}) {
  const { business, draft } = props;
  const query = props.tagsAvailable ? shopTagQuery(draft) : null;
  const tag = props.tagsAvailable ? readShopTag(draft) : null;
  return (
    <>
      {query !== null ? (
        <ChatComposerLazyPanel label="Shops" moduleKey="composer-shop-tags">
          <ShopTagPicker
            query={query}
            ownShop={
              business && {
                agentId: business.grogoniId,
                grogoniId: business.grogoniId,
                businessName: business.name
              }
            }
            onSelect={(handle) => props.onDraft(completeShopTag(draft, handle))}
          />
        </ChatComposerLazyPanel>
      ) : null}
      {tag !== null && asksOtherShop(tag, props.inShop) ? (
        // The words leave for a shop, so this line shows where the usual one is hidden.
        <small className="composer-tag-indicator">@{tag.handle} will answer</small>
      ) : (
        <small className="composer-agent-indicator">{props.label}</small>
      )}
    </>
  );
}
