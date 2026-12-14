import type { BusinessTask, BusinessTaskPlanStep } from "@grogoni/tool-core";
import { Cp2Error } from "../../cp2-error.js";
import { businessRecordsEnvironment } from "./business-records-environment.js";

/**
 * Step references in Business Records plans. A field that takes an existing record's id may
 * instead hold "@step:<id>": the record an earlier step of the same task created. The compiled
 * task keeps the reference; every stage that needs the step's real input (proposal, approval,
 * reconciliation, verification) resolves it the same way, from the verified record of that step.
 */
const referencePattern = /^@step:([a-z][a-z0-9_-]{0,63})$/u;

/** What each referable field must point at: the capability that creates that kind of record. */
const referableFields: Record<
  string,
  { field: "customerId" | "supplierId" | "productId"; creates: string; item?: true }[]
> = {
  "invoice.draft": [
    { field: "customerId", creates: "customer.create" },
    { field: "productId", creates: "product.create", item: true }
  ],
  "sale.record": [
    { field: "customerId", creates: "customer.create" },
    { field: "productId", creates: "product.create", item: true }
  ],
  "purchase.record": [
    { field: "supplierId", creates: "supplier.create" },
    { field: "productId", creates: "product.create" }
  ]
};

export function stepReferenceTarget(value: unknown): string | null {
  return typeof value === "string" ? (referencePattern.exec(value)?.[1] ?? null) : null;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Every reference a step's input makes, with the capability its target must have. */
export function stepReferences(
  capability: string,
  input: Record<string, unknown>
): { stepId: string; creates: string }[] {
  const found: { stepId: string; creates: string }[] = [];
  for (const rule of referableFields[capability] ?? []) {
    const values = rule.item
      ? (Array.isArray(input.items) ? input.items : []).map((item) =>
          record(item) ? item[rule.field] : undefined
        )
      : [input[rule.field]];
    for (const value of values) {
      const stepId = stepReferenceTarget(value);
      if (stepId) found.push({ stepId, creates: rule.creates });
    }
  }
  return found;
}

/** A reference anywhere the rules above do not allow, e.g. in a name or a price. */
function hasStrayReference(capability: string, input: Record<string, unknown>): boolean {
  const allowed = stepReferences(capability, input).length;
  let total = 0;
  const walk = (value: unknown): void => {
    if (
      stepReferenceTarget(value) !== null ||
      (typeof value === "string" && value.startsWith("@step:"))
    )
      total += 1;
    else if (Array.isArray(value)) value.forEach(walk);
    else if (record(value)) Object.values(value).forEach(walk);
  };
  walk(input);
  return total !== allowed;
}

/**
 * Problems with a plan's references, for the owner. Each target must be an earlier step that
 * creates the right kind of record, and a declared dependency (so it is verified before use).
 */
export function referenceProblems(
  steps: readonly Pick<BusinessTaskPlanStep, "id" | "capability" | "input" | "dependencies">[]
): string[] {
  const problems: string[] = [];
  for (const [index, step] of steps.entries()) {
    if (hasStrayReference(step.capability, step.input))
      problems.push(`step ${step.id} refers to another step in a field that cannot hold a record`);
    for (const reference of stepReferences(step.capability, step.input)) {
      const target = steps.slice(0, index).find((candidate) => candidate.id === reference.stepId);
      if (!target || target.capability !== reference.creates)
        problems.push(`step ${step.id} refers to a record no earlier step creates`);
      else if (!step.dependencies.includes(target.id))
        problems.push(`step ${step.id} must wait for step ${target.id}`);
    }
  }
  return [...new Set(problems)];
}

/** Replaces each reference with the id of the record its step created. Pure. */
export function resolveStepInput(
  step: Pick<BusinessTaskPlanStep, "id" | "capability" | "input">,
  createdIds: ReadonlyMap<string, string>
): Record<string, unknown> {
  const resolve = (value: unknown) => {
    const stepId = stepReferenceTarget(value);
    if (stepId === null) return value;
    const id = createdIds.get(stepId);
    if (id === undefined)
      throw new Cp2Error(
        409,
        "business_task_reference_unresolved",
        `Step ${step.id} needs the verified record of step ${stepId}.`
      );
    return id;
  };
  const input = structuredClone(step.input);
  for (const rule of referableFields[step.capability] ?? []) {
    if (rule.item && Array.isArray(input.items))
      input.items = input.items.map((item) =>
        record(item) ? { ...item, [rule.field]: resolve(item[rule.field]) } : item
      );
    else if (!rule.item && rule.field in input) input[rule.field] = resolve(input[rule.field]);
  }
  return input;
}

type Query = <R>(sql: string, values: unknown[]) => Promise<{ rows: R[] }>;

/**
 * The input a step actually runs with. Unchanged outside Business Records tasks and for steps
 * without references. Otherwise each referenced step must be recorded, independently verified
 * (latest report PASSED and claim-eligible for the same turn), and must have returned a record id.
 */
export async function effectiveStepInput(
  query: Query,
  task: Pick<BusinessTask, "id" | "businessId" | "actorId" | "environmentId" | "plan">,
  step: Pick<BusinessTaskPlanStep, "id" | "capability" | "input" | "dependencies">
): Promise<Record<string, unknown>> {
  if (task.environmentId !== businessRecordsEnvironment.id) return step.input;
  const references = stepReferences(step.capability, step.input);
  if (references.length === 0) return step.input;
  const problems = referenceProblems(
    task.plan.slice(0, task.plan.findIndex((candidate) => candidate.id === step.id) + 1)
  );
  if (problems.length > 0)
    throw new Cp2Error(409, "business_task_reference_invalid", problems.join("; "));
  const targets = [...new Set(references.map((reference) => reference.stepId))];
  const rows = (
    await query<{ step_id: string; record_id: string | null }>(
      `select s.step_id, r.record->'toolResult'->>'id' as record_id
       from business_environment_task_steps s
       join lateral (
         select v.status,v.claim_eligible,v.runtime_turn_id from business_environment_task_verifications v
         where v.business_id=s.business_id and v.task_id=s.task_id and v.step_id=s.step_id
           and v.actor_id=s.actor_id
         order by v.evidence_sequence desc limit 1
       ) latest on true
       join cp2_runtime_turns r on r.business_id=s.business_id and r.entity_id=s.runtime_turn_id
       where s.business_id=$1 and s.task_id=$2 and s.actor_id=$3 and s.step_id=any($4::text[])
         and s.status='VERIFYING' and latest.status='PASSED' and latest.claim_eligible
         and latest.runtime_turn_id=s.runtime_turn_id`,
      [task.businessId, task.id, task.actorId, targets]
    )
  ).rows;
  const createdIds = new Map(
    rows.flatMap((row) =>
      typeof row.record_id === "string" && row.record_id.length > 0 && row.record_id.length <= 200
        ? [[row.step_id, row.record_id] as const]
        : []
    )
  );
  return resolveStepInput(step, createdIds);
}
