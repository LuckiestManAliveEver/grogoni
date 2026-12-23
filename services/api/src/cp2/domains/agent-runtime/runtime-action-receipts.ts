import type {
  CustomerRevertValues,
  CustomerSummary,
  ProductRevertValues,
  ProductSummary,
  RuntimeActionChange,
  RuntimeActionChangeField,
  RuntimeActionReceipt,
  RuntimePlannedAction
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";
import { executeRuntimeCapability } from "./capabilities.js";
import { findRuntimeProductByName, findRuntimeUpdateTarget } from "./runtime-entity-lookup.js";
import type { AgentRuntimeDomainDeps } from "./store.js";

/**
 * Action receipts (docs/agents/agent-jobs.md): what an executed runtime tool changed, in shop
 * terms, and the safe inverse where one exists. Receipts are built around the one canonical
 * dispatcher (executeRuntimeCapability), so every path that runs a tool - auto-executed turns and
 * confirmed approvals - records the same thing. Tools outside `receiptTools` run unchanged and get
 * no receipt.
 */
const receiptTools = new Set([
  "product.create",
  "product.update",
  "product.stock_adjust",
  "product.delete",
  "customer.create",
  "customer.update",
  "invoice.draft"
]);

type ExecuteInput = Parameters<typeof executeRuntimeCapability>[1];

interface BeforeState {
  product: ProductSummary | null;
  customer: CustomerSummary | null;
}

function productValues(product: ProductSummary): ProductRevertValues {
  return {
    name: product.name,
    unit: product.unit,
    quantity: product.quantity,
    buyingPrice: product.buyingPrice,
    sellingPrice: product.sellingPrice
  };
}

function customerValues(customer: CustomerSummary): CustomerRevertValues {
  return {
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    notes: customer.notes
  };
}

const productFields: (keyof ProductRevertValues)[] = [
  "name",
  "unit",
  "quantity",
  "buyingPrice",
  "sellingPrice"
];
const customerFields: (keyof CustomerRevertValues)[] = ["name", "phone", "email", "notes"];

function fieldChanges<T extends object>(
  entity: RuntimeActionChange["entity"],
  entityId: string,
  label: string,
  fields: (keyof T & RuntimeActionChangeField)[],
  before: T,
  after: T
): RuntimeActionChange[] {
  return fields
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      entity,
      entityId,
      label,
      field,
      before: before[field] as string | number | null,
      after: after[field] as string | number | null
    }));
}

function captureBefore(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  action: RuntimePlannedAction
): BeforeState {
  const input = action.input;
  // The same record execution changes (findRuntimeUpdateTarget), so undo restores that record.
  if (action.toolName === "product.update") {
    const product = findRuntimeUpdateTarget(deps, businessId, action.toolName, input);
    return {
      product: product === null ? null : { ...(product as ProductSummary) },
      customer: null
    };
  }
  if (action.toolName.startsWith("product.") && action.toolName !== "product.create") {
    const product = findRuntimeProductByName(deps, businessId, String(input.productName ?? ""));
    return { product: product === null ? null : { ...product }, customer: null };
  }
  if (action.toolName === "customer.update") {
    const customer = findRuntimeUpdateTarget(deps, businessId, action.toolName, input);
    return {
      product: null,
      customer: customer === null ? null : { ...(customer as CustomerSummary) }
    };
  }
  return { product: null, customer: null };
}

function idOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const id = (value as { id?: unknown }).id;
  return typeof id === "string" ? id : null;
}

function buildReceipt(
  deps: AgentRuntimeDomainDeps,
  action: RuntimePlannedAction,
  before: BeforeState,
  toolResult: unknown
): RuntimeActionReceipt | null {
  const receipt = (
    changes: RuntimeActionChange[],
    undo: RuntimeActionReceipt["undo"]
  ): RuntimeActionReceipt => ({
    toolName: action.toolName,
    changes,
    undo,
    undoneAt: null,
    undoneBy: null
  });

  switch (action.toolName) {
    case "invoice.draft": {
      const id = idOf(toolResult);
      const invoice = id === null ? undefined : deps.invoices.get(id);
      if (invoice === undefined) return null;
      return receipt(
        [
          {
            entity: "invoice",
            entityId: invoice.id,
            label: invoice.invoiceNumber,
            field: "record",
            before: null,
            after: invoice.invoiceNumber
          },
          {
            entity: "invoice",
            entityId: invoice.id,
            label: invoice.invoiceNumber,
            field: "total",
            before: null,
            after: invoice.total
          }
        ],
        null
      );
    }
    case "product.create": {
      const id = idOf(toolResult);
      const created = id === null ? undefined : deps.products.get(id);
      if (created === undefined) return null;
      return receipt(
        [
          {
            entity: "product",
            entityId: created.id,
            label: created.name,
            field: "record",
            before: null,
            after: created.name
          }
        ],
        { kind: "product.remove_created", productId: created.id, expected: productValues(created) }
      );
    }
    case "product.update":
    case "product.stock_adjust": {
      if (before.product === null) return null;
      const after = deps.products.get(before.product.id);
      if (after === undefined) return null;
      const changes = fieldChanges(
        "product",
        after.id,
        before.product.name,
        productFields,
        productValues(before.product),
        productValues(after)
      );
      if (changes.length === 0) return receipt([], null);
      return receipt(
        changes,
        action.toolName === "product.stock_adjust" &&
          changes.every((change) => change.field === "quantity")
          ? {
              kind: "product.stock_revert",
              productId: after.id,
              quantityBefore: before.product.quantity,
              quantityAfter: after.quantity
            }
          : {
              kind: "product.revert",
              productId: after.id,
              restore: productValues(before.product),
              expected: productValues(after)
            }
      );
    }
    case "product.delete": {
      if (before.product === null) return null;
      return receipt(
        [
          {
            entity: "product",
            entityId: before.product.id,
            label: before.product.name,
            field: "record",
            before: before.product.name,
            after: null
          }
        ],
        null
      );
    }
    case "customer.create": {
      const id = idOf(toolResult);
      const created = id === null ? undefined : deps.customers.get(id);
      if (created === undefined) return null;
      return receipt(
        [
          {
            entity: "customer",
            entityId: created.id,
            label: created.name,
            field: "record",
            before: null,
            after: created.name
          }
        ],
        // No customer delete exists in the domain; a created customer stays until removed by hand.
        null
      );
    }
    case "customer.update": {
      if (before.customer === null) return null;
      const after = deps.customers.get(before.customer.id);
      if (after === undefined) return null;
      const changes = fieldChanges(
        "customer",
        after.id,
        before.customer.name,
        customerFields,
        customerValues(before.customer),
        customerValues(after)
      );
      return receipt(
        changes,
        changes.length === 0
          ? null
          : {
              kind: "customer.revert",
              customerId: after.id,
              restore: customerValues(before.customer),
              expected: customerValues(after)
            }
      );
    }
    default:
      return null;
  }
}

