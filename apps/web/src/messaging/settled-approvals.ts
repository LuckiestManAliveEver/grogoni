import { settledApprovalId } from "@grogoni/shared-types";
import type { Dispatch, SetStateAction } from "react";
import type { ChatMessage } from "../app-shell";
import { saveDeviceOnlyMessages } from "../chat-device-only-messages";

/**
 * The answer to an approval, on screen before the thread's next refresh. The server saves it
 * (MessagingDomain.recordApprovalAnswer): the tap and its result under ids made from the message
 * that asked, and `answeredAt` on that message, whichever screen the answer came from.
 */
export function withoutSettledApprovals(messages: ChatMessage[]): ChatMessage[] {
  // A tap still being saved is known by its own id, a saved one by its client message id.
  const sent = new Set(messages.flatMap((message) => [message.id, message.clientMessageId]));
  return messages.map((message) => {
    if (message.confirmationToken === undefined || !sent.has(settledApprovalId(message.id, "user")))
      return message;
    const settled = { ...message };
    delete settled.confirmationToken;
    return settled;
  });
}

export function findApproval(messages: ChatMessage[], confirmationToken: string) {
  const asked = messages.find((item) => item.confirmationToken === confirmationToken);
  const content = asked?.content;
  return {
    asked,
    scope: content?.type === "confirmation" ? content.approvalScope : undefined
  };
}

export type ApprovalTap = "Confirm" | "Reject";

/**
 * Shows a tap in the open chat at once, and its result. The bubbles are kept on this device until
 * the thread's own copies arrive, so no refresh drops them.
 */
export function settleInChat(input: {
  accountId: string | null;
  conversationId: string | null;
  /** The message that asked; without one the server knows, the tap shows until a refresh. */
  asked: ChatMessage | undefined;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
}) {
  const { accountId, conversationId, asked, setChatMessages } = input;
  const thread =
    accountId !== null && conversationId !== null && asked?.clientMessageId !== undefined
      ? { accountId, conversationId, messageId: asked.id }
      : null;
  const bubble = (author: "user" | "agent", body: string): ChatMessage => ({
    id:
      thread === null
        ? `${author}-${crypto.randomUUID()}`
        : settledApprovalId(thread.messageId, author),
    author: author === "user" ? "merchant" : "grogoniclaw",
    body,
    createdAt: new Date().toISOString(),
    ...(thread === null
      ? {}
      : {
          replyToMessageId: thread.messageId,
          deviceOnlyIn: thread.conversationId,
          deviceOnlyAfter: thread.messageId
        })
  });
  const add = (message: ChatMessage) =>
    setChatMessages((messages) =>
      messages.some((item) => item.id === message.id || item.clientMessageId === message.id)
        ? messages
        : [...messages, message]
    );
  let tapped: ChatMessage | null = null;
  return {
    show(tap: ApprovalTap) {
      tapped = bubble("user", tap);
      add(tapped);
    },
    /** The server refused or could not be asked: nothing was settled. */
    undo() {
      const id = tapped?.id;
      const token = asked?.confirmationToken;
      setChatMessages((messages) =>
        messages
          .filter((item) => item.id !== id)
          // A refresh meanwhile may have taken the buttons away: they are needed again.
          .map((item) =>
            token !== undefined && item.id === asked?.id
              ? { ...item, confirmationToken: token }
              : item
          )
      );
    },
    /** `note` is shown on this device only (a page's link, which the server does not keep). */
    done(tap: ApprovalTap, outcome: string | null, note = "") {
      tapped ??= bubble("user", tap);
      const shown = [tapped];
      if (outcome !== null) shown.push(bubble("agent", outcome));
      if (note !== "") {
        const local = bubble("agent", note);
        shown.push({ ...local, id: `note-${local.id}` });
      }
      shown.forEach(add);
      if (thread !== null) saveDeviceOnlyMessages(thread.accountId, shown);
    }
  };
}
