import { runtimeSessionTurnLimit } from "@grogoni/shared-types";
import type { ProcessedConversationMessageResponse } from "../grogoni-application-shared";
import { ApiRequestError } from "../lib/api";
import { agentTurnLongPollWaitMs, waitForAgentTurn } from "../messaging/agent-turn";
import { settledApprovalId } from "../messaging/settled-approvals";
import type { KeeperAnswer, KeeperApi } from "./market-keeper";

/** A list reads as sentences: bullets and line ends are not said aloud. */
export function spokenReply(text: string): string {
  return text
    .split(/\n+/u)
    .map((line) => line.replace(/^\s*[•*-]\s*/u, "").trim())
    .filter(Boolean)
    .map((line) => (/[.!?:;,]$/u.test(line) ? line : `${line}.`))
    .join(" ");
}

interface Prepared {
  confirmationToken: string;
  runtimeSessionId: string;
  conversationId: string;
  /** The assistant's message in the chat that asked for the tap. */
  messageId: string;
}

/**
 * The shop's assistant at the counter, in the same permanent chat as the messenger: what is said
 * here, the answers, and what a tap did are messages there (docs/frontend/my-assistant.md).
 */
export function createCounterAssistant(options: {
  businessId: string;
  language: () => "en" | "sw";
  api: Pick<KeeperApi, "get" | "post">;
}): {
  ask: (words: string) => Promise<KeeperAnswer>;
  settle: (yes: boolean) => Promise<KeeperAnswer>;
} {
  const { api, businessId } = options;
  const base = `/businesses/${encodeURIComponent(businessId)}`;
  // Unset until the first answer: the server then picks the account's own permanent chat.
  let conversationId: string | null = null;
  let runtimeSessionId: string | null = null;
  let prepared: Prepared | null = null;
  // What a tap did is saved behind the answer; the next question waits, to stay in order.
  let saving: Promise<void> = Promise.resolve();

  const keepSession = (session: { id: string; turnCount?: number } | undefined) => {
    runtimeSessionId =
      session === undefined || (session.turnCount ?? 0) >= runtimeSessionTurnLimit
        ? null
        : session.id;
  };

  /** Records the tap in the chat, and what came of it. The change itself is already settled. */
  const record = (asked: Prepared, tap: string, outcome: string | null) => {
    const save = (author: "user" | "agent", text: string) =>
      api.post("/v1/messages", {
        conversationId: asked.conversationId,
        clientMessageId: settledApprovalId(asked.messageId, author),
        ...(author === "agent" ? { author } : {}),
        content: { type: "text", text },
        replyToMessageId: asked.messageId
      });
    saving = (async () => {
      await save("user", tap);
      if (outcome !== null && outcome.trim() !== "") await save("agent", outcome);
    })().catch(() => {
      // Not a failure of what was done, so it is never told as one at the counter.
      console.warn("The counter's answer could not be saved in the chat.");
    });
  };

  return {
    async ask(words) {
      await saving;
      prepared = null;
      const message = words.replace(/\s+/gu, " ").trim().slice(0, 2000);
      try {
        const accepted = await api.post<ProcessedConversationMessageResponse>(
          "/v1/messages",
          {
            ...(conversationId === null ? {} : { conversationId }),
            clientMessageId: `counter-${crypto.randomUUID()}`,
            content: { type: "text", text: message },
            clientTimestamp: new Date().toISOString(),
            agent: {
              businessId,
              ...(runtimeSessionId === null ? {} : { runtimeSessionId }),
              message
            }
          },
          { timeoutMs: 90_000 }
        );
        conversationId = accepted.conversationId;
        const answered = await waitForAgentTurn(accepted, {
          poll: (turnId) =>
            api.get(
              `/v1/agent-turns/${encodeURIComponent(turnId)}?waitMs=${agentTurnLongPollWaitMs}`,
              { timeoutMs: agentTurnLongPollWaitMs + 15_000 }
            )
        });
        if (answered.processing?.errorCode === "AGENT_TURN_WAITING")
          return {
            text:
              options.language() === "sw"
                ? "Bado nafanyia kazi. Jibu litakuwa kwenye mazungumzo yetu."
                : "I am still working on it. The answer will be in our chat.",
            asks: false
          };
        const reply = answered.agentMessage;
        if (reply === undefined) throw new Error("The assistant did not answer.");
        keepSession(answered.runtime?.session);
        if (reply.content.type === "confirmation") {
          const { approvalScope, confirmationToken, prompt } = reply.content;
          const session = approvalScope?.runtimeSessionId ?? answered.runtime?.session.id;
          if (session === undefined) return { text: spokenReply(prompt), asks: false };
          prepared = {
            confirmationToken,
            runtimeSessionId: session,
            conversationId: approvalScope?.conversationId ?? reply.conversationId,
            messageId: reply.id
          };
          return { text: spokenReply(prompt), asks: true };
        }
        return {
          text: reply.content.type === "text" ? spokenReply(reply.content.text) : "",
          asks: false
        };
      } catch (error) {
        // The next question starts afresh, in case the session is what failed.
        runtimeSessionId = null;
        // The server's own reason (no working model yet, say) beats "check your connection".
        if (error instanceof ApiRequestError && error.status === 409)
          return { text: spokenReply(error.message), asks: false };
        throw error;
      }
    },
    async settle(yes) {
      const asked = prepared;
      prepared = null;
      if (asked === null) return { text: "", asks: false };
      const approval = {
        runtimeSessionId: asked.runtimeSessionId,
        conversationId: asked.conversationId,
        confirmationToken: asked.confirmationToken
      };
      if (!yes) {
        await api.post(`${base}/runtime/approvals/reject`, approval);
        record(asked, "Reject", null);
        return { text: "", asks: false };
      }
      const result = await api.post<{
        session: { id: string; turnCount?: number };
        turn: { response: string };
      }>(`${base}/runtime/turns`, { ...approval, message: "confirm" }, { timeoutMs: 90_000 });
      keepSession(result.session);
      record(asked, "Confirm", result.turn.response);
      return { text: spokenReply(result.turn.response), asks: false };
    }
  };
}
