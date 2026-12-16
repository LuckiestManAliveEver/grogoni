import type { Pool } from "pg";
import type { BusinessExecutionTaskView } from "@grogoni/shared-types";
import type { BusinessTask } from "@grogoni/tool-core";
import type { Cp2Store } from "../../store.js";
import { Cp2Error } from "../../cp2-error.js";
import { createPostgresBusinessTaskStore } from "./business-task-store.js";
import {
  createPostgresBusinessTaskStepStore,
  type BusinessTaskStepRecord
} from "./business-task-step-store.js";
import type { createPostgresBusinessEnvironmentStore } from "./business-environment-store.js";
import {
  createPostgresBusinessTaskVerifier,
  type BusinessTaskVerificationReport
} from "./business-task-verification.js";
import { createPostgresBusinessTaskReconciler } from "./business-task-reconciliation.js";
import { executeBusinessTaskRootStep } from "./business-task-execution.js";
import { createHash } from "node:crypto";
import {
  businessRecordsEnvironment,
  businessRecordsManifest
} from "./business-records-environment.js";
import { effectiveStepInput } from "./business-records-references.js";
import {
  businessRecordsPlannerInstructions,
  businessRecordsPlannerMessage,
  looksLikeBusinessRecordsRequest,
  parseBusinessRecordsPlan,
  type PlannerRecords
} from "./business-records-planner.js";
import { stableUuid } from "./shared.js";

type Actor = { sessionId: string | null; businessId: string };
type Native = <T>(work: (pool: Pool) => Promise<T>) => Promise<T>;
type Environments = (
  pool: Pool,
  taskId: string
) => ReturnType<typeof createPostgresBusinessEnvironmentStore>;

const stepLabels: Record<string, string> = {
  "product.create": "Add a product",
  "customer.create": "Add a customer",
  "supplier.create": "Add a supplier",
  "invoice.draft": "Draft an invoice",
  "sale.record": "Record a sale",
  "purchase.record": "Record a purchase",
  "product.update": "Edit a product",
  "customer.update": "Edit a customer",
  "supplier.update": "Edit a supplier"
};

function pinnedManifest(task: BusinessTask) {
  const manifest = businessRecordsManifest(task);
  if (!manifest)
    throw new Cp2Error(
      409,
      "business_task_environment_mismatch",
      "Pinned environment is unavailable."
    );
  return manifest;
}

export function isBusinessRecordsTask(task: Pick<BusinessTask, "environmentId">): boolean {
  return task.environmentId === businessRecordsEnvironment.id;
}

/**
 * Runs a Business Records task (business-records-environment.ts). Steps run in plan order, each
 * through createRuntimeTurn; every step stops at AWAITING_APPROVAL until the shop owner confirms
 * that exact action in the task conversation. The next drive reconciles the committed, approved
 * turn, verifies the record independently, then moves on. Nothing is replayed on uncertainty, and
 * only the shop owner can drive or inspect these tasks.
 */
