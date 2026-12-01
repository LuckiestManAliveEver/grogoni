import { Cp2Error } from "./cp2/cp2-error.js";
import { readSessionCookie } from "./cp2/store.js";
import {
  AgentTurnLeaseLostError,
  agentTurnLeaseMs,
  agentTurnResponse,
  cancelAgentTurnForSession,
  claimAgentTurn,
  failAgentTurn,
  isUnfinishedAgentTurn,
  nextQueuedBusinessTurn,
  nextQueuedTurn,
  readAgentTurnForSession,
  readAgentTurnStatus,
  recoverConversationTurns,
  renewAgentTurnLease,
  type AgentTurnBusinessLimits,
  type AgentTurnRecord,
  type TurnQueryable
} from "./edge-agent-turns.js";
import { AttemptNeedsModelCall, type ModelCallLedger } from "./edge-model-deferral.js";
import { ModelRuntimeError } from "./inference/model-runtime.js";

/**
 * Runs queued agent turns on the Edge API (docs/deployment/supabase-edge-api.md, "Agent turns").
 *
 * One run: claim the turn under a lease, renew it every third of the lease, and loop
 *   make the pending model call (no transaction open)  ->  one locked attempt of the turn
 * until an attempt needs no model call it has not got: that attempt saves the reply, the tool
 * calls' writes and the turn's completion in one commit. A lost save race (40001) reruns the
 * attempt (its model calls are replayed, not repeated). Failures mark the turn failed; a run that
 * dies leaves its lease to expire, and the next poll of the turn (or the hourly recovery job)
 * picks it up.
 */

export interface AgentTurnWorkerDeps {
  /** Independent short transactions for queue rows: no store lock, no snapshot. */
  queue: <T>(work: (db: TurnQueryable) => Promise<T>) => Promise<T>;
  /** A short read for the client's poll (the request transaction, rate limited like any read). */
  read: <T>(work: (db: TurnQueryable) => Promise<T>) => Promise<T>;
  /**
   * One locked attempt: resolves once the reply and the turn's completion committed. Rejects with
   * AttemptNeedsModelCall when the ledger got a pending call (the attempt rolled back).
   */
  attempt: (turn: AgentTurnRecord, leaseToken: string, ledger: ModelCallLedger) => Promise<void>;
  newLedger: (streamTurnId: string | null) => ModelCallLedger;
  waitUntil?: (work: Promise<unknown>) => void;
  report: (event: Record<string, unknown>) => void;
  /** A run of this turn started in this isolate (its streamed text may be checkpointed). */
  started?: (turn: AgentTurnRecord) => void;
  /**
   * The run in this isolate ended. `handedOver` when its lease was lost: another isolate runs it
   * now, so its preview stream is not over.
   */
  finished?: (turn: AgentTurnRecord, handedOver: boolean) => void;
  /** When this isolate published the turn's first reply text (epoch ms), if it did. */
  firstTextAt?: (turn: AgentTurnRecord) => number | null;
  /** Per-business concurrency on claims (edge-agent-turns.ts); none when omitted. */
  businessLimits?: AgentTurnBusinessLimits;
  leaseMs?: number;
  /** The whole run, inside Supabase's 150 s wall clock. */
  deadlineMs?: number;
  /** Test hooks: agentTurnPollRecheckMs, agentTurnPollMaxRecheckMs. */
  pollRecheckMs?: number;
  pollMaxRecheckMs?: number;
}

export const agentTurnDeadlineMs = 120_000;
/**
 * Longest a poll holds open while its turn runs (GET /v1/agent-turns/:id?waitMs=). Well inside
 * Supabase's 150 s request wall clock and the client's poll timeout (the hold plus 15 s).
 */
export const agentTurnPollMaxWaitMs = 10_000;
/**
 * While a poll waits on a turn run by another isolate it re-reads the turn's row, first after
 * 400 ms, then doubling up to every 2 s: about 7 short reads over a full 10 s hold, most of them
 * early, when replies usually land. A turn this isolate runs wakes its polls the moment its
 * result commits; while it runs, the row is re-read only every agentTurnPollMaxRecheckMs, as a
 * bound on a wake missed between two reads.
 */
export const agentTurnPollRecheckMs = 400;
export const agentTurnPollMaxRecheckMs = 2_000;
const maxSaveConflicts = 3;

