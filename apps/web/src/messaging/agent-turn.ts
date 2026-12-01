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

/** The error code of a turn its sender stopped: never retried, never shown as a failure. */
export const agentTurnCancelledCode = "AGENT_TURN_CANCELLED";

export function isCancelledAgentTurn(
  processing: { errorCode?: string | null } | undefined
): boolean {
  return processing?.errorCode === agentTurnCancelledCode;
}

/** Turns this page is waiting on, by the id of the message they answer. */
const waitingTurns = new Map<string, { turnId: string; settle: (answer: unknown) => void }>();

/** Whether a reply to this message is running and can be stopped from this page. */
export function canStopAgentReply(messageId: string): boolean {
  return waitingTurns.has(messageId);
}

/**
 * Stops the reply to `messageId` (POST /v1/agent-turns/:turnId/cancel). The wait for it ends with
 * the server's answer: cancelled, or the finished reply when it came too late to stop. Throws when
 * the server could not be asked; the reply then keeps running and its wait continues.
 */
export async function stopAgentReply(
  messageId: string,
  request: (path: string) => Promise<unknown> = (path) =>
    apiFetch(path, { method: "POST", timeoutMs: 15_000 })
): Promise<"stopped" | "finished" | "not_running"> {
  const waiting = waitingTurns.get(messageId);
  if (waiting === undefined) return "not_running";
  const answer = (await request(
    `/v1/agent-turns/${encodeURIComponent(waiting.turnId)}/cancel`
  )) as { processing?: AgentTurnProcessing } | null;
  // The finished reply is not dropped: the wait returns it like any poll answer.
  if (answer?.processing !== undefined && answer.processing.status !== "pending")
    waiting.settle(answer);
  return isCancelledAgentTurn(answer?.processing) ? "stopped" : "finished";
}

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
  // A stop answered by the server settles the wait at once, without waiting for the next poll.
  let stopped: ((answer: unknown) => void) | undefined;
  const stoppedAnswer = new Promise<Partial<T>>((resolve) => {
    stopped = (answer) => resolve(answer as Partial<T>);
  });
  const messageId = response.id;
  if (messageId !== undefined) waitingTurns.set(messageId, { turnId, settle: stopped! });
  try {
    return await waitForTurn(
      response as T & { processing: AgentTurnProcessing },
      turnId,
      replyStarted,
      stoppedAnswer,
      options
    );
  } finally {
    if (messageId !== undefined && waitingTurns.get(messageId)?.turnId === turnId)
      waitingTurns.delete(messageId);
  }
}

async function waitForTurn<T extends { id?: string; processing?: AgentTurnProcessing }>(
  response: T & { processing: AgentTurnProcessing },
  turnId: string,
  replyStarted: number,
  stoppedAnswer: Promise<Partial<T>>,
  options: {
    onPending?: () => void;
    poll?: (turnId: string) => Promise<Partial<T>>;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    limitMs?: number;
  }
): Promise<T> {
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
      turn = await Promise.race([poll(turnId), stoppedAnswer]);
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
    if (rest > 0) {
      const early = await Promise.race([sleep(rest).then(() => null), stoppedAnswer]);
      if (early?.processing !== undefined && early.processing.status !== "pending")
        return { ...response, ...early, id: response.id ?? early.id } as T;
    }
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

/** Id prefix of the "Working on a reply…" placeholder (StopReplyButton shows under it). */
export const agentTurnPendingPrefix = "agent-turn-pending-";
const pendingId = (messageId: string) => `${agentTurnPendingPrefix}${messageId}`;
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

/**
 * When `response` is a reply its sender stopped: says so under its message (never marked as
 * waiting for a resend) and returns true, so the caller neither retries it nor answers locally.
 */
export function showStoppedReply(
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>,
  conversationId: unknown,
  response: { id: string; processing?: { errorCode?: string | null } }
): boolean {
  if (!isCancelledAgentTurn(response.processing)) return false;
  const text = "You stopped this reply.";
  showFailedAgentReply(setChatMessages, String(conversationId), response.id, text, false);
  return true;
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
