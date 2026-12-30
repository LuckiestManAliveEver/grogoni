import type { ConversationSummary } from "@grogoni/shared-types";

/** Who answers someone in the market; a shopkeeper in their shop talks to the shop's assistant. */
export const marketplaceAssistantName = "Marketplace assistant";

type TitledConversation = Pick<ConversationSummary, "isPermanentDaemon" | "title">;

/**
 * The account's permanent daemon conversation: the chat with the assistant. Only
 * isPermanentDaemon identifies it: conversationType "DAEMON" also covers every help topic and
 * every agent session the owner started, which keep their own titles.
 */
export function isAssistantConversation(
  conversation: Pick<ConversationSummary, "isPermanentDaemon"> | undefined
): boolean {
  return conversation?.isPermanentDaemon === true;
}

/**
 * A conversation's own title, except the permanent daemon conversation, which is always named
 * after the assistant that answers in it, whatever its stored title.
 */
export function conversationTitle(
  conversation: TitledConversation | undefined,
  assistantName: string = marketplaceAssistantName
): string | null {
  if (conversation === undefined) return null;
  return isAssistantConversation(conversation) ? assistantName : (conversation.title ?? null);
}

/** Inbox badge text for a conversation type. The internal DAEMON type (any agent chat) reads as
 *  ASSISTANT; that is a kind of chat, unlike the name of the assistant. */
export function conversationTypeBadge(
  type: ConversationSummary["conversationType"]
): string | null {
  if (type === undefined) return null;
  return type === "DAEMON" ? "ASSISTANT" : type;
}