function failureOf(error: unknown, timedOut: boolean): { errorCode: string; retryable: boolean } {
  if (timedOut) return { errorCode: "AGENT_TURN_TIMEOUT", retryable: true };
  if (error instanceof AttemptNeedsModelCall)
    return { errorCode: "AGENT_TURN_FAILED", retryable: false };
  if (error instanceof ModelRuntimeError)
    return { errorCode: error.code, retryable: error.retryable };
  if (error instanceof Cp2Error)
    return { errorCode: error.code, retryable: error.retryable ?? error.statusCode >= 500 };
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "40001") return { errorCode: "AGENT_TURN_CONFLICT", retryable: true };
  return { errorCode: "AGENT_TURN_FAILED", retryable: true };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const notFound = () =>
  Response.json(
    { code: "agent_turn_not_found", message: "This agent turn was not found." },
    { status: 404 }
  );

export function createAgentTurnWorker(deps: AgentTurnWorkerDeps) {
  const leaseMs = deps.leaseMs ?? agentTurnLeaseMs;
  const deadlineMs = deps.deadlineMs ?? agentTurnDeadlineMs;
  const recheckMs = deps.pollRecheckMs ?? agentTurnPollRecheckMs;
  const maxRecheckMs = Math.max(recheckMs, deps.pollMaxRecheckMs ?? agentTurnPollMaxRecheckMs);
  const inFlight = new Set<Promise<void>>();
  /** Turns whose run is live in this isolate: their polls wait for the wake, re-reading only every
   * agentTurnPollMaxRecheckMs as a bound on a missed wake. */
  const runningHere = new Map<string, number>();
  /** Live runs in this isolate, so a cancel served here stops the model call at once. */
  const runControls = new Map<string, { abort: () => void; cancelled: boolean }>();
  /** Polls waiting in this isolate, woken when a run here ends (completed, failed or lost). */
  const waiters = new Map<string, Set<() => void>>();
  const wake = (turnId: string) => {
    const waiting = waiters.get(turnId);
    if (waiting === undefined) return;
    waiters.delete(turnId);
    for (const resolve of waiting) resolve();
  };
  /** Resolves on a wake for this turn, after `ms`, or on abort, whichever comes first. */
  const waitForChange = (turnId: string, ms: number, signal: AbortSignal | undefined) =>
    new Promise<void>((resolve) => {
      let waiting = waiters.get(turnId);
      if (waiting === undefined) waiters.set(turnId, (waiting = new Set()));
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        waiting.delete(done);
        if (waiting.size === 0 && waiters.get(turnId) === waiting) waiters.delete(turnId);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waiting.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });

  function dispatch(turnId: string): void {
    const work = run(turnId).catch((error: unknown) =>
      deps.report({
        event: "agent_turn_worker_failed",
        turnId,
        errorType: error instanceof Error ? error.name : "UnknownError"
      })
    );
    inFlight.add(work);
    runningHere.set(turnId, (runningHere.get(turnId) ?? 0) + 1);
    void work.finally(() => {
      inFlight.delete(work);
      const left = (runningHere.get(turnId) ?? 1) - 1;
      if (left === 0) runningHere.delete(turnId);
      else runningHere.set(turnId, left);
      wake(turnId);
    });
    deps.waitUntil?.(work);
  }

  async function run(turnId: string): Promise<void> {
    const turn = await deps.queue((db) => claimAgentTurn(db, turnId, leaseMs, deps.businessLimits));
    if (turn === null) return;
    const leaseToken = turn.leaseToken!;
    const started = Date.now();
    const controller = new AbortController();
    const control = { abort: () => controller.abort(), cancelled: false };
    runControls.set(turnId, control);
    let leaseLost = false;
    let timedOut = false;
    const renew = setInterval(() => {
      deps
        .queue((db) => renewAgentTurnLease(db, turnId, leaseToken, leaseMs))
        .then((renewed) => {
          if (!renewed) {
            leaseLost = true;
            controller.abort();
          }
        })
        // A missed renewal is retried at the next tick; the lease outlives two of them.
        .catch(() => {});
    }, leaseMs / 3);
    const deadline = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, deadlineMs);
    try {
      deps.started?.(turn);
    } catch {
      // Preview bookkeeping never affects the turn.
    }
    const ledger = deps.newLedger(turn.streamTurnId);
    let attempts = 0;
    // Latency split for the turn's log line: waiting in the queue, then until the first reply text.
    const timings = () => {
      const queued = Date.parse(turn.createdAt);
      const firstText = deps.firstTextAt?.(turn) ?? null;
      return {
        ...(Number.isFinite(queued) ? { queueWaitMs: Math.max(0, started - queued) } : {}),
        ...(firstText === null ? {} : { firstTextMs: Math.max(0, firstText - started) })
      };
    };
    try {
      for (let conflicts = 0; ;) {
        if (ledger.pending !== null) await ledger.callLive(controller.signal);
        if (controller.signal.aborted) throw new Error("The agent turn stopped.");
        attempts += 1;
        try {
          await deps.attempt(turn, leaseToken, ledger);
          // The reply and the turn's completion committed: answer waiting polls now, not after
          // this run's cleanup (lease timers, starting the conversation's next turn).
          wake(turnId);
          deps.report({
            event: "agent_turn_completed",
            turnId,
            conversationId: turn.conversationId,
            attempt: turn.attempts,
            durationMs: Date.now() - started,
            ...timings(),
            lockedAttempts: attempts,
            liveModelCalls: ledger.liveCalls,
            replayedModelCalls: ledger.replayed,
            mismatchedModelCalls: ledger.mismatched
          });
          return;
        } catch (error) {
          if (error instanceof AttemptNeedsModelCall && !error.independentWork) continue;
          const independentWork = (error as { independentWork?: unknown }).independentWork === true;
          if (
            (error as { code?: unknown } | null)?.code === "40001" &&
            !independentWork &&
            conflicts < maxSaveConflicts
          ) {
            conflicts += 1;
            continue;
          }
          throw error;
        }
      }
    } catch (error) {
      if (!control.cancelled && (leaseLost || error instanceof AgentTurnLeaseLostError)) {
        // Either another isolate took the turn over, or its sender cancelled it from another
        // isolate (the cancel clears the lease). Only a takeover leaves the turn running.
        const status = await deps.queue((db) => readAgentTurnStatus(db, turnId)).catch(() => null);
        if (status?.errorCode === "AGENT_TURN_CANCELLED") control.cancelled = true;
        else {
          leaseLost = status === null || status.status === "running";
          deps.report({ event: "agent_turn_lease_lost", turnId });
          return;
        }
      }
      if (control.cancelled) {
        // The cancel already recorded the turn; nothing is saved and nothing is retried.
        leaseLost = false;
        wake(turnId);
        deps.report({
          event: "agent_turn_cancelled",
          turnId,
          conversationId: turn.conversationId,
          durationMs: Date.now() - started,
          ...timings(),
          lockedAttempts: attempts,
          liveModelCalls: ledger.liveCalls
        });
        return;
      }
      const failure = failureOf(error, timedOut);
      const recorded = await deps
        .queue((db) => failAgentTurn(db, turnId, leaseToken, failure))
        .catch(() => false);
      wake(turnId);
      deps.report({
        event: "agent_turn_failed",
        turnId,
        conversationId: turn.conversationId,
        ...failure,
        recorded,
        durationMs: Date.now() - started,
        ...timings(),
        lockedAttempts: attempts,
        liveModelCalls: ledger.liveCalls,
        errorType: error instanceof Error ? error.name : "UnknownError"
      });
    } finally {
      clearInterval(renew);
      clearTimeout(deadline);
      if (runControls.get(turnId) === control) runControls.delete(turnId);
      try {
        deps.finished?.(turn, leaseLost);
      } catch {
        // Ending a preview never affects the turn.
      }
      // The conversation's next message waited for this one; start it now.
      const next = await deps
        .queue((db) => nextQueuedTurn(db, turn.conversationId))
        .catch(() => null);
      if (next !== null) dispatch(next);
      // A turn of this business may have waited for the slot this run held.
      if (deps.businessLimits !== undefined) {
        const waiting = await deps
          .queue((db) => nextQueuedBusinessTurn(db, turn.businessId))
          .catch(() => null);
        if (waiting !== null && waiting !== next) dispatch(waiting);
      }
    }
  }

  /**
   * POST /v1/agent-turns/:turnId/cancel: the sender stops the reply. Answers the turn as its
   * poll would (failed AGENT_TURN_CANCELLED, or the finished turn when the cancel came too late).
   * A run in this isolate stops its model call now; one elsewhere at its next lease renewal.
   */
  async function cancel(request: Request, turnId: string): Promise<Response> {
    const sessionId = readSessionCookie(request.headers.get("cookie") ?? undefined);
    if (sessionId === null)
      return Response.json(
        { code: "auth_required", message: "Authentication is required." },
        { status: 401 }
      );
    if (!uuidPattern.test(turnId)) return notFound();
    const outcome = await deps.queue((db) => cancelAgentTurnForSession(db, turnId, sessionId));
    if (outcome === null) return notFound();
    if (outcome.cancelled) {
      const control = runControls.get(turnId);
      if (control !== undefined) {
        control.cancelled = true;
        control.abort();
      }
      wake(turnId);
      deps.report({
        event: "agent_turn_cancel_requested",
        turnId,
        runningHere: control !== undefined
      });
    }
    return Response.json(agentTurnResponse(outcome.turn), {
      headers: { "Cache-Control": "no-store" }
    });
  }

  /**
   * GET /v1/agent-turns/:turnId[?waitMs=N]. Also restarts a dead or never-started run of its
   * conversation. With waitMs (capped at agentTurnPollMaxWaitMs) an unfinished turn is held open
   * until it finishes or the wait ends, so the reply goes out the moment it is saved instead of at
   * the client's next poll. Without it the poll answers at once, as before.
   */
  async function poll(request: Request, turnId: string): Promise<Response> {
    // The hold is measured from arrival, so recovery work before it never pushes the answer past
    // the client's timeout (agentTurnLongPollWaitMs + 15 s in apps/web/src/messaging/agent-turn.ts).
    const arrived = Date.now();
    const sessionId = readSessionCookie(request.headers.get("cookie") ?? undefined);
    if (
      sessionId === null ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(turnId)
    )
      return Response.json(
        sessionId === null
          ? { code: "auth_required", message: "Authentication is required." }
          : { code: "agent_turn_not_found", message: "This agent turn was not found." },
        { status: sessionId === null ? 401 : 404 }
      );
    let turn = await deps.read((db) => readAgentTurnForSession(db, turnId, sessionId));
    if (turn === null)
      return Response.json(
        { code: "agent_turn_not_found", message: "This agent turn was not found." },
        { status: 404 }
      );
    if (isUnfinishedAgentTurn(turn.status)) {
      const conversationId = turn.conversationId;
      const restart = await deps.queue((db) => recoverConversationTurns(db, conversationId));
      if (restart !== null) {
        deps.report({ event: "agent_turn_recovered", turnId: restart, conversationId });
        dispatch(restart);
      }
      turn = (await deps.read((db) => readAgentTurnForSession(db, turnId, sessionId))) ?? turn;
    }
    const waitMs = readPollWaitMs(request.url);
    if (waitMs > 0 && isUnfinishedAgentTurn(turn.status)) {
      const until = arrived + waitMs;
      let interval = recheckMs;
      while (isUnfinishedAgentTurn(turn.status) && !request.signal.aborted) {
        const left = until - Date.now();
        if (left <= 0) break;
        if (runningHere.has(turnId)) {
          // Its result wakes us. The cap only bounds a wake missed between two reads.
          await waitForChange(turnId, Math.min(maxRecheckMs, left), request.signal);
        } else {
          await waitForChange(turnId, Math.min(interval, left), request.signal);
          interval = Math.min(interval * 2, maxRecheckMs);
        }
        if (request.signal.aborted) break;
        const current = await deps.read((db) => readAgentTurnForSession(db, turnId, sessionId));
        // The session ended or the turn was removed mid-wait: answer that, not a stale row.
        if (current === null)
          return Response.json(
            { code: "agent_turn_not_found", message: "This agent turn was not found." },
            { status: 404 }
          );
        turn = current;
      }
    }
    return Response.json(agentTurnResponse(turn), { headers: { "Cache-Control": "no-store" } });
  }

  return {
    dispatch,
    poll,
    cancel,
    /** Resolves once every run started in this isolate has finished (tests, local runs). */
    settled: async () => {
      while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    }
  };
}

export type AgentTurnWorker = ReturnType<typeof createAgentTurnWorker>;

/** The poll's waitMs: 0 when absent or malformed, never above agentTurnPollMaxWaitMs. */
export function readPollWaitMs(url: string): number {
  let raw: string | null;
  try {
    raw = new URL(url).searchParams.get("waitMs");
  } catch {
    return 0;
  }
  if (raw === null || !/^\d{1,6}$/u.test(raw)) return 0;
  return Math.min(Number(raw), agentTurnPollMaxWaitMs);
}
