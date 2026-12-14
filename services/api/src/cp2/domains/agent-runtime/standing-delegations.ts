import type {
  AgentInstructions,
  AgentStandingDelegation,
  RuntimeApprovalReason,
  RuntimePlannedAction,
  RuntimeToolName
} from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2-error.js";

/**
 * Standing delegations (docs/agents/delegated-authority.md): an owner or manager authorizes the
 * shop agent ahead of time to run one confirmation-gated tool without asking each time, within
 * amount and quantity limits, until an expiry. Stored in the agent profile's instruction policy,
 * so it is versioned, rolled back and audited with the rest of the profile, and enforced here in
 * the planner (never by the model or the client).
 *
 * Only bounded, record-keeping tools can be delegated. Anything that moves money, messages a
 * person outside the shop, deletes, submits to a supplier or confirms an import keeps per-action
 * confirmation whatever the policy says. Live voice, channel delegations, portable skills and skill
 * bindings that demand the owner's confirmation also still apply.
 */
export const delegableRuntimeTools: readonly RuntimeToolName[] = [
  "product.update",
  "product.field.add",
  "customer.create",
  "customer.update",
  "supplier.create",
  "supplier.update",
  "invoice.draft",
  "receipt.scan"
] as RuntimeToolName[];

export const standingDelegationLimit = 12;
export const standingDelegationMaxDays = 365;
const dayMs = 24 * 60 * 60 * 1000;

const amountKey = /(?:price|amount|total|cost|discount|balance)$/i;
const quantityKey = /^(?:quantity|qty|count|units)$/i;

function bound(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e12)
    throw new Cp2Error(400, "standing_delegation_invalid", `${label} must be a positive number.`);
  return value;
}

/**
 * Validates delegations from a profile update. Server-owned fields (`grantedBy`, `grantedAt`) are
 * kept from the stored delegation with the same ID, else stamped with this actor and time: a
 * client cannot backdate a grant or attribute it to someone else.
 */
export function normalizeStandingDelegations(
  value: unknown,
  context: { actorId: string; now: Date; previous: readonly AgentStandingDelegation[] }
): AgentStandingDelegation[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > standingDelegationLimit)
    throw new Cp2Error(400, "standing_delegations_invalid", "Standing delegations are invalid.");
  const seen = new Set<string>();
  return value.map((raw: Record<string, unknown>) => {
    const id = typeof raw?.id === "string" ? raw.id.trim() : "";
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || seen.has(id))
      throw new Cp2Error(400, "standing_delegation_invalid", "Each delegation needs a unique ID.");
    seen.add(id);
    const toolName = raw.toolName as RuntimeToolName;
    if (!delegableRuntimeTools.includes(toolName))
      throw new Cp2Error(
        400,
        "standing_delegation_tool_not_delegable",
        "That action always needs confirmation and cannot be delegated."
      );
    const expiresAt = typeof raw.expiresAt === "string" ? new Date(raw.expiresAt) : null;
    const previous = context.previous.find((item) => item.id === id);
    const unchanged = previous?.expiresAt === raw.expiresAt;
    if (
      !expiresAt ||
      Number.isNaN(expiresAt.getTime()) ||
      (!unchanged && expiresAt.getTime() <= context.now.getTime()) ||
      expiresAt.getTime() > context.now.getTime() + standingDelegationMaxDays * dayMs
    )
      throw new Cp2Error(
        400,
        "standing_delegation_expiry_invalid",
        `A delegation must expire in the future, within ${standingDelegationMaxDays} days.`
      );
    const delegation: AgentStandingDelegation = {
      id,
      toolName,
      maxAmount: bound(raw.maxAmount, "Maximum amount"),
      maxQuantity: bound(raw.maxQuantity, "Maximum quantity"),
      expiresAt: expiresAt.toISOString(),
      grantedBy: context.actorId,
      grantedAt: context.now.toISOString()
    };
    // A grant whose terms did not change keeps its original grantor and time.
    if (
      previous &&
      previous.toolName === delegation.toolName &&
      previous.maxAmount === delegation.maxAmount &&
      previous.maxQuantity === delegation.maxQuantity &&
      previous.expiresAt === delegation.expiresAt
    ) {
      delegation.grantedBy = previous.grantedBy;
      delegation.grantedAt = previous.grantedAt;
    }
    return delegation;
  });
}

