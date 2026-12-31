import {
  agentJobListLimit,
  agentJobStateForTurn,
  type AgentJobSummary,
  type TeamAgentWorkSummary,
  type RuntimeSessionSummary,
  type RuntimeTurnSummary
} from "@grogoni/shared-types";
import { runtimeToolRegistry } from "@grogoni/tool-core";

import { Cp2Error } from "../../cp2-error.js";
import { applyRuntimeActionUndo } from "./runtime-action-receipts.js";
import type { AgentRuntimeDomainDeps } from "./store.js";
import {
  rejectRuntimeApproval,
  type RuntimeApprovalRejection
} from "./runtime-approval-rejection.js";
import type { PendingRuntimeAction } from "./shared.js";

/**
 * Agent jobs (docs/agents/agent-jobs.md): the projection of runtime turns that the merchant's Kazi
 * screen lists, and the undo of a finished one. The store keeps the maps and authorization; this
 * module only reads and updates them, the pattern runtime-approval-rejection.ts uses.
 */

/** How long a runtime confirmation can be answered (createRuntimeTurn stores this expiry). */
export const runtimeApprovalLifetimeMs = 15 * 60 * 1000;

/** Send an invalidation only when a turn can appear in the job list. */
export function notifyJobTurn(
  deps: AgentRuntimeDomainDeps,
  turn: RuntimeTurnSummary,
  actorId: string,
  now: Date
): void {
  const definition = runtimeToolRegistry[turn.plan.toolName];
  if (
    agentJobStateForTurn({
      status: turn.status,
      toolName: turn.plan.toolName,
      readOnly: definition?.readOnly ?? false,
      executedAt: turn.plan.executedAt
    }) !== null
  )
    deps.notifyJobChange?.(turn.businessId, actorId, now);
}

export function notifyJobRejection(
  deps: AgentRuntimeDomainDeps,
  sessions: Map<string, RuntimeSessionSummary>,
  input: { businessId: string; runtimeSessionId: string; now?: Date }
): void {
  const actorId = sessions.get(input.runtimeSessionId)?.userId;
  if (actorId) deps.notifyJobChange?.(input.businessId, actorId, input.now ?? new Date());
}

export async function rejectJobApproval(
  deps: AgentRuntimeDomainDeps,
  sessions: Map<string, RuntimeSessionSummary>,
  pending: Map<string, PendingRuntimeAction>,
  turns: Map<string, RuntimeTurnSummary>,
  input: RuntimeApprovalRejection
) {
  const result = await rejectRuntimeApproval(deps, sessions, pending, input, turns.values());
  markRuntimeApprovalResolved(turns, input.confirmationToken, input.now ?? new Date());
  notifyJobRejection(deps, sessions, input);
  return result;
}

/** Marks the turn that asked for this confirmation as answered, so it leaves "waiting". */
export function markRuntimeApprovalResolved(
  turns: Map<string, RuntimeTurnSummary>,
  confirmationToken: string,
  now: Date
): void {
  for (const turn of turns.values()) {
    if (
      turn.status === "needs_confirmation" &&
      turn.plan.confirmationToken === confirmationToken &&
      turn.approvalResolvedAt === undefined
    ) {
      turns.set(turn.id, { ...turn, approvalResolvedAt: now.toISOString() });
    }
  }
}

function isApprovalPending(turn: RuntimeTurnSummary, now: Date): boolean {
  return (
    turn.approvalResolvedAt === undefined &&
    turn.plan.confirmationToken !== null &&
    Date.parse(turn.createdAt) + runtimeApprovalLifetimeMs > now.getTime()
  );
}

/**
 * The user's own jobs in one shop, newest first: turns in their runtime sessions whose tool changes
 * the shop. Read-only lookups and clarifying questions are conversation, not jobs.
 */
export function listAgentJobsForUser(
  turns: Iterable<RuntimeTurnSummary>,
  sessions: Iterable<RuntimeSessionSummary>,
  input: { businessId: string; userId: string; limit?: number; now: Date }
): AgentJobSummary[] {
  const ownSessions = new Map(
    [...sessions]
      .filter(
        (session) => session.businessId === input.businessId && session.userId === input.userId
      )
      .map((session) => [session.id, session])
  );
  const limit = Math.min(Math.max(input.limit ?? agentJobListLimit, 1), agentJobListLimit);
  const jobs: AgentJobSummary[] = [];
  const ordered = [...turns]
    .filter((turn) => turn.businessId === input.businessId && ownSessions.has(turn.sessionId))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  for (const turn of ordered) {
    const definition = runtimeToolRegistry[turn.plan.toolName];
    const state = agentJobStateForTurn({
      status: turn.status,
      toolName: turn.plan.toolName,
      readOnly: definition?.readOnly ?? false,
      executedAt: turn.plan.executedAt
    });
    if (state === null) continue;
    // A confirmation that was answered or has expired is no longer waiting.
    if (state === "waiting" && !isApprovalPending(turn, input.now)) continue;
    jobs.push({
      turnId: turn.id,
      runtimeSessionId: turn.sessionId,
      conversationId: ownSessions.get(turn.sessionId)?.conversationId ?? null,
      state,
      toolName: turn.plan.toolName,
      // A message to another Grogoni account is not "a customer".
      label:
        turn.plan.outsideAgent?.message === undefined
          ? (definition?.hub?.label ?? null)
          : { en: "Send a message", sw: "Tuma ujumbe" },
      outsideAgent: turn.plan.outsideAgent?.name ?? null,
      risk: turn.plan.risk,
      message: turn.message,
      response: turn.response,
      createdAt: turn.createdAt,
      executedAt: turn.plan.executedAt,
      confirmationToken: state === "waiting" ? turn.plan.confirmationToken : null,
      receipt: turn.receipt ?? null
    });
    if (jobs.length >= limit) break;
  }
  return jobs;
}