export function createBusinessRecordsTaskDriver(input: {
  runtime: Cp2Store;
  native: Native;
  commitRuntime: () => Promise<void>;
  environments: Environments;
}) {
  const { runtime, native, commitRuntime, environments } = input;
  const authorize = (value: Parameters<Cp2Store["authorizeBusinessPermission"]>[0]) =>
    runtime.authorizeBusinessPermission(value);
  const tasks = (pool: Pool) => createPostgresBusinessTaskStore(pool, authorize);
  const steps = (pool: Pool) => createPostgresBusinessTaskStepStore(pool, authorize);

  function requireOwner(actor: Actor) {
    const { role } = authorize({ ...actor, permission: "business:read" });
    if (role !== "owner")
      throw new Cp2Error(
        403,
        "business_records_owner_required",
        "Only the shop owner can run or review Business Records tasks."
      );
  }

  async function latestReports(actor: Actor, task: BusinessTask) {
    return native(async (pool) =>
      (
        await pool.query<{
          report: BusinessTaskVerificationReport;
          claim_eligible: boolean;
          status: string;
          runtime_turn_id: string;
        }>(
          `select distinct on(step_id) report,claim_eligible,status,runtime_turn_id
           from business_environment_task_verifications
           where business_id=$1 and task_id=$2 and actor_id=$3 order by step_id,evidence_sequence desc`,
          [actor.businessId, task.id, task.actorId]
        )
      ).rows.map((row) => ({
        ...row.report,
        claimEligible: row.claim_eligible,
        nativeStatus: row.status,
        nativeTurnId: row.runtime_turn_id
      }))
    );
  }

  function stepVerified(
    planned: BusinessTask["plan"][number],
    entry: BusinessTaskStepRecord | undefined,
    report: Awaited<ReturnType<typeof latestReports>>[number] | undefined
  ): boolean {
    return (
      entry?.status === "VERIFYING" &&
      report?.status === "PASSED" &&
      report.claimEligible &&
      report.nativeStatus === "PASSED" &&
      report.nativeTurnId === entry.runtime_turn_id &&
      report.runtimeTurnId === entry.runtime_turn_id &&
      report.policyId === planned.verificationPolicyId &&
      ["STRUCTURAL", "AUTHORIZATION", "CONSTRAINT", "EXECUTION", "PERSISTENCE", "OUTCOME"].every(
        (category) =>
          report.checks.filter((check) => check.category === category && check.status === "PASSED")
            .length === 1
      )
    );
  }

  async function verify(actor: Actor, taskId: string, stepId: string) {
    return native((pool) =>
      createPostgresBusinessTaskVerifier(pool, authorize).verify({ ...actor, taskId, stepId })
    );
  }

  /** Advances as far as approvals and verification allow; returns when it must wait. */
  async function drive(actor: Actor, task: BusinessTask): Promise<void> {
    requireOwner(actor);
    // The owner's approval runs in its own request; make sure that turn is durable before
    // reconciliation looks for it.
    await commitRuntime();
    let environment = await native((pool) => environments(pool, task.id).get(actor, task.id));
    if (!environment)
      environment = await native((pool) => environments(pool, task.id).create(actor, task.id));
    if (environment.instance.status === "CREATED")
      environment = await native((pool) =>
        environments(pool, task.id).transition(actor, task.id, environment!.revision, "READY")
      );
    if (environment.instance.status === "READY")
      environment = await native((pool) =>
        environments(pool, task.id).transition(actor, task.id, environment!.revision, "RUNNING")
      );
    if (environment.instance.status !== "RUNNING") return;

    for (const planned of task.plan) {
      const journal = await native((pool) => steps(pool).list(actor, task.id));
      let entry = journal.find((candidate) => candidate.step_id === planned.id);
      const reports = await latestReports(actor, task);
      if (
        stepVerified(
          planned,
          entry,
          reports.find((report) => report.stepId === planned.id)
        )
      )
        continue;
      if (entry === undefined) {
        entry = await executeBusinessTaskRootStep({
          ...actor,
          taskId: task.id,
          stepId: planned.id,
          expectedEnvironmentRevision: environment.revision,
          // The version the task was planned under, so a newer version never changes its rules.
          manifest: pinnedManifest(task),
          tasks: { get: (...args) => native((pool) => tasks(pool).get(...args)) },
          steps: {
            claim: (...args) => native((pool) => steps(pool).claim(...args)),
            record: (...args) => native((pool) => steps(pool).record(...args))
          },
          environments: {
            get: (...args) => native((pool) => environments(pool, task.id).get(...args))
          },
          runtime,
          commitRuntime,
          resolveInput: (current, step) =>
            native((pool) =>
              effectiveStepInput((sql, values) => pool.query(sql, values) as never, current, step)
            )
        });
      } else if (["RUNNING", "AWAITING_APPROVAL", "INCONCLUSIVE"].includes(entry.status)) {
        // Advances only if the owner's approved turn is committed; otherwise it keeps waiting.
        entry = (
          await native((pool) =>
            createPostgresBusinessTaskReconciler(pool, authorize).reconcile(
              actor,
              task.id,
              planned.id,
              environment!.revision
            )
          )
        ).step;
      }
      if (entry.status !== "VERIFYING") return;
      const report = await verify(actor, task.id, planned.id);
      if (report.status !== "PASSED") return;
    }

    environment = await native((pool) => environments(pool, task.id).get(actor, task.id));
    if (environment?.instance.status === "RUNNING")
      environment = await native((pool) =>
        environments(pool, task.id).transition(actor, task.id, environment!.revision, "VERIFYING")
      );
    if (environment?.instance.status === "VERIFYING")
      await native((pool) =>
        environments(pool, task.id).transition(actor, task.id, environment!.revision, "COMPLETED")
      );
  }

  async function inspect(actor: Actor, task: BusinessTask): Promise<BusinessExecutionTaskView> {
    requireOwner(actor);
    const environment = await native((pool) => environments(pool, task.id).get(actor, task.id));
    const journal = await native((pool) => steps(pool).list(actor, task.id));
    const reports = await latestReports(actor, task);
    const allVerified = task.plan.every((planned) =>
      stepVerified(
        planned,
        journal.find((entry) => entry.step_id === planned.id),
        reports.find((report) => report.stepId === planned.id)
      )
    );
    const verificationStatus = reports.some((report) => report.status === "FAILED")
      ? "FAILED"
      : allVerified
        ? "PASSED"
        : reports.length
          ? "INCONCLUSIVE"
          : "NOT_VERIFIED";
    const stored = environment?.instance.status ?? "CREATED";
    const underlying =
      environment &&
      Date.parse(environment.expiresAt) <= Date.now() &&
      !["COMPLETED", "FAILED", "CANCELLED", "EXPIRED"].includes(stored)
        ? "EXPIRED"
        : stored;
    const failed =
      verificationStatus === "FAILED" || journal.some((entry) => entry.status === "FAILED");
    const awaiting = journal.some((entry) => entry.status === "AWAITING_APPROVAL");
    const pendingApproval = awaiting ? await pendingApprovalOf(actor, task, journal) : null;
    const status = ["CANCELLED", "EXPIRED", "SUSPENDED"].includes(underlying)
      ? underlying
      : failed || (underlying === "COMPLETED" && !allVerified)
        ? "INCOMPLETE"
        : awaiting
          ? "AWAITING_APPROVAL"
          : underlying;
    return {
      taskId: task.id,
      businessId: actor.businessId,
      environmentName: businessRecordsEnvironment.name,
      objective: task.objective,
      status: status as BusinessExecutionTaskView["status"],
      revision: environment?.revision ?? 0,
      verificationStatus,
      budgetMinor: task.constraints.budgetMinor,
      currency: task.constraints.currency,
      horizonDays: task.constraints.horizonDays,
      issues: [],
      reason: failed
        ? "The task is incomplete. A step failed or could not be verified; nothing uncertain was replayed."
        : awaiting
          ? "Waiting for the owner to approve the next step in the task conversation."
          : underlying === "COMPLETED"
            ? "Every record was approved by the owner and verified."
            : null,
      steps: task.plan.map((planned) => ({
        id: planned.id,
        label: stepLabels[planned.capability] ?? planned.capability,
        status: journal.find((entry) => entry.step_id === planned.id)?.status ?? "NOT_STARTED"
      })),
      orders: [],
      evaluation: null,
      experienceRetained: null,
      pendingApproval
    };
  }

  /**
   * The approval a waiting step needs, for the owner's task card: the proposed turn's token,
   * only while that exact approval is still pending and unexpired.
   */
  async function pendingApprovalOf(
    actor: Actor,
    task: BusinessTask,
    journal: BusinessTaskStepRecord[]
  ): Promise<NonNullable<BusinessExecutionTaskView["pendingApproval"]> | null> {
    const entry = journal.find((candidate) => candidate.status === "AWAITING_APPROVAL");
    const planned = task.plan.find((step) => step.id === entry?.step_id);
    if (!entry?.runtime_turn_id || !planned) return null;
    const turn = (
      await native((pool) =>
        pool.query<{ session_id: string | null; token: string | null }>(
          `select record->>'sessionId' as session_id,record->'plan'->>'confirmationToken' as token
           from cp2_runtime_turns where business_id=$1 and entity_id=$2
             and record->>'status'='needs_confirmation' limit 1`,
          [actor.businessId, entry.runtime_turn_id]
        )
      )
    ).rows[0];
    if (!turn?.session_id || !turn.token) return null;
    const open = await native((pool) =>
      pool.query(
        `select 1 from business_runtime_approvals where token_hash=$1 and business_id=$2
           and actor_id=$3 and conversation_id=$4 and status='PENDING' and expires_at>now()`,
        [
          createHash("sha256").update(turn.token!).digest("hex"),
          actor.businessId,
          task.actorId,
          task.id
        ]
      )
    );
    if (open.rows.length !== 1) return null;
    return {
      stepId: planned.id,
      label: stepLabels[planned.capability] ?? planned.capability,
      detail: planned.expectedOutput,
      runtimeSessionId: turn.session_id,
      conversationId: task.id,
      confirmationToken: turn.token
    };
  }

  async function control(
    actor: Actor,
    task: BusinessTask,
    revision: number,
    command: "SUSPEND" | "RESUME" | "CANCEL"
  ): Promise<BusinessExecutionTaskView> {
    requireOwner(actor);
    const current = await native((pool) => environments(pool, task.id).get(actor, task.id));
    if (!Number.isSafeInteger(revision) || revision !== (current?.revision ?? 0))
      throw new Cp2Error(409, "business_environment_conflict", "Environment revision is stale.");
    if (
      command === "RESUME" &&
      (!current || ["CREATED", "READY", "RUNNING"].includes(current.instance.status))
    ) {
      await drive(actor, task);
      return inspect(actor, task);
    }
    const next =
      command === "SUSPEND"
        ? "SUSPENDED"
        : command === "CANCEL"
          ? "CANCELLED"
          : (current?.instance.suspendedFrom ?? "RUNNING");
    await native((pool) => environments(pool, task.id).transition(actor, task.id, revision, next));
    if (command === "RESUME") await drive(actor, task);
    return inspect(actor, task);
  }

  function plannerRecords(actor: Actor): PlannerRecords {
    const cap = <T>(items: T[]) => items.slice(0, 200);
    return {
      products: cap(runtime.listProducts(actor)).map(({ id, name, unit }) => ({ id, name, unit })),
      customers: cap(runtime.listCustomers(actor)).map(({ id, name }) => ({ id, name })),
      suppliers: cap(runtime.listSuppliers(actor)).map(({ id, name }) => ({ id, name }))
    };
  }

  /**
   * A chat message asking for several business records becomes a task the agent drafts and the
   * owner approves step by step. Null leaves the message to ordinary chat: it does not ask for
   * several records, or the sender is not the shop owner (chat still confirms each action).
   */
  async function handle(
    input: Actor & { conversationId: string; messageId: string; text: string }
  ): Promise<{ text: string; taskId: string | null } | null> {
    if (!looksLikeBusinessRecordsRequest(input.text)) return null;
    const { userId, role } = authorize({ ...input, permission: "business:read" });
    if (role !== "owner") return null;
    const parent = runtime.getConversation({
      sessionId: input.sessionId,
      conversationId: input.conversationId
    }).conversation;
    if (parent.activeShopId !== input.businessId) return null;
    const taskId = stableUuid(`records-task:${input.businessId}:${userId}:${input.messageId}`);
    let task = await native((pool) => tasks(pool).get(input, taskId));
    let summary: string[] = task?.plan.map((step) => step.expectedOutput) ?? [];
    if (!task) {
      const effective = await runtime.getEffectiveRuntime({
        ...input,
        conversationId: input.conversationId
      });
      if (!effective.binding)
        return {
          text: "I can't plan that right now because the agent runtime is unavailable. Nothing was added.",
          taskId: null
        };
      const records = plannerRecords(input);
      const plan = parseBusinessRecordsPlan(
        await runtime.draftWithShopAgentModel({
          sessionId: input.sessionId,
          businessId: input.businessId,
          instructions: businessRecordsPlannerInstructions(),
          message: businessRecordsPlannerMessage(input.text, records),
          allowedTools: [...businessRecordsEnvironment.capabilities]
        }),
        records
      );
      if (plan.kind === "CLARIFY") return { text: plan.message, taskId: null };
      runtime.createConversation({
        sessionId: input.sessionId,
        kind: "personal",
        activeShopId: input.businessId,
        taskConversationId: taskId,
        taskParentConversationId: input.conversationId,
        title: "Business records",
        runtimeBindingId: effective.binding.id
      });
      // Scoped by the task, not the parent chat (see inventory-task-controller.ts).
      runtime.createRuntimeSession({
        sessionId: input.sessionId,
        businessId: input.businessId,
        idempotencyKey: `business-task:${taskId}`
      });
      await commitRuntime();
      try {
        task = await native((pool) =>
          tasks(pool).create(input, businessRecordsEnvironment, {
            taskId,
            objective: input.text,
            constraints: { budgetMinor: null, currency: null, horizonDays: null },
            executionMode: "LIVE",
            steps: plan.steps
          })
        );
      } catch (error) {
        if (error instanceof Cp2Error && [401, 403].includes(error.statusCode)) throw error;
        return {
          text: "Some of those details don't fit the records I can create. Tell me each record with its name and details, and I'll try again.",
          taskId: null
        };
      }
      summary = plan.summary;
    }
    const steps = summary.map((line, index) => `${index + 1}. ${line}`).join("\n");
    try {
      await drive(input, task);
    } catch (error) {
      if (error instanceof Cp2Error && [401, 403].includes(error.statusCode)) throw error;
      return {
        text: `I planned these records:\n${steps}\nThe task stopped before the first step. Its state is on the card; nothing uncertain was repeated.`,
        taskId
      };
    }
    return {
      text: `I planned these records:\n${steps}\nNothing is added until you approve it. Approve each step on the card below.`,
      taskId
    };
  }

  return { drive, inspect, control, handle };
}
