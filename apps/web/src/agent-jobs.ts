import {
  isActiveDaemonTaskStatus,
  type AgentJobSummary,
  type AgentJobsView,
  type PublicDaemonTask,
  type RuntimeActionChange
} from "@grogoni/shared-types";

import { fetchFreshJson, postJson } from "./api-helpers";
import { formatMoney } from "./formatters";
import { apiCloudFetch } from "./lib/api";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";

// Client side of agent jobs (docs/agents/agent-jobs.md): the Kazi screen's three groups, the
// plain title of a job, and receipt rows in shop terms.

export function agentJobsPath(businessId: string): string {
  return `/businesses/${encodeURIComponent(businessId)}/runtime/jobs`;
}

export async function loadAgentJobs(businessId: string): Promise<AgentJobSummary[]> {
  return (await fetchFreshJson<AgentJobsView>(agentJobsPath(businessId))).jobs;
}

export async function undoAgentJob(businessId: string, turnId: string): Promise<AgentJobSummary> {
  return (
    await postJson<{ job: AgentJobSummary }>(
      `${agentJobsPath(businessId)}/${encodeURIComponent(turnId)}/undo`,
      {}
    )
  ).job;
}

/** Allows a waiting job: the same confirm turn the chat's confirmation card sends. */
export async function allowAgentJob(businessId: string, job: AgentJobSummary): Promise<void> {
  if (job.confirmationToken === null) return;
  await postJson(
    `/businesses/${encodeURIComponent(businessId)}/runtime/turns`,
    {
      runtimeSessionId: job.runtimeSessionId,
      message: "confirm",
      confirmationToken: job.confirmationToken,
      ...(job.conversationId === null ? {} : { conversationId: job.conversationId })
    },
    { timeoutMs: 90_000 }
  );
}

export async function refuseAgentJob(businessId: string, job: AgentJobSummary): Promise<void> {
  if (job.confirmationToken === null) return;
  await postJson(`/businesses/${encodeURIComponent(businessId)}/runtime/approvals/reject`, {
    runtimeSessionId: job.runtimeSessionId,
    confirmationToken: job.confirmationToken,
    ...(job.conversationId === null ? {} : { conversationId: job.conversationId })
  });
}

/** Background agent work still queued or running on a daemon lane. */
export async function loadWorkingTasks(): Promise<PublicDaemonTask[]> {
  const { tasks } = await apiCloudFetch<{ tasks: PublicDaemonTask[] }>("/v1/daemon/tasks");
  return tasks.filter((task) => isActiveDaemonTaskStatus(task.status));
}

export async function stopWorkingTask(taskId: string): Promise<void> {
  await apiCloudFetch(`/v1/daemon/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
}

export function workingTaskTitle(task: PublicDaemonTask, copy: MerchantCopy): string {
  if (task.payload.kind !== "agent") return copy.kazi.workingOn(task.payload.job);
  const conversation = task.payload.conversation;
  if (conversation?.kind === "reminder")
    return `${copy.kazi.reminder}: ${conversation.reminderText ?? task.payload.message}`;
  if (conversation?.kind === "reply") return copy.kazi.replying;
  return copy.kazi.workingOn(task.payload.message);
}

export interface GroupedAgentJobs {
  waiting: AgentJobSummary[];
  doneToday: AgentJobSummary[];
  blockedToday: AgentJobSummary[];
  earlier: AgentJobSummary[];
}

function sameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** Waiting jobs whatever their age (they expire on the server); finished ones from today only. */
export function groupAgentJobs(jobs: AgentJobSummary[], now: Date = new Date()): GroupedAgentJobs {
  const today = (job: AgentJobSummary) =>
    sameLocalDay(new Date(job.executedAt ?? job.createdAt), now);
  return {
    waiting: jobs.filter((job) => job.state === "waiting"),
    doneToday: jobs.filter((job) => job.state === "done" && today(job)),
    blockedToday: jobs.filter((job) => job.state === "blocked" && today(job)),
    earlier: jobs.filter((job) => job.state !== "waiting" && !today(job))
  };
}

/**
 * One line naming a job: the record it touched when the receipt names one ("Sugar · Stock"), else
 * the tool's plain registry label, else the request as typed.
 */
export function agentJobTitle(
  job: AgentJobSummary,
  copy: MerchantCopy,
  language: MerchantLanguage
): string {
  const label = job.label?.[language] ?? null;
  const first = job.receipt?.changes[0];
  if (first !== undefined) {
    if (first.field === "record")
      return `${first.before === null ? copy.receipt.created : copy.receipt.removed}: ${first.label}`;
    const fields = [...new Set(job.receipt!.changes.map((change) => fieldLabel(change, copy)))];
    return `${first.label} · ${fields.join(", ")}`;
  }
  return label ?? job.message;
}

/** Who asked: an outside agent by its connection's name, else the owner's own request. */
export function askedLine(job: AgentJobSummary, copy: MerchantCopy): string {
  return job.outsideAgent ? copy.receipt.outsideAsked(job.outsideAgent) : copy.receipt.youAsked;
}

export function fieldLabel(change: RuntimeActionChange, copy: MerchantCopy): string {
  return copy.receipt.field[change.field] ?? change.field;
}

/** A receipt value in shop terms: prices as money, an empty value as a dash. */
export function changeValue(change: RuntimeActionChange, value: string | number | null): string {
  if (value === null || value === "") return "—";
  if (
    typeof value === "number" &&
    (change.field === "buyingPrice" || change.field === "sellingPrice" || change.field === "total")
  )
    return formatMoney(value);
  return String(value);
}

export function timeOfDay(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
