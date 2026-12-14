import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BusinessTask } from "@grogoni/tool-core";
import { createPostgresBusinessTaskStore } from "./business-task-store.js";
import { createPostgresBusinessTaskStepStore } from "./business-task-step-store.js";
import { createPostgresBusinessTaskVerifier } from "./business-task-verification.js";
import { createPostgresBusinessEnvironmentStore } from "./business-environment-store.js";
import { businessRecordsEnvironment } from "./business-records-environment.js";
import { stableUuid } from "./shared.js";

const url = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
describe.skipIf(!url)("Business Records verification: owner-approved, committed records", () => {
  const schema = `records_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: url ?? "" });
  const pool = new Pool({ connectionString: url ?? "", options: `-c search_path=${schema}` });
  const actor = { sessionId: "owner", businessId: "business" };
  let role = "owner";
  const authorize = ({ sessionId }: { sessionId: string | null }) => {
    if (!sessionId) throw new Error("unauthorized");
    return { userId: sessionId, role };
  };
  const tasks = createPostgresBusinessTaskStore(pool, authorize);
  const steps = createPostgresBusinessTaskStepStore(pool, authorize);
  const verifier = createPostgresBusinessTaskVerifier(pool, authorize);
  const request = { ...actor, taskId: "task", stepId: "add" };
  const input = { name: "Mama Njeri", phone: "+254700000001" };
  const supplier = { id: "supplier-1", businessId: "business", name: "Mama Njeri" };
  let task: BusinessTask;

  async function approve(status = "CLAIMED") {
    await pool.query(
      `insert into business_runtime_approvals
        (token_hash,business_id,actor_id,runtime_session_id,conversation_id,intent,action,expires_at,status,claimed_at)
       values ($1,'business','owner','session','task','add_supplier',$2::jsonb,now()+interval '1 hour',$3,
         case when $3='CLAIMED' then now() else null end)`,
      [
        "a".repeat(64),
        JSON.stringify({
          id: stableUuid(task.plan[0]!.idempotencyKey),
          toolName: "supplier.create",
          input
        }),
        status
      ]
    );
  }
  async function turn(confirmationSatisfied: boolean) {
    await pool.query("insert into cp2_runtime_turns values ('turn','business',$1::jsonb)", [
      JSON.stringify({
        id: "turn",
        sessionId: "session",
        businessId: "business",
        actorId: "owner",
        status: "completed",
        verification: { ok: true, roleAllowed: true, confirmationSatisfied },
        plan: {
          id: stableUuid(task.plan[0]!.idempotencyKey),
          toolName: "supplier.create",
          input
        },
        toolResult: supplier
      })
    ]);
  }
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
    role = "owner";
    await pool.query(
      "truncate business_environment_instances,business_environment_task_verifications,business_environment_task_steps,business_environment_tasks,business_runtime_approvals,cp2_products,cp2_suppliers,cp2_runtime_turns"
    );
    task = await tasks.create(actor, businessRecordsEnvironment, {
      taskId: "task",
      objective: "Add supplier Mama Njeri",
      executionMode: "LIVE",
      constraints: { budgetMinor: null, currency: null, horizonDays: null },
      steps: [
        {
          id: "add",
          capability: "supplier.create",
          input,
          dependencies: [],
          expectedOutput: "Supplier record"
        }
      ]
    });
    const environments = createPostgresBusinessEnvironmentStore(pool, authorize, () => ({
      agentId: "agent",
      runtimeInstanceId: "runtime",
      runtimeSessionId: "session"
    }));
    await environments.create(actor, task.id);
    await environments.transition(actor, task.id, 0, "READY");
    await environments.transition(actor, task.id, 1, "RUNNING");
    const claim = await steps.claim(actor, task.id, "add", 2);
    await steps.record(actor, task.id, "add", claim.claim_id, {
      status: "VERIFYING",
      runtimeTurnId: "turn",
      observation: {}
    });
  });
  afterAll(async () => {
    await pool.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  });

  it("passes only when the owner approved this exact action and the record is committed", async () => {
    await approve();
    await turn(true);
    await pool.query("insert into cp2_suppliers values ('supplier-1','business',$1::jsonb)", [
      JSON.stringify(supplier)
    ]);
    const report = await verifier.verify(request);
    expect(report.status).toBe("PASSED");
    expect(report.policyId).toBe(businessRecordsEnvironment.verificationPolicyId);
    expect(report.checks.every((entry) => entry.status === "PASSED")).toBe(true);
    expect(report.checks[0]!.evidenceRefs).toEqual(
      expect.arrayContaining([`approval:${"a".repeat(64)}`, "record:cp2_suppliers:supplier-1"])
    );
    expect(report.evaluation).toMatchObject({ executionSuccess: true, inventory: null });
  });

  it("fails a write that ran without a claimed owner approval", async () => {
    await approve("PENDING");
    await turn(false);
    await pool.query("insert into cp2_suppliers values ('supplier-1','business',$1::jsonb)", [
      JSON.stringify(supplier)
    ]);
    const report = await verifier.verify(request);
    expect(report.status).toBe("FAILED");
    expect(check(report, "CONSTRAINT")).toBe("FAILED");
  });

  it("fails when the approver is no longer the shop owner", async () => {
    await approve();
    await turn(true);
    await pool.query("insert into cp2_suppliers values ('supplier-1','business',$1::jsonb)", [
      JSON.stringify(supplier)
    ]);
    role = "manager";
    const report = await verifier.verify(request);
    expect(report.status).toBe("FAILED");
    expect(check(report, "CONSTRAINT")).toBe("FAILED");
  });

  it("fails persistence when the returned record is not committed for this business", async () => {
    await approve();
    await turn(true);
    await pool.query("insert into cp2_suppliers values ('supplier-1','other',$1::jsonb)", [
      JSON.stringify({ ...supplier, businessId: "other" })
    ]);
    const report = await verifier.verify(request);
    expect(report.status).toBe("FAILED");
    expect(check(report, "PERSISTENCE")).toBe("FAILED");
    expect(check(report, "OUTCOME")).toBe("INCONCLUSIVE");
  });
});