export interface AgentJobsInput {
  sessionId: string | null;
  businessId: string;
  limit?: number;
  now?: Date;
}

function authorizedUserId(deps: AgentRuntimeDomainDeps, input: AgentJobsInput, now: Date) {
  return deps.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", now).user
    .id;
}

/** GET /runtime/jobs for the signed-in member: their own jobs in this shop. */
export function listAgentJobs(
  deps: AgentRuntimeDomainDeps,
  turns: Map<string, RuntimeTurnSummary>,
  sessions: Map<string, RuntimeSessionSummary>,
  input: AgentJobsInput
): AgentJobSummary[] {
  const now = input.now ?? new Date();
  return listAgentJobsForUser(turns.values(), sessions.values(), {
    businessId: input.businessId,
    userId: authorizedUserId(deps, input, now),
    now,
    ...(input.limit === undefined ? {} : { limit: input.limit })
  });
}

/** Aggregate recent team work without exposing another member's chat or approval token. */
export function listTeamAgentJobCounts(
  deps: AgentRuntimeDomainDeps,
  turns: Map<string, RuntimeTurnSummary>,
  sessions: Map<string, RuntimeSessionSummary>,
  input: AgentJobsInput
): TeamAgentWorkSummary {
  const now = input.now ?? new Date();
  const actor = deps.requireAuthorizedSession(
    input.sessionId,
    input.businessId,
    "business:read",
    now
  );
  const membership = deps.requireMembership(input.businessId, actor.user.id);
  if (membership.role !== "owner" && membership.role !== "manager") {
    throw new Cp2Error(
      403,
      "agent_team_jobs_forbidden",
      "Only owners and managers can view team work."
    );
  }
  const shopSessions = new Set(
    [...sessions.values()]
      .filter((session) => session.businessId === input.businessId)
      .map((session) => session.id)
  );
  const counts: TeamAgentWorkSummary = { done: 0, blocked: 0, recent: [] };
  for (const turn of turns.values()) {
    if (turn.businessId !== input.businessId || !shopSessions.has(turn.sessionId)) continue;
    const definition = runtimeToolRegistry[turn.plan.toolName];
    const state = agentJobStateForTurn({
      status: turn.status,
      toolName: turn.plan.toolName,
      readOnly: definition?.readOnly ?? false,
      executedAt: turn.plan.executedAt
    });
    if (state === "done" || state === "blocked") {
      counts[state]++;
      counts.recent.push({
        label: definition?.hub?.label ?? null,
        state,
        occurredAt: turn.plan.executedAt ?? turn.createdAt
      });
    }
  }
  counts.recent.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  counts.recent = counts.recent.slice(0, 20);
  return counts;
}

/** POST /runtime/jobs/:turnId/undo for the signed-in member. */
export function undoAgentJob(
  deps: AgentRuntimeDomainDeps,
  turns: Map<string, RuntimeTurnSummary>,
  sessions: Map<string, RuntimeSessionSummary>,
  input: AgentJobsInput & { turnId: string }
): AgentJobSummary {
  const now = input.now ?? new Date();
  const job = undoAgentJobTurn(deps, turns, sessions, {
    sessionId: input.sessionId,
    businessId: input.businessId,
    userId: authorizedUserId(deps, input, now),
    turnId: input.turnId,
    now
  });
  const actorId = sessions.get(job.runtimeSessionId)?.userId;
  if (actorId) deps.notifyJobChange?.(input.businessId, actorId, now);
  return job;
}

/**
 * Undoes a finished job of the user's from its receipt (runtime-action-receipts.ts holds the
 * guards), marks the receipt undone and audits it. Returns the updated job.
 */
function undoAgentJobTurn(
  deps: AgentRuntimeDomainDeps,
  turns: Map<string, RuntimeTurnSummary>,
  sessions: Map<string, RuntimeSessionSummary>,
  input: { sessionId: string | null; businessId: string; userId: string; turnId: string; now: Date }
): AgentJobSummary {
  const turn = turns.get(input.turnId);
  const session = turn === undefined ? undefined : sessions.get(turn.sessionId);
  if (
    turn === undefined ||
    session === undefined ||
    turn.businessId !== input.businessId ||
    session.userId !== input.userId
  ) {
    throw new Cp2Error(404, "agent_job_not_found", "That job was not found.");
  }
  if (turn.receipt === undefined) {
    throw new Cp2Error(409, "agent_job_not_undoable", "This job cannot be undone.");
  }
  applyRuntimeActionUndo(deps, {
    sessionId: input.sessionId,
    businessId: input.businessId,
    receipt: turn.receipt,
    now: input.now
  });
  const updated: RuntimeTurnSummary = {
    ...turn,
    receipt: { ...turn.receipt, undoneAt: input.now.toISOString(), undoneBy: input.userId }
  };
  turns.set(updated.id, updated);
  deps.recordAuditEvent({
    type: "runtime.turn_undone",
    aggregateType: "runtime_turn",
    aggregateId: updated.id,
    actorId: input.userId,
    occurredAt: input.now.toISOString(),
    payload: {
      businessId: updated.businessId,
      runtimeSessionId: updated.sessionId,
      toolName: updated.plan.toolName,
      undoKind: turn.receipt.undo?.kind ?? null
    }
  });
  const job = listAgentJobsForUser([updated], [session], {
    businessId: input.businessId,
    userId: input.userId,
    now: input.now
  })[0];
  if (job === undefined) {
    throw new Cp2Error(500, "agent_job_projection_failed", "The undone job could not be read.");
  }
  return job;
}
