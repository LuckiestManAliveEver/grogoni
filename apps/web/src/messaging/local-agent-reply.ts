import type { Dispatch, SetStateAction } from "react";
import { postJson } from "../api-helpers";
import type { ChatMessage } from "../app-shell";
import { createClientMessageId } from "../chat-message-plumbing";

/**
 * A reply this device writes for the agent (a reminder's confirmation, a tracking answer): stored
 * in the conversation as the agent's text when there is one, then shown.
 */
export function localAgentReply(
  conversationId: string | null,
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>
): (body: string) => Promise<void> {
  return async (body) => {
    const id = createClientMessageId("agent");
    if (conversationId)
      await postJson("/v1/messages", {
        conversationId,
        clientMessageId: id,
        author: "agent",
        content: { type: "text", text: body },
        clientTimestamp: new Date().toISOString()
      });
    setChatMessages((messages) => [
      ...messages,
      { id, author: "grogoniclaw", body, createdAt: new Date().toISOString(), status: "delivered" }
    ]);
  };
}
