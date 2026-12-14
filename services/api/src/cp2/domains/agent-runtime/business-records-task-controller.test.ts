import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BusinessExecutionTaskView } from "@grogoni/shared-types";
import { createCp2Store, readSessionCookie } from "../../store.js";
import { buildApi } from "../../../app.js";
import { transactionPool } from "../../../edge-transaction-pool.js";
import { createInventoryTaskController } from "./inventory-task-controller.js";
import { createPostgresRuntimeApprovalStore } from "./runtime-approval-store.js";
import { businessRecordsEnvironment } from "./business-records-environment.js";
import { createPostgresBusinessTaskStore } from "./business-task-store.js";

const url = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
describe.skipIf(!url)("Business Records tasks through the real canonical runtime", () => {
  const schema = `records_task_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: url ?? "" });
  const pool = new Pool({ connectionString: url ?? "", options: `-c search_path=${schema}` });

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
    ])
      await pool.query(
        await readFile(
          new URL(`../../../../../../infra/db/migrations/${name}`, import.meta.url),
          "utf8"
        )
      );
    for (const table of ["cp2_products", "cp2_suppliers", "cp2_runtime_turns"])
      await pool.query(
        `create table ${table} (entity_id text primary key,business_id text,record jsonb not null)`
      );
  });
  afterAll(async () => {
    await pool.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  });

  it("creates each record only after the owner approves it, then verifies and completes", async () => {
    const runtime = createCp2Store({
      platformDefaultRuntime: {
        agentId: "builtin:shopkeeper:v1",
        agentName: "Shopkeeper",
        agentRuntimeAdapterId: "grogoni",
        modelId: "smollm2-360m",
        executionTarget: "local"
      },
      modelRuntimeAdapterResolver: ({ modelId, executionTarget }) =>
        executionTarget !== "local"
          ? undefined
          : {
              provider: "fixture-deterministic-task",
              executionTarget: "local",
              canRun: async () => ({ available: true, errorCode: null, message: null }),
              healthCheck: async () => ({
                available: true,
                modelId,
                provider: "fixture-deterministic-task",
                executionTarget: "local",
                latencyMs: 1,
                responsePreview: "GROGONI_MODEL_OK",
                errorCode: null,
                message: null,
                retryable: false
              }),
              generate: async () => {
                throw new Error("A compiled task step must not invoke a model.");
              }
            },
      runtimeApprovalStore: createPostgresRuntimeApprovalStore(pool)
    });
    const sync = async (table: string, rows: { id: string; businessId: string }[]) => {
      for (const row of rows)
        await pool.query(
          `insert into ${table} values($1,$2,$3::jsonb)
           on conflict(entity_id) do update set record=excluded.record`,
          [row.id, row.businessId, JSON.stringify(row)]
        );
    };
    const controller = createInventoryTaskController(
      runtime,
      async (work) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const result = await work(transactionPool(client));
          await client.query("commit");
          return result;
        } catch (error) {
          await client.query("rollback");
          throw error;
        } finally {
          client.release();
        }
      },
      async () => {
        const snapshot = runtime.snapshot();
        await sync("cp2_runtime_turns", snapshot.runtimeTurns);
        await sync("cp2_suppliers", snapshot.suppliers);
        await sync("cp2_products", snapshot.products);
      }
    );
    runtime.setInventoryTaskController(controller);
    const businessTaskStore = createPostgresBusinessTaskStore(pool, (input) =>
      runtime.authorizeBusinessPermission(input)
    );
    const app = buildApi({
      cp2: { store: runtime, inventoryTaskController: controller, businessTaskStore }
    });
    try {
      const signup = await app.inject({
        method: "POST",
        url: "/auth/pin/signup",
        payload: { method: "phone", contact: "254700009931", pin: "3927" }
      });
      expect(signup.statusCode).toBe(200);
      const cookie = String(signup.headers["set-cookie"]).split(";")[0]!;
      const business = await app.inject({
        method: "POST",
        url: "/businesses",
        headers: { cookie },
        payload: { name: "Records shop", language: "en" }
      });
      expect(business.statusCode).toBe(200);
      const businessId = business.json().business.id as string;
      const actor = { sessionId: readSessionCookie(cookie), businessId };
      const taskId = runtime.createConversation({
        ...actor,
        kind: "personal",
        activeShopId: businessId
      }).conversation.id;

      const created = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/tasks`,
        headers: { cookie },
        payload: {
          taskId,
          environmentId: businessRecordsEnvironment.id,
          environmentVersion: businessRecordsEnvironment.version,
          objective: "Add supplier Mama Njeri, then add Rice",
          executionMode: "LIVE",
          constraints: {},
          steps: [
            {
              id: "supplier",
              capability: "supplier.create",
              input: { name: "Mama Njeri" },
              dependencies: [],
              expectedOutput: "Supplier record"
            },
            {
              id: "product",
              capability: "product.create",
              input: { name: "Rice", unit: "kg", quantity: 10 },
              dependencies: ["supplier"],
              expectedOutput: "Product record"
            }
          ]
        }
      });
      expect(created.statusCode, created.body).toBe(200);

      const control = async (revision: number) => {
        const response = await app.inject({
          method: "POST",
          url: `/businesses/${businessId}/runtime/tasks/${taskId}/control`,
          headers: { cookie },
          payload: { revision, command: "RESUME" }
        });
        expect(response.statusCode, response.body).toBe(200);
        return response.json() as BusinessExecutionTaskView;
      };
      const approvePending = async (toolName: string) => {
        const pending = runtime
          .snapshot()
          .runtimeTurns.filter(
            (turn) => turn.status === "needs_confirmation" && turn.plan.toolName === toolName
          );
        expect(pending).toHaveLength(1);
        const response = await app.inject({
          method: "POST",
          url: `/businesses/${businessId}/runtime/turns`,
          headers: { cookie },
          payload: {
            runtimeSessionId: pending[0]!.sessionId,
            conversationId: taskId,
            message: "confirm",
            confirmationToken: pending[0]!.plan.confirmationToken
          }
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json().turn.status).toBe("completed");
      };
      const names = () => ({
        suppliers: runtime.snapshot().suppliers.filter((item) => item.businessId === businessId),
        products: runtime.snapshot().products.filter((item) => item.businessId === businessId)
      });

      // The agent proposes the supplier and stops: nothing is created yet.
      let view = await control(0);
      expect(view).toMatchObject({
        environmentName: "Business Records",
        status: "AWAITING_APPROVAL"
      });
      expect(view.steps.map((step) => step.status)).toEqual(["AWAITING_APPROVAL", "NOT_STARTED"]);
      expect(names().suppliers.some((item) => item.name === "Mama Njeri")).toBe(false);

      // Resuming without approval changes nothing.
      view = await control(view.revision);
      expect(view.steps.map((step) => step.status)).toEqual(["AWAITING_APPROVAL", "NOT_STARTED"]);

      await approvePending("supplier.create");
      view = await control(view.revision);
      expect(view.steps.map((step) => step.status)).toEqual(["VERIFYING", "AWAITING_APPROVAL"]);
      expect(names().suppliers.filter((item) => item.name === "Mama Njeri")).toHaveLength(1);
      // product.create never asks in chat; in this environment it still waits for the owner.
      expect(names().products.some((item) => item.name === "Rice")).toBe(false);

      await approvePending("product.create");
      view = await control(view.revision);
      expect(view).toMatchObject({ status: "COMPLETED", verificationStatus: "PASSED" });
      expect(names().products.filter((item) => item.name === "Rice")).toHaveLength(1);
    } finally {
      await app.close();
    }
  });
});
