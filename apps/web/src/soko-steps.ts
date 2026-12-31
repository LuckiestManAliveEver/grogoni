import type {
  AgentInstructions,
  AgentJobSummary,
  PublicDaemonTask,
  RuntimeToolName
} from "@grogoni/shared-types";

import { agentJobTitle, groupAgentJobs, workingTaskTitle } from "./agent-jobs";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";
import { agentForTool } from "./soko-agents";
import type { SokoAgent } from "./soko-icons";
import { delegableTools } from "./StandingDelegationsPanel";

// The step trace and per-helper tool permissions (docs/frontend/soko-design-system.md, "Tools in
// use"). Both read what the server already records - agent jobs, daemon tasks and standing grants
// - so nothing here decides what a helper may do; the planner still does.

export type SokoStepState = "done" | "working" | "waiting" | "blocked";

export interface SokoStep {
  id: string;
  agent: SokoAgent;
  state: SokoStepState;
  /** The tool's plain name, in the shop's words. */
  label: string;
  /** The command a person can type to run the same tool, e.g. "/procurement.submit". */
  command: string | null;
  at: string;
  job: AgentJobSummary | null;
  taskId: string | null;
}

export function toolCommand(toolName: string | null | undefined): string | null {
  return toolName ? `/${toolName}` : null;
}

/** Who is doing a queued or running daemon task: replies are Msemaji's, anything else Daftari's. */
export function agentForWorkingTask(task: PublicDaemonTask): SokoAgent {
  return task.payload.kind === "agent" && task.payload.conversation?.kind !== "reminder"
    ? "duets"
    : "dots";
}

const stateOrder: Record<SokoStepState, number> = { waiting: 0, working: 1, done: 2, blocked: 3 };

/**
 * Today's steps, the ones that need the owner first: waiting, then working, then done and stopped,
 * newest first within each. Earlier days stay in the grouped list.
 */
export function stepsForToday(
  jobs: readonly AgentJobSummary[],
  working: readonly PublicDaemonTask[],
  copy: MerchantCopy,
  language: MerchantLanguage,
  now: Date = new Date()
): SokoStep[] {
  const grouped = groupAgentJobs([...jobs], now);
  const fromJob = (job: AgentJobSummary, state: SokoStepState): SokoStep => ({
    id: job.turnId,
    agent: agentForTool(job.toolName),
    state,
    label: agentJobTitle(job, copy, language),
    command: toolCommand(job.toolName),
    at: job.executedAt ?? job.createdAt,
    job,
    taskId: null
  });
  const steps: SokoStep[] = [
    ...grouped.waiting.map((job) => fromJob(job, "waiting")),
    ...working.map((task): SokoStep => ({
      id: task.id,
      agent: agentForWorkingTask(task),
      state: "working",
      label: workingTaskTitle(task, copy),
      command: null,
      at: task.createdAt,
      job: null,
      taskId: task.id
    })),
    ...grouped.doneToday.map((job) => fromJob(job, "done")),
    ...grouped.blockedToday.map((job) => fromJob(job, "blocked"))
  ];
  return steps.sort(
    (left, right) =>
      stateOrder[left.state] - stateOrder[right.state] || right.at.localeCompare(left.at)
  );
}

/**
 * yes: a standing grant lets the helper act without asking; ask: it waits for the owner (the
 * default); no: the tool is in the policy's restrictedActions, which the planner refuses on
 * proposal and again on confirmation (agent-business-runtime.ts, enforceAgentPolicy).
 */
export type ToolPermission = "yes" | "ask" | "no";

export interface HelperTool {
  tool: RuntimeToolName;
  label: Record<MerchantLanguage, string>;
  permission: ToolPermission;
  /** The choices the server allows: tools that always ask can be asked or turned off, never yes. */
  choices: readonly ToolPermission[];
  alwaysAsks: boolean;
}

const swahiliToolLabels: Record<string, string> = {
  "product.update": "Badilisha bidhaa",
  "product.field.add": "Ongeza sehemu za bidhaa",
  "customer.create": "Ongeza wateja",
  "customer.update": "Badilisha wateja",
  "supplier.create": "Ongeza wasambazaji",
  "supplier.update": "Badilisha wasambazaji",
  "invoice.draft": "Andika ankara",
  "receipt.scan": "Soma risiti"
};

/**
 * Tools the server never lets a grant cover (docs/agents/delegated-authority.md, "always_confirmed"):
 * shown so the owner sees that each helper still asks before them.
 */
export const alwaysAskTools: readonly {
  tool: RuntimeToolName;
  label: Record<MerchantLanguage, string>;
}[] = [
  { tool: "payment.record", label: { en: "Record a payment", sw: "Rekodi malipo" } },
  { tool: "messaging.send", label: { en: "Send a message", sw: "Tuma ujumbe" } },
  { tool: "sms.send", label: { en: "Send an SMS", sw: "Tuma SMS" } },
  {
    tool: "procurement.submit",
    label: { en: "Send a supplier order", sw: "Tuma oda kwa msambazaji" }
  },
  { tool: "product.delete", label: { en: "Delete a product", sw: "Futa bidhaa" } },
  { tool: "pages.make", label: { en: "Make a shop page", sw: "Tengeneza ukurasa" } }
] as { tool: RuntimeToolName; label: Record<MerchantLanguage, string> }[];

/** The tools a helper uses that a permission applies to, with "yes" where a grant is in force. */
export function helperTools(
  agent: SokoAgent,
  policy: AgentInstructions,
  now: Date = new Date()
): HelperTool[] {
  const live = (policy.standingDelegations ?? []).filter(
    (grant) => new Date(grant.expiresAt).getTime() > now.getTime()
  );
  const off = new Set<string>(policy.restrictedActions ?? []);
  const delegable = delegableTools
    .filter((item) => agentForTool(item.tool) === agent)
    .map((item): HelperTool => ({
      tool: item.tool,
      label: { en: item.label, sw: swahiliToolLabels[item.tool] ?? item.label },
      permission: off.has(item.tool)
        ? "no"
        : live.some((grant) => grant.toolName === item.tool)
          ? "yes"
          : "ask",
      choices: ["yes", "ask", "no"],
      alwaysAsks: false
    }));
  const locked = alwaysAskTools
    .filter((item) => agentForTool(item.tool) === agent)
    .map((item): HelperTool => ({
      ...item,
      permission: off.has(item.tool) ? "no" : "ask",
      choices: ["ask", "no"],
      alwaysAsks: true
    }));
  return [...delegable, ...locked];
}
