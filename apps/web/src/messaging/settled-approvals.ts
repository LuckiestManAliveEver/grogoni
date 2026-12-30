import type { ChatMessage } from "../app-shell";

/**
 * An approval answered at the market's counter is settled for the chat too: its answer is saved
 * under an id made from the message that asked, and that message then offers no buttons.
 */
export function settledApprovalId(messageId: string, author: "user" | "agent"): string {
  // The shop assistant's own replies start with "agent-reply-" (ChatSurface names them by it).
  return `${author === "agent" ? "agent-reply-" : ""}settled-${messageId}`;
}

export function withoutSettledApprovals(messages: ChatMessage[]): ChatMessage[] {
  const sent = new Set(messages.map((message) => message.clientMessageId));
  return messages.map((message) => {
    if (message.confirmationToken === undefined || !sent.has(settledApprovalId(message.id, "user")))
      return message;
    const settled = { ...message };
    delete settled.confirmationToken;
    return settled;
  });
}
