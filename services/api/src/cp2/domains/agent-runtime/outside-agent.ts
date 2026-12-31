import type {
  BuyCheckoutItemInput,
  OutsideAgentRequestStatus,
  RuntimeOutsideAgent,
  RuntimePlannedAction,
  RuntimeTurnResult,
  RuntimeTurnSummary
} from "@grogoni/shared-types";
import {
  runtimeToolRegistry,
  type BusinessTaskPlanStep,
  type RuntimeToolName
} from "@grogoni/tool-core";
import { Cp2Error } from "../../cp2-error.js";
import { runtimeApprovalLifetimeMs } from "./agent-jobs.js";

/**
 * Agents from outside Grogoni, connected with an MCP access token
 * (docs/agents/agents-working-for-you.md). They act as the owner's account, so the runtime's own
 * check that an approval belongs to its actor cannot tell them from the owner. These rules do:
 * an outside agent proposes, and only a person signed in to Grogoni approves, in Kazi.
 */

export function outsideAgentApprovalError(): Cp2Error {
  return new Cp2Error(
    403,
    "mcp_owner_approval_required",
    "An outside agent cannot approve its own request. The owner approves or refuses it in Kazi, in the Grogoni app."
  );
}

/**
 * A server-built step for one outside request. `ownerApproval` keeps every standing grant from
 * lifting the wait. The same `requestKey` always gives the same action, so it runs at most once.
 */
export function outsideAgentStep(
  capability: RuntimeToolName,
  input: Record<string, unknown>,
  requestKey: string
): BusinessTaskPlanStep {
  const definition = runtimeToolRegistry[capability];
  return {
    id: requestKey,
    capability,
    input,
    inputSchema: definition.inputSchema,
    dependencies: [],
    risk: definition.risk,
    requiresApproval: true,
    ownerApproval: true,
    expectedOutput: "",
    verificationPolicyId: "outside-agent",
    idempotencyKey: requestKey
  };
}

/** What a waiting outside request will do, in full: the owner approves these exact words. */
export function outsideAgentPrompt(
  plan: Pick<RuntimePlannedAction, "toolName" | "input"> & { outsideAgent?: RuntimeOutsideAgent }
): string | null {
  const agent = plan.outsideAgent;
  if (agent === undefined) return null;
  if (plan.toolName === "messaging.send") {
    const to = [plan.input.recipientName, plan.input.customerName].find(
      (value): value is string => typeof value === "string" && value.trim() !== ""
    );
    const recipient = to ?? "this customer";
    return agent.message?.content.type === "encrypted"
      ? `${agent.name} wants to send an encrypted message to ${recipient}. Grogoni cannot read it, so its words cannot be shown here.`
      : `${agent.name} wants to send this message to ${recipient}: “${String(plan.input.text ?? "")}”`;
  }
  if (plan.toolName === "commerce.checkout" && agent.summary !== undefined)
    return `${agent.name} wants to order for you:\n${agent.summary}`;
  return null;
}

/**
 * The turn an outside agent may see. The approval token stays with the owner; it would be refused
 * from an outside agent anyway, so this only keeps it from being passed around.
 */
export function withoutApprovalToken(result: RuntimeTurnResult): RuntimeTurnResult & {
  approval?: { status: "waiting_for_owner"; requestId: string; message: string };
} {
  const redacted = {
    ...result,
    turn: { ...result.turn, plan: { ...result.turn.plan, confirmationToken: null } }
  };
  return result.turn.status !== "needs_confirmation"
    ? redacted
    : { ...redacted, approval: waitingForOwner(result.turn) };
}

export function waitingForOwner(turn: RuntimeTurnSummary) {
  return {
    status: "waiting_for_owner" as const,
    requestId: turn.id,
    message:
      "Nothing has happened yet. The owner approves or refuses this in Kazi, in the Grogoni app. Check it with grogoni.get_request_status."
  };
}

/** Where an outside request stands, from the turns: the answer is a later turn with its token. */
export function outsideAgentRequestStatus(
  turns: Iterable<RuntimeTurnSummary>,
  proposal: RuntimeTurnSummary,
  now: Date
): OutsideAgentRequestStatus {
  const base = { requestId: proposal.id, shopId: proposal.businessId };
  const token = proposal.plan.confirmationToken;
  if (proposal.status !== "needs_confirmation" || token === null)
    return {
      ...base,
      status: proposal.plan.executedAt === null ? "not_done" : "done",
      message: proposal.response
    };
  for (const turn of turns) {
    if (turn.id === proposal.id || turn.plan.confirmationToken !== token) continue;
    return {
      ...base,
      status: turn.plan.executedAt === null ? "not_done" : "done",
      message: turn.response
    };
  }
  if (proposal.approvalResolvedAt !== undefined)
    return { ...base, status: "refused", message: "The owner did not approve this." };
  if (Date.parse(proposal.createdAt) + runtimeApprovalLifetimeMs <= now.getTime())
    return {
      ...base,
      status: "expired",
      message: "The owner did not answer in time. Nothing was done; propose it again if needed."
    };
  return { ...base, ...waitingForOwner(proposal) };
}

/** The items as the runtime tool takes them. */
export function checkoutStepInput(items: readonly BuyCheckoutItemInput[]) {
  return { items: items.map((item) => ({ ...item })) };
}