/**
 * The delegations a profile update saves, and the audit payload when they changed. An update whose
 * instruction policy does not mention `standingDelegations` keeps the stored grants (an unrelated
 * settings save never revokes them); an explicit `[]` revokes all.
 */
export function resolveProfileStandingDelegations(input: {
  requested: unknown;
  previous: readonly AgentStandingDelegation[];
  actorId: string;
  now: Date;
}): { saved: AgentStandingDelegation[]; auditPayload: Record<string, unknown> | null } {
  const requested = (input.requested as { standingDelegations?: unknown } | undefined)
    ?.standingDelegations;
  const saved =
    requested === undefined
      ? input.previous.map((item) => ({ ...item }))
      : normalizeStandingDelegations(requested, input);
  if (JSON.stringify(input.previous) === JSON.stringify(saved))
    return { saved, auditPayload: null };
  return {
    saved,
    auditPayload: {
      delegations: saved.map(({ id, toolName, maxAmount, maxQuantity, expiresAt }) => ({
        id,
        toolName,
        maxAmount,
        maxQuantity,
        expiresAt
      })),
      revoked: input.previous
        .filter((item) => !saved.some((next) => next.id === item.id))
        .map((item) => item.id)
    }
  };
}

function collect(value: unknown, keys: RegExp, out: number[], key = ""): void {
  if (typeof value === "number" && keys.test(key)) out.push(value);
  else if (typeof value === "string" && keys.test(key) && /^\d+(?:\.\d+)?$/.test(value.trim()))
    out.push(Number(value));
  else if (Array.isArray(value)) for (const item of value) collect(item, keys, out, key);
  else if (value && typeof value === "object")
    for (const [child, item] of Object.entries(value)) collect(item, keys, out, child);
}

/**
 * The active delegation that covers this exact call, or null. Every monetary field in the input
 * (any key ending in price, amount, total, cost, discount or balance) must be within `maxAmount`,
 * and every quantity within `maxQuantity`; a null limit means no limit on that dimension.
 */
export function coveringStandingDelegation(
  instructions: Pick<AgentInstructions, "standingDelegations">,
  toolName: RuntimeToolName,
  toolInput: Record<string, unknown>,
  now: Date
): AgentStandingDelegation | null {
  if (!delegableRuntimeTools.includes(toolName)) return null;
  const amounts: number[] = [];
  const quantities: number[] = [];
  collect(toolInput, amountKey, amounts);
  collect(toolInput, quantityKey, quantities);
  return (
    (instructions.standingDelegations ?? []).find(
      (delegation) =>
        delegation.toolName === toolName &&
        new Date(delegation.expiresAt).getTime() > now.getTime() &&
        (delegation.maxAmount === null || amounts.every((n) => n <= delegation.maxAmount!)) &&
        (delegation.maxQuantity === null || quantities.every((n) => n <= delegation.maxQuantity!))
    ) ?? null
  );
}

/**
 * True when a standing delegation may apply to this call: the tool is confirmation-gated, and the
 * call is not a live voice turn, a channel delegation, a portable skill, a regeneration, or bound
 * to a skill that asks for the owner's confirmation.
 *
 * The owner's `ownerApprovalRequiredFor` list does not block it: that list is owner policy in the
 * same profile (by default it names every gated tool), and a delegation is the owner's narrower,
 * later decision for one tool, within limits and until expiry. When the grant expires or is
 * revoked, the list applies again.
 */
