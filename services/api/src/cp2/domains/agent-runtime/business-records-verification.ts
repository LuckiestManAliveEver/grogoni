import type { PoolClient } from "pg";
import type { BusinessTask, BusinessTaskPlanStep } from "@grogoni/tool-core";
import type { RuntimeTurnSummary } from "@grogoni/shared-types";
import { canonicalJson } from "../model-templates/manifest.js";
import { stableUuid } from "./shared.js";
import { normalizeContactRecordInput, normalizeProductInput } from "@grogoni/business-core";
import {
  businessRecordEdits,
  businessRecordTables,
  isBusinessRecordCapability,
  isBusinessRecordEdit,
  type BusinessRecordEdit
} from "./business-records-environment.js";

type Status = "PASSED" | "FAILED" | "INCONCLUSIVE";

/**
 * Independent evidence for one step of the Business Records environment, read inside the
 * verifier's transaction. CONSTRAINT: the shop owner approved this exact action and is still the
 * owner. PERSISTENCE and OUTCOME: the record the tool returned is committed for this business; for
 * an edit, it is the record the owner approved (by id) and holds every detail the edit asked for.
 */
export async function verifyBusinessRecordStep(
  client: PoolClient,
  task: BusinessTask,
  step: BusinessTaskPlanStep,
  turn: RuntimeTurnSummary | null,
  actorRole: string | null
): Promise<{
  constraints: Status;
  persisted: boolean;
  outcome: boolean;
  evidenceRefs: string[];
  state: Record<string, unknown>;
}> {
  if (!isBusinessRecordCapability(step.capability))
    return {
      constraints: "INCONCLUSIVE",
      persisted: false,
      outcome: false,
      evidenceRefs: [],
      state: { supported: false }
    };
  const actionId = stableUuid(step.idempotencyKey);
  const approvals = (
    await client.query<{ token_hash: string }>(
      `select token_hash from business_runtime_approvals
       where business_id=$1 and actor_id=$2 and conversation_id=$3 and status='CLAIMED'
         and claimed_at is not null and claimed_at<expires_at
         and action->>'id'=$4 and action->>'toolName'=$5 and action->'input'=$6::jsonb
       order by token_hash limit 2`,
      [
        task.businessId,
        task.actorId,
        task.id,
        actionId,
        step.capability,
        JSON.stringify(step.input)
      ]
    )
  ).rows;
  const approved =
    approvals.length === 1 &&
    turn?.verification?.confirmationSatisfied === true &&
    step.requiresApproval;
  const owner = actorRole === "owner";
  const executed = turn?.status === "completed";
  const result = turn?.toolResult as { id?: unknown; businessId?: unknown } | null | undefined;
  const id = typeof result?.id === "string" && result.id.length <= 200 ? result.id : null;
  // An edit that changed some other record than the one the owner approved wrote without approval.
  const otherRecord =
    isBusinessRecordEdit(step.capability) &&
    executed &&
    id !== step.input[businessRecordEdits[step.capability].idField];
  // A write that ran without the owner's approval is a violation, not merely unproven.
  const constraints: Status =
    approved && owner && !otherRecord ? "PASSED" : executed || !owner ? "FAILED" : "INCONCLUSIVE";

  const table = businessRecordTables[step.capability];
  const stored =
    id === null
      ? undefined
      : (
          await client.query<{ record: Record<string, unknown> }>(
            // Table names come only from the fixed businessRecordTables map, never from input.
            `select record from ${table} where business_id=$1 and entity_id=$2 limit 1`,
            [task.businessId, id]
          )
        ).rows[0]?.record;
  const persisted =
    stored !== undefined && stored.id === id && stored.businessId === task.businessId;
  const edit = isBusinessRecordEdit(step.capability)
    ? editApplied(step.capability, step.input, id, stored)
    : null;
  const outcome = persisted && result?.businessId === task.businessId && edit !== false;
  return {
    constraints,
    persisted,
    outcome,
    evidenceRefs: [
      ...(approvals.length === 1 ? [`approval:${approvals[0]!.token_hash}`] : []),
      ...(id === null ? [] : [`record:${table}:${id}`])
    ],
    state: {
      supported: true,
      approvals: approvals.length,
      actorRole,
      record: stored === undefined ? null : canonicalJson(stored),
      ...(edit === null ? {} : { editApplied: edit })
    }
  };
}

/**
 * Whether an edit changed the record the owner approved, and that record now holds each detail
 * the edit asked for, normalized as the domain stores it (trimmed text, lower-case email, money
 * rounded). A detail the edit did not mention is not checked: the edit left it alone.
 */
function editApplied(
  capability: BusinessRecordEdit,
  input: Record<string, unknown>,
  id: string | null,
  stored: Record<string, unknown> | undefined
): boolean {
  const { idField, fields } = businessRecordEdits[capability];
  if (stored === undefined || id === null || input[idField] !== id) return false;
  const requested = fields.filter((field) => input[field] !== undefined);
  if (requested.length === 0) return false;
  const text = (field: string) =>
    typeof input[field] === "string" ? (input[field] as string) : undefined;
  const number = (field: string) =>
    typeof input[field] === "number" ? (input[field] as number) : undefined;
  const expected: Record<string, unknown> =
    capability === "product.update"
      ? {
          ...normalizeProductInput({
            name: text("name") ?? "",
            unit: text("unit") ?? "",
            quantity: number("quantity") ?? 0,
            buyingPrice: number("buyingPrice") ?? null,
            sellingPrice: number("sellingPrice") ?? null
          })
        }
      : {
          ...normalizeContactRecordInput({
            name: text("name") ?? "",
            phone: text("phone") ?? null,
            email: text("email") ?? null,
            notes: text("notes") ?? null
          })
        };
  return requested.every(
    (field) => expected[field] !== undefined && stored[field] === expected[field]
  );
}
