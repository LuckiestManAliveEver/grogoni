import { describe, expect, it } from "vitest";
import { compileBusinessTask } from "../packages/tool-core/src/environments/tasks.js";
import { createBusinessEnvironmentRegistry } from "../packages/tool-core/src/environments/registry.js";
import type { BusinessEnvironmentManifest } from "../packages/tool-core/src/environments/contracts.js";
import { runtimeToolRegistry } from "../packages/tool-core/src/registry/index.js";
import {
  businessRecordEdits,
  businessRecordTables,
  businessRecordsEnvironment,
  businessRecordsEnvironmentV1,
  businessRecordsManifest
} from "../services/api/src/cp2/domains/agent-runtime/business-records-environment";
import { businessEnvironmentRegistry } from "../services/api/src/cp2/domains/agent-runtime/business-environment-registry";
import { intrinsicConfirmationOnly } from "../services/api/src/cp2/domains/agent-runtime/standing-delegations";

/** The Business Records environment: the agent creates shop records, the owner approves each. */
describe("Business Records environment", () => {
  it("is registered, active and live, and every write waits for the owner", () => {
    const manifest = businessEnvironmentRegistry.get(
      businessRecordsEnvironment.id,
      businessRecordsEnvironment.version
    );
    expect(manifest).toMatchObject({
      status: "ACTIVE",
      executionMode: "LIVE",
      approval: "OWNER_EVERY_WRITE"
    });
  });

  it("creates the shop's own records only: no sending, paying, deleting or browsing", () => {
    const capabilities = [...businessRecordsEnvironment.capabilities];
    expect(capabilities.sort()).toEqual(Object.keys(businessRecordTables).sort());
    for (const name of capabilities) expect(runtimeToolRegistry[name].readOnly).toBe(false);
    for (const forbidden of [
      "payment.record",
      "messaging.send",
      "sms.send",
      "procurement.submit",
      "commerce.checkout",
      "product.delete",
      "pages.make"
    ])
      expect(capabilities).not.toContain(forbidden);
    expect(capabilities.some((name) => name.startsWith("computer."))).toBe(false);
  });

  it("edits products, customers and suppliers, but never rewrites invoices, sales or purchases", () => {
    expect(businessRecordsEnvironment.version).toBe("1.1.0");
    expect(Object.keys(businessRecordEdits).sort()).toEqual([
      "customer.update",
      "product.update",
      "supplier.update"
    ]);
    for (const edit of Object.keys(businessRecordEdits))
      expect(businessRecordsEnvironment.capabilities).toContain(edit);
    const capabilities: string[] = [...businessRecordsEnvironment.capabilities];
    for (const history of ["invoice.update", "sale.update", "purchase.update", "sale.delete"])
      expect(capabilities).not.toContain(history);
  });

  it("keeps the first, create-only version for tasks already pinned to it", () => {
    const v1 = businessEnvironmentRegistry.get(businessRecordsEnvironment.id, "1.0.0");
    expect(v1).toEqual(businessRecordsEnvironmentV1);
    expect(v1?.status).toBe("ACTIVE");
    expect(v1?.capabilities).not.toContain("product.update");
    expect(businessRecordsManifest({ environmentId: v1!.id, environmentVersion: "1.0.0" })).toBe(
      businessRecordsEnvironmentV1
    );
    expect(
      businessRecordsManifest({ environmentId: v1!.id, environmentVersion: "9.9.9" })
    ).toBeNull();
    expect(
      businessRecordsManifest({
        environmentId: "grogoni.retail.inventory",
        environmentVersion: "1.1.0"
      })
    ).toBeNull();
  });

  it("compiles every step to wait for the owner, with no standing grant able to lift it", () => {
    const task = compileBusinessTask({
      taskId: "task-1",
      businessId: "business-1",
      actorId: "owner-1",
      objective: "Add a supplier and a product",
      manifest: businessRecordsEnvironment,
      authorizedCapabilities: [...businessRecordsEnvironment.capabilities],
      executionMode: "LIVE",
      constraints: { budgetMinor: null, currency: null, horizonDays: null },
      steps: [
        {
          id: "supplier",
          capability: "supplier.create",
          input: { name: "Mama Njeri" },
          dependencies: [],
          expectedOutput: "Supplier"
        },
        {
          id: "product",
          capability: "product.create",
          input: { name: "Rice", unit: "kg", quantity: 10 },
          dependencies: ["supplier"],
          expectedOutput: "Product"
        }
      ],
      now: new Date("2026-12-14T09:00:00Z")
    });
    for (const step of task.plan) {
      expect(step).toMatchObject({ requiresApproval: true, ownerApproval: true });
      const definition = runtimeToolRegistry[step.capability];
      // supplier.create is grant-eligible on its own; inside this environment it is not.
      expect(intrinsicConfirmationOnly({ definition, plannedStep: step })).toBe(false);
    }
    expect(intrinsicConfirmationOnly({ definition: runtimeToolRegistry["supplier.create"] })).toBe(
      true
    );
  });

  it("leaves environments without the approval rule exactly as before", () => {
    const manifest: BusinessEnvironmentManifest = {
      ...businessRecordsEnvironment,
      id: "grogoni.test.default",
      approval: undefined
    };
    delete manifest.approval;
    const task = compileBusinessTask({
      taskId: "task-2",
      businessId: "business-1",
      actorId: "owner-1",
      objective: "Add a product",
      manifest,
      authorizedCapabilities: ["product.create"],
      executionMode: "LIVE",
      constraints: { budgetMinor: null, currency: null, horizonDays: null },
      steps: [
        {
          id: "product",
          capability: "product.create",
          input: { name: "Rice", unit: "kg", quantity: 10 },
          dependencies: [],
          expectedOutput: "Product"
        }
      ],
      now: new Date("2026-12-14T09:00:00Z")
    });
    expect(task.plan[0]!.requiresApproval).toBe(false);
    expect(task.plan[0]).not.toHaveProperty("ownerApproval");
  });

  it("rejects an unknown approval rule", () => {
    expect(() =>
      createBusinessEnvironmentRegistry([
        {
          ...businessRecordsEnvironment,
          approval: "NEVER" as unknown as BusinessEnvironmentManifest["approval"]
        }
      ])
    ).toThrow("Invalid business environment manifest.");
  });
});