/**
 * Runs a tool through the canonical dispatcher and returns its result with a receipt for the
 * tools that change products or customers. Errors propagate exactly as from the dispatcher.
 */
export async function executeRuntimeCapabilityWithReceipt(
  deps: AgentRuntimeDomainDeps,
  input: ExecuteInput
): Promise<{ toolResult: unknown; receipt: RuntimeActionReceipt | null }> {
  if (!receiptTools.has(input.action.toolName)) {
    return { toolResult: await executeRuntimeCapability(deps, input), receipt: null };
  }
  const before = captureBefore(deps, input.businessId, input.action);
  const toolResult = await executeRuntimeCapability(deps, input);
  let receipt: RuntimeActionReceipt | null = null;
  try {
    receipt = buildReceipt(deps, input.action, before, toolResult);
  } catch {
    // A receipt is a record of the change, never a reason to fail one that already happened.
    receipt = null;
  }
  return { toolResult, receipt };
}

function sameValues<T extends object>(fields: (keyof T)[], left: T, right: T): boolean {
  return fields.every((field) => left[field] === right[field]);
}

function changedSince(): Cp2Error {
  return new Cp2Error(
    409,
    "agent_job_changed_since",
    "This record has changed since the helper's work, so it was not undone. Change it by hand."
  );
}

/**
 * Applies a receipt's inverse through the same domain methods the tool used (so permissions,
 * audit and stock movements apply as for any edit). Refuses when the record no longer matches
 * what the agent left, rather than overwriting later work.
 */
export function applyRuntimeActionUndo(
  deps: AgentRuntimeDomainDeps,
  input: {
    sessionId: string | null;
    businessId: string;
    receipt: RuntimeActionReceipt;
    now: Date;
  }
): void {
  const undo = input.receipt.undo;
  if (undo === null) {
    throw new Cp2Error(409, "agent_job_not_undoable", "This job cannot be undone.");
  }
  if (input.receipt.undoneAt !== null) {
    throw new Cp2Error(409, "agent_job_already_undone", "This job was already undone.");
  }
  switch (undo.kind) {
    case "product.remove_created": {
      const product = deps.products.get(undo.productId);
      if (product === undefined || product.businessId !== input.businessId) throw changedSince();
      if (!sameValues(productFields, productValues(product), undo.expected)) throw changedSince();
      deps.deleteProduct({
        sessionId: input.sessionId,
        businessId: input.businessId,
        productId: product.id,
        now: input.now
      });
      return;
    }
    case "product.stock_revert": {
      const product = deps.products.get(undo.productId);
      if (product === undefined || product.businessId !== input.businessId) throw changedSince();
      if (product.quantity !== undo.quantityAfter) throw changedSince();
      deps.adjustProductStock({
        sessionId: input.sessionId,
        businessId: input.businessId,
        productId: product.id,
        adjustment: { quantityAfter: undo.quantityBefore, reason: "Undo of a helper's change" },
        now: input.now
      });
      return;
    }
    case "product.revert": {
      const product = deps.products.get(undo.productId);
      if (product === undefined || product.businessId !== input.businessId) throw changedSince();
      if (!sameValues(productFields, productValues(product), undo.expected)) throw changedSince();
      deps.updateProduct({
        sessionId: input.sessionId,
        businessId: input.businessId,
        productId: product.id,
        product: { ...undo.restore, sku: product.sku },
        now: input.now
      });
      return;
    }
    case "customer.revert": {
      const customer = deps.customers.get(undo.customerId);
      if (customer === undefined || customer.businessId !== input.businessId) throw changedSince();
      if (!sameValues(customerFields, customerValues(customer), undo.expected))
        throw changedSince();
      deps.updateCustomer({
        sessionId: input.sessionId,
        businessId: input.businessId,
        customerId: customer.id,
        customer: undo.restore,
        now: input.now
      });
      return;
    }
  }
}
