import type { Dispatch, SetStateAction } from "react";
import { parseRuntimeHashtagInvocation } from "@grogoni/tool-core";
import { getJson, postJson } from "./api-helpers";
import type { ChatMessage } from "./app-shell";
import { getErrorMessage } from "./chat-message-plumbing";
import { ApiRequestError } from "./lib/api";
import { showFailedAgentReply } from "./messaging/agent-turn";
import { localAgentReply } from "./messaging/local-agent-reply";
import { showBubbleAccepted } from "./messaging/recent-sends";
import { findTaggedShops, shopTagChoices, type ShopTag, type TaggableShop } from "./shop-tags";
import { storefrontSessions } from "./storefront-sessions";
import { readStorefrontVisitorId } from "./storefront-visitor";

const shopToolNeedsShop =
  "Tools like this one work inside a shop. Open your shop first, or ask me in your own words.";

/**
 * Asks a tagged shop's own assistant, as any visitor to its storefront does: only these words go to
 * the shop, never the conversation, and nothing here can change its records.
 */
export async function askTaggedShop(shops: readonly TaggableShop[], words: string) {
  if (shops.length > 1)
    return `There is more than one shop with that name. Tag the one you mean: ${shopTagChoices(
      shops
    )
      .map(({ handle, shop }) => `@${handle}${shop.place ? ` (${shop.place})` : ""}`)
      .join(", ")}.`;
  const shop = shops[0];
  if (shop === undefined) return "I could not find a shop with that name in the market.";
  if (words === "") return `Write your question after the tag and I will ask ${shop.businessName}.`;
  if (parseRuntimeHashtagInvocation(words) !== null)
    return `That tool works only in your own shop. Ask ${shop.businessName} in your own words.`;
  const path = `/public/storefronts/${encodeURIComponent(shop.agentId)}`;
  const ask = async () => {
    let token = storefrontSessions.get(shop.agentId);
    if (token === undefined) {
      token = postJson<{ capabilityToken: string }>(`${path}/sessions`, {
        visitorId: readStorefrontVisitorId(),
        displayName: null
      }).then((session) => session.capabilityToken);
      storefrontSessions.set(shop.agentId, token);
    }
    try {
      return await postJson<{ agentReply: { body: string } | null }>(
        `${path}/messages`,
        { capabilityToken: await token, body: words, attachmentNames: [] },
        { timeoutMs: 90_000 }
      );
    } catch (error) {
      storefrontSessions.delete(shop.agentId);
      throw error;
    }
  };
  const answer = await ask().catch((error: unknown) => {
    // The shop's page, opened since, ended this session: the message was refused, not received.
    if (error instanceof ApiRequestError && error.status === 401) return ask();
    throw error;
  });
  return answer.agentReply === null
    ? `${shop.businessName} has your message but has not answered yet.`
    : `${shop.businessName}: ${answer.agentReply.body}`;
}

/** Saves the message in this conversation, then its answer, which no model of ours writes. */
export async function runAnsweredTurn(input: {
  conversationId: string | null;
  bubble: ChatMessage;
  answer: () => Promise<string>;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStatusMessage: (message: string) => void;
  onAccepted?: (() => void) | undefined;
  /** The message was not saved: give its words back. */
  onUnsent: () => void;
}): Promise<void> {
  const { bubble, conversationId, setChatMessages, setStatusMessage } = input;
  setChatMessages((messages) =>
    messages.some((item) => item.id === bubble.id) ? messages : [...messages, bubble]
  );
  let saved: { id?: unknown } | null = null;
  try {
    if (conversationId !== null)
      saved = await postJson<{ id?: unknown }>(
        "/v1/messages",
        {
          conversationId,
          clientMessageId: bubble.id,
          content: { type: "text", text: bubble.body },
          replyToMessageId: bubble.replyToMessageId ?? null,
          clientTimestamp: bubble.createdAt
        },
        { urgent: true }
      );
  } catch (error) {
    setChatMessages((messages) => messages.filter((item) => item.id !== bubble.id));
    input.onUnsent();
    setStatusMessage(getErrorMessage(error));
    return;
  }
  if (conversationId !== null && typeof saved?.id === "string")
    showBubbleAccepted(setChatMessages, conversationId, bubble, saved.id);
  input.onAccepted?.();
  setChatMessages((messages) =>
    messages.map((item) => (item.id === bubble.id ? { ...item, status: "sent" } : item))
  );
  setStatusMessage("Asking…");
  try {
    await localAgentReply(conversationId, setChatMessages)(await input.answer());
    setStatusMessage("Answered.");
  } catch (error) {
    if (conversationId !== null && typeof saved?.id === "string")
      showFailedAgentReply(
        setChatMessages,
        conversationId,
        saved.id,
        "Saved, but the shop could not be reached. Ask again.",
        false
      );
    setStatusMessage(getErrorMessage(error));
  }
}

/**
 * A message to a tagged shop, or (with no tag) a tool called by someone who has no shop. False when
 * the "@" names no shop inside a sentence: then it is just words, for the usual assistant.
 */
export async function runShopTagTurn(
  input: {
    tag: ShopTag | null;
    message: string;
    clientMessageId: string;
    replyToMessageId: string | null;
    hasAttachments: boolean;
    /** The message is being sent: clear the box. */
    onStart: () => void;
  } & Pick<
    Parameters<typeof runAnsweredTurn>[0],
    "conversationId" | "setChatMessages" | "setStatusMessage" | "onAccepted" | "onUnsent"
  >
): Promise<boolean> {
  const { tag } = input;
  const shops = tag === null ? [] : await findTaggedShops(getJson, tag.handle);
  if (tag !== null && shops.length === 0 && !tag.leading) return false;
  if (input.hasAttachments)
    throw new Error("Only text can be sent this way. Remove the attachment.");
  input.onStart();
  await runAnsweredTurn({
    ...input,
    bubble: {
      id: input.clientMessageId,
      author: "merchant",
      body: input.message,
      createdAt: new Date().toISOString(),
      status: "pending",
      replyToMessageId: input.replyToMessageId
    },
    answer: () =>
      tag === null
        ? Promise.resolve(shopToolNeedsShop)
        : askTaggedShop(shops, tag.words(shops[0]?.businessName ?? tag.handle))
  });
  return true;
}
