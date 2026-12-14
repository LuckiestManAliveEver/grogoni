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
    for (const table of [
      "cp2_products",
      "cp2_customers",
      "cp2_suppliers",
      "cp2_purchase_records",
      "cp2_runtime_turns"
    ])
      await pool.query(
        `create table ${table} (entity_id text primary key,business_id text,record jsonb not null)`
      );
  });
  afterAll(async () => {
    await pool.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  });

  let plannerOutput: string | null = null;
  /** A real store and API over this schema, with an owner signed in to a new shop. */
  async function setup(contact: string) {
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
              generate: async ({ prompt }) => {
                // Only the planner may call the model; a compiled task step never does.
                if (
                  plannerOutput === null ||
                  !prompt.agentInstructions?.startsWith("You plan a task")
                )
                  throw new Error("A compiled task step must not invoke a model.");
                return {
                  text: plannerOutput,
                  modelId,
                  provider: "fixture-deterministic-task",
                  executionTarget: "local" as const,
                  latencyMs: 1
                };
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
        await sync("cp2_customers", snapshot.customers);
        await sync("cp2_products", snapshot.products);
        await sync("cp2_purchase_records", snapshot.purchaseRecords ?? []);
      }
    );
    runtime.setInventoryTaskController(controller);
    const businessTaskStore = createPostgresBusinessTaskStore(pool, (input) =>
      runtime.authorizeBusinessPermission(input)
    );
    const app = buildApi({
      cp2: { store: runtime, inventoryTaskController: controller, businessTaskStore }
    });
    const signup = await app.inject({
      method: "POST",
      url: "/auth/pin/signup",
      payload: { method: "phone", contact, pin: "3927" }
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
    return { runtime, controller, app, cookie, businessId, actor };
  }

  it("creates each record only after the owner approves it, then verifies and completes", async () => {
    const { runtime, app, cookie, businessId, actor } = await setup("254700009931");
    try {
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

  it("drafts the task from a chat message, and the owner approves each step from the card", async () => {
    const { runtime, controller, app, cookie, businessId, actor } = await setup("254700009932");
    const message = (text: string, messageId: string) =>
      controller.handle({
        ...actor,
        conversationId: runtime.createConversation({
          ...actor,
          kind: "personal",
          activeShopId: businessId
        }).conversation.id,
        messageId,
        text
      });
    const view = async (taskId: string) => {
      const response = await app.inject({
        method: "GET",
        url: `/businesses/${businessId}/runtime/tasks/${taskId}/view`,
        headers: { cookie }
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json() as BusinessExecutionTaskView;
    };
    /** What the task card's Approve button sends. */
    const approve = async (current: BusinessExecutionTaskView) => {
      const approval = current.pendingApproval!;
      const confirmed = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/turns`,
        headers: { cookie },
        payload: {
          runtimeSessionId: approval.runtimeSessionId,
          conversationId: approval.conversationId,
          confirmationToken: approval.confirmationToken,
          message: "Approve"
        }
      });
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      const resumed = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/tasks/${current.taskId}/control`,
        headers: { cookie },
        payload: { revision: current.revision, command: "RESUME" }
      });
      expect(resumed.statusCode, resumed.body).toBe(200);
      return resumed.json() as BusinessExecutionTaskView;
    };
    try {
      // A single record stays an ordinary chat turn.
      plannerOutput = null;
      expect(await message("Add product Rice", "m-single")).toBeNull();

      plannerOutput = JSON.stringify({
        steps: [
          { id: "supplier", capability: "supplier.create", input: { name: "Otieno" } },
          {
            id: "product",
            capability: "product.create",
            input: { name: "Sugar", unit: "kg", quantity: 5 },
            dependencies: ["supplier"]
          }
        ]
      });
      const reply = await message("Add supplier Otieno and product Sugar, 5 kg", "m-plan");
      expect(reply?.taskId).toBeTruthy();
      expect(reply?.text).toContain("1. Add supplier Otieno\n2. Add product Sugar (5 kg)");
      expect(reply?.text).toContain("Nothing is added until you approve it.");
      const names = () => ({
        suppliers: runtime.snapshot().suppliers.filter((item) => item.businessId === businessId),
        products: runtime.snapshot().products.filter((item) => item.businessId === businessId)
      });

      let current = await view(reply!.taskId!);
      expect(current).toMatchObject({
        environmentName: "Business Records",
        status: "AWAITING_APPROVAL",
        pendingApproval: { stepId: "supplier", label: "Add a supplier" }
      });
      expect(names().suppliers.some((item) => item.name === "Otieno")).toBe(false);

      // The same message again (a retry) does not draft or start a second task.
      plannerOutput = null;
      expect((await message("Add supplier Otieno and product Sugar, 5 kg", "m-plan"))?.taskId).toBe(
        reply!.taskId
      );

      current = await approve(current);
      expect(names().suppliers.filter((item) => item.name === "Otieno")).toHaveLength(1);
      expect(names().products.some((item) => item.name === "Sugar")).toBe(false);
      expect(current.pendingApproval).toMatchObject({ stepId: "product" });

      current = await approve(current);
      expect(current).toMatchObject({ status: "COMPLETED", verificationStatus: "PASSED" });
      expect(current.pendingApproval ?? null).toBeNull();
      expect(names().products.filter((item) => item.name === "Sugar")).toHaveLength(1);

      // A plan that invents an id is not started; the owner is asked instead.
      plannerOutput = JSON.stringify({
        steps: [
          {
            capability: "sale.record",
            input: { items: [{ productId: "invented", quantity: 1, unitPrice: 10 }] }
          },
          { capability: "customer.create", input: { name: "Ann" } }
        ]
      });
      expect(await message("Record a sale and add customer Ann", "m-invented")).toEqual({
        text: expect.stringContaining("a product that is already in your shop"),
        taskId: null
      });
    } finally {
      plannerOutput = null;
      await app.close();
    }
  });

  it("buys from a supplier and a product created earlier in the same plan", async () => {
    const { runtime, controller, app, cookie, businessId, actor } = await setup("254700009933");
    const view = async (taskId: string) =>
      (
        await app.inject({
          method: "GET",
          url: `/businesses/${businessId}/runtime/tasks/${taskId}/view`,
          headers: { cookie }
        })
      ).json() as BusinessExecutionTaskView;
    const approve = async (current: BusinessExecutionTaskView) => {
      const approval = current.pendingApproval!;
      const confirmed = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/turns`,
        headers: { cookie },
        payload: { ...approval, message: "Approve" }
      });
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      return confirmed.json().turn as { plan: { input: Record<string, unknown> } };
    };
    const resume = async (current: BusinessExecutionTaskView) => {
      const response = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/tasks/${current.taskId}/control`,
        headers: { cookie },
        payload: { revision: current.revision, command: "RESUME" }
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json() as BusinessExecutionTaskView;
    };
    try {
      plannerOutput = JSON.stringify({
        steps: [
          { id: "supplier", capability: "supplier.create", input: { name: "Otieno" } },
          { id: "product", capability: "product.create", input: { name: "Sugar", unit: "kg" } },
          {
            id: "buy",
            capability: "purchase.record",
            input: {
              supplierId: "@step:supplier",
              productId: "@step:product",
              quantity: 10,
              buyingPrice: 120
            }
          }
        ]
      });
      const reply = await controller.handle({
        ...actor,
        conversationId: runtime.createConversation({
          ...actor,
          kind: "personal",
          activeShopId: businessId
        }).conversation.id,
        messageId: "m-chain",
        text: "Add supplier Otieno and product Sugar, then record buying 10 kg from Otieno at 120"
      });
      expect(reply?.text).toContain("3. Record a purchase");

      let current = await view(reply!.taskId!);
      expect(current.pendingApproval?.stepId).toBe("supplier");
      await approve(current);
      current = await resume(current);
      expect(current.pendingApproval?.stepId).toBe("product");
      await approve(current);
      current = await resume(current);

      // The owner approves the purchase with the real ids of the records the task created.
      expect(current.pendingApproval?.stepId).toBe("buy");
      const supplier = runtime
        .snapshot()
        .suppliers.find((item) => item.businessId === businessId && item.name === "Otieno")!;
      const product = runtime
        .snapshot()
        .products.find((item) => item.businessId === businessId && item.name === "Sugar")!;
      const purchaseTurn = await approve(current);
      expect(purchaseTurn.plan.input).toMatchObject({
        supplierId: supplier.id,
        productId: product.id,
        quantity: 10
      });
      current = await resume(current);
      expect(current).toMatchObject({ status: "COMPLETED", verificationStatus: "PASSED" });
      expect(
        runtime
          .snapshot()
          .purchaseRecords!.filter(
            (item) => item.businessId === businessId && item.supplierId === supplier.id
          )
      ).toMatchObject([{ productId: product.id }]);
    } finally {
      plannerOutput = null;
      await app.close();
    }
  });

  it("edits existing records the owner names, one approved step at a time", async () => {
    const { runtime, controller, app, cookie, businessId, actor } = await setup("254700009944");
    const view = async (taskId: string) =>
      (
        await app.inject({
          method: "GET",
          url: `/businesses/${businessId}/runtime/tasks/${taskId}/view`,
          headers: { cookie }
        })
      ).json() as BusinessExecutionTaskView;
    const approveAndResume = async (current: BusinessExecutionTaskView) => {
      const confirmed = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/turns`,
        headers: { cookie },
        payload: { ...current.pendingApproval!, message: "Approve" }
      });
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      const response = await app.inject({
        method: "POST",
        url: `/businesses/${businessId}/runtime/tasks/${current.taskId}/control`,
        headers: { cookie },
        payload: { revision: current.revision, command: "RESUME" }
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json() as BusinessExecutionTaskView;
    };
    try {
      const rice = runtime.createProduct({
        ...actor,
        product: { name: "Rice", unit: "kg", quantity: 20, sellingPrice: 120 }
      });
      const ann = runtime.createCustomer({
        ...actor,
        customer: { name: "Ann", phone: "0700000001", email: null, notes: null }
      });
      plannerOutput = JSON.stringify({
        steps: [
          {
            id: "price",
            capability: "product.update",
            input: { productId: rice.id, sellingPrice: 150 }
          },
          {
            id: "phone",
            capability: "customer.update",
            input: { customerId: ann.id, phone: "0711111111" }
          }
        ]
      });
      const reply = await controller.handle({
        ...actor,
        conversationId: runtime.createConversation({
          ...actor,
          kind: "personal",
          activeShopId: businessId
        }).conversation.id,
        messageId: "m-edit",
        text: "Change product Rice's price to 150 and customer Ann's phone to 0711111111"
      });
      expect(reply?.text).toContain("1. Change product Rice: selling price 150");
      expect(reply?.text).toContain("2. Change customer Ann: phone 0711111111");

      let current = await view(reply!.taskId!);
      // Nothing changes until the owner approves, and the card says exactly what will change.
      expect(current.pendingApproval).toMatchObject({
        stepId: "price",
        label: "Edit a product",
        detail: "Change product Rice: selling price 150"
      });
      expect(runtime.listProducts(actor).find((item) => item.id === rice.id)?.sellingPrice).toBe(
        120
      );
      current = await approveAndResume(current);
      expect(current.pendingApproval?.stepId).toBe("phone");
      expect(runtime.listProducts(actor).find((item) => item.id === rice.id)?.sellingPrice).toBe(
        150
      );
      current = await approveAndResume(current);
      expect(current).toMatchObject({ status: "COMPLETED", verificationStatus: "PASSED" });
      expect(runtime.listCustomers(actor).find((item) => item.id === ann.id)).toMatchObject({
        name: "Ann",
        phone: "0711111111"
      });
    } finally {
      plannerOutput = null;
      await app.close();
    }
  });
});
