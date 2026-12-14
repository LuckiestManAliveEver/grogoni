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
import { businessRecordsEnvironment } from "./business-records-environment.js";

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
  "purchase.record": "Record a purchase"
};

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
          manifest: businessRecordsEnvironment,
          tasks: { get: (...args) => native((pool) => tasks(pool).get(...args)) },
          steps: {
            claim: (...args) => native((pool) => steps(pool).claim(...args)),
            record: (...args) => native((pool) => steps(pool).record(...args))
          },
          environments: {
            get: (...args) => native((pool) => environments(pool, task.id).get(...args))
          },
          runtime,
          commitRuntime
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
      experienceRetained: null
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

  return { drive, inspect, control };
}
