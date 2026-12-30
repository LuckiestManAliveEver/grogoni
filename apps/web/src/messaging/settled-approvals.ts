import type { Dispatch, SetStateAction } from "react";
import type { ChatMessage } from "../app-shell";
import { saveDeviceOnlyMessages } from "../chat-device-only-messages";

/**
 * An approval answered in the chat or at the market's counter is settled everywhere: the tap and
 * its result are saved under ids made from the message that asked, and that message then offers
 * no buttons on any device.
 */
export function settledApprovalId(messageId: string, author: "user" | "agent"): string {
  // The shop assistant's own replies start with "agent-reply-" (ChatSurface names them by it).
  return `${author === "agent" ? "agent-reply-" : ""}settled-${messageId}`;
}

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

type Post = (path: string, body: Record<string, unknown>) => Promise<unknown>;
export type ApprovalTap = "Confirm" | "Reject";

/** Saves the tap, then its result. Each is tried twice: the ids make a repeat harmless. */
export async function saveSettledApproval(
  post: Post,
  asked: { conversationId: string; messageId: string },
  tap: ApprovalTap,
  outcome: string | null
): Promise<void> {
  const save = async (author: "user" | "agent", text: string) => {
    const send = () =>
      post("/v1/messages", {
        conversationId: asked.conversationId,
        clientMessageId: settledApprovalId(asked.messageId, author),
        ...(author === "agent" ? { author } : {}),
        content: { type: "text", text },
        replyToMessageId: asked.messageId
      });
    try {
      await send();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await send();
    }
  };
  await save("user", tap);
  if (outcome !== null && outcome.trim() !== "") await save("agent", outcome);
}

/**
 * Shows a tap in the open chat at once and saves it once the server has acted on it. The bubbles
 * are kept on this device until the thread's own copies arrive, so no refresh drops them.
 */
export function settleInChat(input: {
  post: Post;
  accountId: string | null;
  conversationId: string | null;
  /** The message that asked; without one the server knows, the tap is shown here only. */
  asked: ChatMessage | undefined;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
}) {
  const { accountId, conversationId, asked, setChatMessages } = input;
  const saved =
    accountId !== null && conversationId !== null && asked?.clientMessageId !== undefined
      ? { accountId, conversationId, messageId: asked.id }
      : null;
  const bubble = (author: "user" | "agent", body: string): ChatMessage => ({
    id:
      saved === null
        ? `${author}-${crypto.randomUUID()}`
        : settledApprovalId(saved.messageId, author),
    author: author === "user" ? "merchant" : "grogoniclaw",
    body,
    createdAt: new Date().toISOString(),
    ...(saved === null
      ? {}
      : {
          replyToMessageId: saved.messageId,
          deviceOnlyIn: saved.conversationId,
          deviceOnlyAfter: saved.messageId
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
    done(tap: ApprovalTap, outcome: string | null) {
      tapped ??= bubble("user", tap);
      add(tapped);
      const result = outcome === null ? null : bubble("agent", outcome);
      if (result !== null) add(result);
      if (saved === null) return;
      saveDeviceOnlyMessages(saved.accountId, result === null ? [tapped] : [tapped, result]);
      saveSettledApproval(input.post, saved, tap, outcome).catch(() => {
        // The action itself is done. This device keeps showing it.
        console.warn("The approval's result could not be saved in the chat.");
      });
    }
  };
}