export function intrinsicConfirmationOnly(input: {
  definition: { name: string; readOnly: boolean; requiresConfirmation: boolean };
  skillBinding?: { requiredConfirmationLevel: string } | undefined;
  channelDelegation?: unknown;
  portableSkill?: unknown;
  liveVoice?: boolean | undefined;
  regeneration?: boolean | undefined;
  plannedStep?: { ownerApproval?: true } | undefined;
}): boolean {
  return (
    input.definition.requiresConfirmation &&
    // A step of an owner-approves-every-write environment always waits for the owner.
    input.plannedStep?.ownerApproval !== true &&
    !input.definition.readOnly &&
    input.channelDelegation === undefined &&
    input.portableSkill === undefined &&
    input.liveVoice !== true &&
    input.regeneration !== true &&
    // The default binding mirrors the tool's own gate ("explicit" exactly when the tool needs
    // confirmation; agent-business-runtime.ts), so only an "owner" level is a stricter rule.
    input.skillBinding?.requiredConfirmationLevel !== "owner"
  );
}

/**
 * Why a confirmation-gated call waits for a person, for the reply and the plan. Called only when
 * the call needs confirmation, so it never explains an action that ran on its own.
 * `grantsCanApply` is `intrinsicConfirmationOnly(...)` for this call.
 */
export function runtimeApprovalReason(
  instructions: Pick<AgentInstructions, "standingDelegations">,
  toolName: RuntimeToolName,
  grantsCanApply: boolean,
  now: Date
): RuntimeApprovalReason {
  if (!delegableRuntimeTools.includes(toolName)) return { kind: "always_confirmed" };
  if (!grantsCanApply) return { kind: "this_conversation" };
  const grants = (instructions.standingDelegations ?? []).filter(
    (delegation) => delegation.toolName === toolName
  );
  if (grants.length === 0) return { kind: "no_standing_grant" };
  const live = grants.filter(
    (delegation) => new Date(delegation.expiresAt).getTime() > now.getTime()
  );
  if (live.length === 0)
    return {
      kind: "standing_grant_ended",
      endedAt: grants
        .map((delegation) => delegation.expiresAt)
        .sort()
        .at(-1)!
    };
  // Several grants for one tool: name the most generous, since the call was above even that.
  const widest = (value: number | null) => (value === null ? Infinity : value);
  const grant = [...live].sort(
    (left, right) =>
      widest(right.maxAmount) - widest(left.maxAmount) ||
      widest(right.maxQuantity) - widest(left.maxQuantity)
  )[0]!;
  return {
    kind: "over_standing_limit",
    maxAmount: grant.maxAmount,
    maxQuantity: grant.maxQuantity
  };
}

const limitNumber = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 2 });

/** One plain sentence for the owner's chat, any channel or a voice call. */
export function runtimeApprovalReasonSentence(reason: RuntimeApprovalReason): string {
  switch (reason.kind) {
    case "always_confirmed":
      return "This kind of action always needs a person to confirm.";
    case "this_conversation":
      return "Here I always check first, whatever I may do on my own elsewhere.";
    case "no_standing_grant":
      return "An owner or manager can let me do this without asking, in Agent settings.";
    case "standing_grant_ended":
      return `The permission to do this without asking ended on ${reason.endedAt.slice(0, 10)}.`;
    case "over_standing_limit": {
      const limits = [
        reason.maxAmount === null ? null : `an amount of ${limitNumber.format(reason.maxAmount)}`,
        reason.maxQuantity === null
          ? null
          : `a quantity of ${limitNumber.format(reason.maxQuantity)}`
      ].filter((item): item is string => item !== null);
      return `This is above the limit for doing it without asking (${limits.join(" and ")}).`;
    }
  }
}

/**
 * Records on a plan that waits for a person why it waits (`approvalReason`). `gate` is the same
 * input the planner gives `intrinsicConfirmationOnly`. A plan that runs on its own is left as is.
 */
export function explainApproval(
  plan: RuntimePlannedAction,
  instructions: Pick<AgentInstructions, "standingDelegations">,
  gate: Parameters<typeof intrinsicConfirmationOnly>[0],
  now: Date
): void {
  if (plan.status !== "needs_confirmation") return;
  plan.approvalReason = runtimeApprovalReason(
    instructions,
    plan.toolName,
    intrinsicConfirmationOnly(gate),
    now
  );
}
