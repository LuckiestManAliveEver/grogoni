import { expect, it, vi } from "vitest";
import type { InvoiceSummary, RuntimePlannedAction } from "@grogoni/shared-types";
import type { AgentRuntimeDomainDeps } from "../services/api/src/cp2/domains/agent-runtime/store";
import { executeRuntimeCapabilityWithReceipt } from "../services/api/src/cp2/domains/agent-runtime/runtime-action-receipts";

it("records the draft invoice and its total without claiming an undo", async () => {
  const invoice = {
    id: "invoice-1",
    invoiceNumber: "INV-42",
    businessId: "shop-1",
    total: 1250
  } as InvoiceSummary;
  const deps = {
    invoices: new Map([[invoice.id, invoice]]),
    createInvoice: vi.fn(() => invoice)
  } as unknown as AgentRuntimeDomainDeps;
  const action = {
    toolName: "invoice.draft",
    input: { items: [] }
  } as unknown as RuntimePlannedAction;
  const result = await executeRuntimeCapabilityWithReceipt(deps, {
    sessionId: "session",
    businessId: "shop-1",
    action,
    now: new Date()
  });
  expect(result.receipt).toMatchObject({
    toolName: "invoice.draft",
    undo: null,
    changes: [
      { entity: "invoice", entityId: "invoice-1", field: "record", before: null, after: "INV-42" },
      { entity: "invoice", entityId: "invoice-1", field: "total", before: null, after: 1250 }
    ]
  });
});
