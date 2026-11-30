import type { Dispatch, SetStateAction } from "react";

import type { ChatMessage } from "../app-shell";
import { apiFetch } from "../lib/api";

/**
 * Agent replies that run after their message was accepted (the Edge API: docs/deployment/
 * supabase-edge-api.md, "Agent turns"). POST /v1/messages answers at once with
 * `processing.status = "pending"` and a `turnId`; the reply arrives by long-polling
 * GET /v1/agent-turns/:turnId?waitMs=N, which holds open while the turn runs and answers the body
 * the synchronous API answers (agentMessage, runtime, processing) the moment the turn completed or
 * failed. Node uses the same queued contract; legacy synchronous answers pass through untouched.
 *
 * The first ask goes out at once. After a pending answer the client waits only what is left of
 * the backoff step: a server that held the poll open (agentTurnLongPollWaitMs) already waited
 * longer than any step, so the next ask follows at once; a server that answers pending right away
 * (an older deployment ignoring waitMs) is still asked on the 1 s / 2 s / 4 s schedule.
 */

interface AgentTurnProcessing {
  correlationId: string;
  status: "completed" | "failed" | "pending";
  errorCode: string | null;
  retryable: boolean;
  turnId?: string;
}

/** The backoff between asks, counted from the start of the previous ask: 1 s, then 2 s, then 4 s. */
export const agentTurnPollDelaysMs = [1000, 1000, 1000, 2000, 2000, 2000, 4000];
/** How long the server may hold one poll open (its cap is agentTurnPollMaxWaitMs, 10 s). */
export const agentTurnLongPollWaitMs = 10_000;
/** Longer than the server's own limit for a turn (120 s) plus one recovery. */
export const agentTurnWaitLimitMs = 180_000;

export async function waitForAgentTurn<T extends { id?: string; processing?: AgentTurnProcessing }>(
  response: T,
  options: {
    onPending?: () => void;
    poll?: (turnId: string) => Promise<Partial<T>>;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    limitMs?: number;
  } = {}
): Promise<T> {
  const turnId = response.processing?.turnId;
  if (response.processing?.status !== "pending" || turnId === undefined) return response;
  const replyStarted = performance.now();
  options.onPending?.();
  const poll =
    options.poll ??
    ((id: string) =>
      apiFetch<Partial<T>>(
        `/v1/agent-turns/${encodeURIComponent(id)}?waitMs=${agentTurnLongPollWaitMs}`,
        // The hold plus a margin for a slow pool connect or a cold start: a reply that is ready
        // is never dropped as a timed-out ask.
        { timeoutMs: agentTurnLongPollWaitMs + 15_000 }
      ));
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const deadline = now() + (options.limitMs ?? agentTurnWaitLimitMs);
  for (let ask = 0; now() < deadline; ask += 1) {
    const step = agentTurnPollDelaysMs[Math.min(ask, agentTurnPollDelaysMs.length - 1)]!;
    const asked = now();
    let turn: Partial<T> | null = null;
    try {
      turn = await poll(turnId);
    } catch {
      // A dropped poll is asked again; the turn keeps running on the server either way.
    }
    if (turn?.processing !== undefined && turn.processing.status !== "pending") {
      performance.measure("agent.turn.reply_ms", {
        start: replyStarted,
        end: performance.now(),
        // The accepted message's own id, so the reply time joins the send's timings.
        detail: { clientMessageId: (response as { clientMessageId?: unknown }).clientMessageId }
      });
      return { ...response, ...turn, id: response.id ?? turn.id } as T;
    }
    // A failed ask always backs off fully, so a network outage never turns into a tight loop.
    const rest = turn === null ? step : step - (now() - asked);
    if (rest > 0) await sleep(rest);
  }
  // Still running after the wait: the outbox resends the same message later, which answers with
  // this same turn (never a second one) or its reply.
  return {
    ...response,
    processing: {
      correlationId: response.processing.correlationId,
      status: "failed",
      errorCode: "AGENT_TURN_WAITING",
      retryable: true,
      turnId
    }
  } as T;
}

const pendingId = (messageId: string) => `agent-turn-pending-${messageId}`;
const failedId = (messageId: string) => `agent-turn-failed-${messageId}`;

/**
 * A placeholder reply right under the message it answers while its turn runs. Kept on this device
 * across the thread's 4-second refreshes (deviceOnlyIn / deviceOnlyAfter), removed when the reply
 * or its failure arrives.
 */
export function showPendingAgentReply(
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  conversationId: string,
  messageId: string
): void {
  setChatMessages((messages) => {
    const placeholder: ChatMessage = {
      id: pendingId(messageId),
      author: "grogoniclaw",
      body: "Working on a reply…",
      status: "sending",
      createdAt: new Date().toISOString(),
      deviceOnlyIn: conversationId,
      deviceOnlyAfter: messageId
    };
    const rest = messages.filter(
      (item) => item.id !== placeholder.id && item.id !== failedId(messageId)
    );
    const answered = rest.findIndex((item) => item.id === messageId);
    return answered === -1
      ? [...rest, placeholder]
      : [...rest.slice(0, answered + 1), placeholder, ...rest.slice(answered + 1)];
  });
}

/** A reply that failed: it says so under its message; the outbox resend retries it. */
export function showFailedAgentReply(
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  conversationId: string,
  messageId: string,
  text: string,
  /**
   * The turn is retried from the outbox (the Edge path), which clears this notice. False: nothing
   * retries it (a buyer message saved but unanswered; resending would duplicate it), so it is not
   * marked as waiting and stays right under its message on every read (a voice call speaks it).
   */
  retrying = true
): void {
  setChatMessages((messages) => {
    const notice: ChatMessage = {
      id: failedId(messageId),
      author: "grogoniclaw",
      body: text,
      status: "failed",
      ...(retrying ? { outboxState: "retrying" as const } : {}),
      createdAt: new Date().toISOString(),
      deviceOnlyIn: conversationId,
      deviceOnlyAfter: messageId
    };
    const rest = messages.filter(
      (item) => item.id !== pendingId(messageId) && item.id !== notice.id
    );
    const answered = rest.findIndex((item) => item.id === messageId);
    return answered === -1
      ? [...rest, notice]
      : [...rest.slice(0, answered + 1), notice, ...rest.slice(answered + 1)];
  });
}

export function clearAgentReplyPlaceholders(
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  messageId: string
): void {
  setChatMessages((messages) =>
    messages.filter((item) => item.id !== pendingId(messageId) && item.id !== failedId(messageId))
  );
}

/** Inserts a reply right after the message it answers (or at the end when that is not shown). */
export function placeReplyAfter(
  messages: ChatMessage[],
  answeredId: string,
  reply: ChatMessage
): ChatMessage[] {
  if (messages.some((item) => item.id === reply.id)) return messages;
  const answered = messages.findIndex((item) => item.id === answeredId);
  return answered === -1
    ? [...messages, reply]
    : [...messages.slice(0, answered + 1), reply, ...messages.slice(answered + 1)];
}
