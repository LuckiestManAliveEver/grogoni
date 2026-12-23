import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BusinessEnvironmentManifest, BusinessTaskStepProposal } from "@grogoni/tool-core";
import { createPostgresBusinessTaskStore } from "./business-task-store.js";
import { createPostgresBusinessTaskStepStore } from "./business-task-step-store.js";
import { createPostgresBusinessTaskVerifier } from "./business-task-verification.js";
import { createPostgresBusinessEnvironmentStore } from "./business-environment-store.js";
import {
  businessRecordsEnvironment,
  businessRecordsEnvironmentV1
} from "./business-records-environment.js";
import { stableUuid } from "./shared.js";

const url = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
describe.skipIf(!url)("Business Records verification: owner-approved edits", () => {
  const schema = `records_edit_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: url ?? "" });
  const pool = new Pool({ connectionString: url ?? "", options: `-c search_path=${schema}` });
  const actor = { sessionId: "owner", businessId: "business" };
  const authorize = ({ sessionId }: { sessionId: string | null }) => {
    if (!sessionId) throw new Error("unauthorized");
    return { userId: sessionId, role: "owner" };
  };
  const tasks = createPostgresBusinessTaskStore(pool, authorize);
  const steps = createPostgresBusinessTaskStepStore(pool, authorize);
  const verifier = createPostgresBusinessTaskVerifier(pool, authorize);
  const request = { ...actor, taskId: "task", stepId: "edit" };
  const edit: BusinessTaskStepProposal = {
    id: "edit",
    capability: "supplier.update",
    input: {
      supplierId: "supplier-1",
      supplierName: "Mama Njeri",
      email: " Njeri@Example.com ",
      phone: "0711000000"
    },
    dependencies: [],
    expectedOutput: "Change supplier Mama Njeri"
  };
  const edited = {
    id: "supplier-1",
    businessId: "business",
    name: "Mama Njeri",
    phone: "0711000000",
    email: "njeri@example.com",
    notes: null
  };

  /** A task with one step that ran with the owner's claimed approval and is now verifying. */
  async function ran(
    manifest: BusinessEnvironmentManifest,
    step: BusinessTaskStepProposal,
    toolResult: Record<string, unknown>
  ) {
    const task = await tasks.create(actor, manifest, {
      taskId: "task",
      objective: "Fix supplier contact",
      executionMode: "LIVE",
      constraints: { budgetMinor: null, currency: null, horizonDays: null },
      steps: [step]
    });
    const action = {
      id: stableUuid(task.plan[0]!.idempotencyKey),
      toolName: step.capability,
      input: step.input
    };
    await pool.query(
      `insert into business_runtime_approvals
        (token_hash,business_id,actor_id,runtime_session_id,conversation_id,intent,action,expires_at,status,claimed_at)
       values ($1,'business','owner','session','task','records',$2::jsonb,now()+interval '1 hour','CLAIMED',now())`,
      ["b".repeat(64), JSON.stringify(action)]
    );
    await pool.query("insert into cp2_runtime_turns values ('turn','business',$1::jsonb)", [
      JSON.stringify({
        id: "turn",
        sessionId: "session",
        businessId: "business",
        actorId: "owner",
        status: "completed",
        verification: { ok: true, roleAllowed: true, confirmationSatisfied: true },
        plan: action,
        toolResult
      })
    ]);
    const environments = createPostgresBusinessEnvironmentStore(pool, authorize, () => ({
      agentId: "agent",
      runtimeInstanceId: "runtime",
      runtimeSessionId: "session"
    }));
    await environments.create(actor, task.id);
    await environments.transition(actor, task.id, 0, "READY");
    await environments.transition(actor, task.id, 1, "RUNNING");
    const claim = await steps.claim(actor, task.id, step.id, 2);
    await steps.record(actor, task.id, step.id, claim.claim_id, {
      status: "VERIFYING",
      runtimeTurnId: "turn",
      observation: {}
    });
  }
  const store = (record: Record<string, unknown>) =>
    pool.query("insert into cp2_suppliers values ($1,'business',$2::jsonb)", [
      record.id,
      JSON.stringify(record)
    ]);
  const check = (
    report: Awaited<ReturnType<typeof verifier.verify>>,
    category: "CONSTRAINT" | "PERSISTENCE" | "OUTCOME"
  ) => report.checks.find((entry) => entry.category === category)?.status;

  beforeAll(async () => {
    await admin.query(`create schema ${schema}`);
    for (const name of [
      "113_business_tasks.sql",
      "114_business_task_steps.sql",
      "115_runtime_approvals.sql",
      "117_business_task_verifications.sql",
      "118_task_verification_sequence.sql",
      "119_business_environment_instances.sql",
      "121_runtime_approval_rejection.sql"
    ]) {
      await pool.query(
        await readFile(
          new URL(`../../../../../../infra/db/migrations/${name}`, import.meta.url),
          "utf8"
        )
      );
    }
    for (const table of ["cp2_products", "cp2_suppliers", "cp2_runtime_turns"])
      await pool.query(
        `create table ${table} (entity_id text primary key,business_id text,record jsonb not null)`
      );
  });
  beforeEach(async () => {
    await pool.query(
      "truncate business_environment_instances,business_environment_task_verifications,business_environment_task_steps,business_environment_tasks,business_runtime_approvals,cp2_suppliers,cp2_runtime_turns"
    );
  });
  afterAll(async () => {
    await pool.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  });

  it("passes when the approved record holds every requested detail, as the shop stores it", async () => {
    await ran(businessRecordsEnvironment, edit, edited);
    await store(edited);
    const report = await verifier.verify(request);
    expect(report.status).toBe("PASSED");
    expect(report.checks.every((entry) => entry.status === "PASSED")).toBe(true);
    expect(report.checks[0]!.evidenceRefs).toEqual(
      expect.arrayContaining(["record:cp2_suppliers:supplier-1"])
    );
  });

  it("fails when the edit changed a different record than the owner approved", async () => {
    const other = { ...edited, id: "supplier-2", name: "Mama Njeri Jr" };
    await ran(businessRecordsEnvironment, edit, other);
    await store(edited);
    await store(other);
    const report = await verifier.verify(request);
    expect(report.status).toBe("FAILED");
    expect(check(report, "CONSTRAINT")).toBe("FAILED");
    expect(check(report, "OUTCOME")).toBe("INCONCLUSIVE");
  });

  it("never proves an edit whose committed record does not hold a requested detail", async () => {
    await ran(businessRecordsEnvironment, edit, edited);
    // Someone may have changed it again since: unproven, so the step never completes the task.
    await store({ ...edited, email: "old@example.com" });
    const report = await verifier.verify(request);
    expect(report.status).toBe("INCONCLUSIVE");
    expect(check(report, "PERSISTENCE")).toBe("PASSED");
    expect(check(report, "OUTCOME")).toBe("INCONCLUSIVE");
  });

  it("keeps verifying tasks pinned to the first, create-only version", async () => {
    expect(businessRecordsEnvironmentV1.capabilities).not.toContain("supplier.update");
    const created = { ...edited, email: null };
    await ran(
      businessRecordsEnvironmentV1,
      {
        id: "edit",
        capability: "supplier.create",
        input: { name: "Mama Njeri", phone: "0711000000" },
        dependencies: [],
        expectedOutput: "Supplier record"
      },
      created
    );
    await store(created);
    const report = await verifier.verify(request);
    expect(report.status).toBe("PASSED");
  });
});
