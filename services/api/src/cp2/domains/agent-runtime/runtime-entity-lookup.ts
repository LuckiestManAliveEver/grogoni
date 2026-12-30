import type {
  CustomerSummary,
  ProductSummary,
  RuntimeToolName,
  SupplierSummary
} from "@grogoni/shared-types";

import { normalizeRuntimeLookup } from "./shared.js";
import type { AgentRuntimeDomainDeps } from "./store.js";

export function findRuntimeProductByName(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  productName: string
): ProductSummary | null {
  const normalizedName = normalizeRuntimeLookup(productName);

  if (normalizedName.length === 0) {
    return null;
  }

  const products = [...deps.products.values()].filter(
    (product) => product.businessId === businessId
  );

  return (
    products.find((product) => normalizeRuntimeLookup(product.name) === normalizedName) ??
    products.find((product) => normalizeRuntimeLookup(product.name).includes(normalizedName)) ??
    null
  );
}

export function findRuntimeSupplierByName(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  supplierName: string
): SupplierSummary | null {
  const normalizedName = normalizeRuntimeLookup(supplierName);

  if (normalizedName.length === 0) {
    return null;
  }

  const suppliers = deps.suppliersForBusiness(businessId);

  return (
    suppliers.find((supplier) => normalizeRuntimeLookup(supplier.name) === normalizedName) ??
    suppliers.find((supplier) => normalizeRuntimeLookup(supplier.name).includes(normalizedName)) ??
    null
  );
}

export function findRuntimeCustomerByName(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  customerName: string
): CustomerSummary | null {
  const normalizedName = normalizeRuntimeLookup(customerName);

  if (normalizedName.length === 0) {
    return null;
  }

  const customers = [...deps.customers.values()].filter(
    (customer) => customer.businessId === businessId
  );

  return (
    customers.find((customer) => normalizeRuntimeLookup(customer.name) === normalizedName) ??
    customers.find((customer) => normalizeRuntimeLookup(customer.name).includes(normalizedName)) ??
    null
  );
}

const updateTargets = {
  "product.update": { idField: "productId", nameField: "productName" },
  "customer.update": { idField: "customerId", nameField: "customerName" },
  "supplier.update": { idField: "supplierId", nameField: "supplierName" }
} as const;

type UpdateTool = keyof typeof updateTargets;

/**
 * The record an edit changes. An id, when given, is authoritative: it is what the owner approved
 * in a Business Records task, so a similar name can never redirect the edit. Without an id the
 * record is looked up by name, as chat edits always have been. Execution, the pre-approval check
 * and the undo receipt all use this, so they always agree on the record.
 */
export function findRuntimeUpdateTarget(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  toolName: UpdateTool,
  input: Record<string, unknown>
): ProductSummary | CustomerSummary | SupplierSummary | null {
  const { idField, nameField } = updateTargets[toolName];
  const id = input[idField];
  if (typeof id === "string" && id.trim().length > 0) {
    const found =
      toolName === "product.update"
        ? deps.products.get(id)
        : toolName === "customer.update"
          ? deps.customers.get(id)
          : deps.suppliersForBusiness(businessId).find((supplier) => supplier.id === id);
    return found !== undefined && found.businessId === businessId ? found : null;
  }
  const name = String(input[nameField] ?? "");
  return toolName === "product.update"
    ? findRuntimeProductByName(deps, businessId, name)
    : toolName === "customer.update"
      ? findRuntimeCustomerByName(deps, businessId, name)
      : findRuntimeSupplierByName(deps, businessId, name);
}

export function isRuntimeUpdateTool(toolName: string): toolName is UpdateTool {
  return Object.hasOwn(updateTargets, toolName);
}

type EntityFinder = (
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  name: string
) => ProductSummary | SupplierSummary | CustomerSummary | null;

const runtimeEntityReferenceFields: Partial<
  Record<RuntimeToolName, { field: string; noun: string; find: EntityFinder }>
> = {
  "product.update": { field: "productName", noun: "product", find: findRuntimeProductByName },
  "product.stock_adjust": {
    field: "productName",
    noun: "product",
    find: findRuntimeProductByName
  },
  "stock.write_off": { field: "productName", noun: "product", find: findRuntimeProductByName },
  "stock.reorder_level.set": {
    field: "productName",
    noun: "product",
    find: findRuntimeProductByName
  },
  "product.delete": { field: "productName", noun: "product", find: findRuntimeProductByName },
  "customer.update": { field: "customerName", noun: "customer", find: findRuntimeCustomerByName },
  "supplier.update": { field: "supplierName", noun: "supplier", find: findRuntimeSupplierByName }
};

/**
 * The "oracle" check named in docs/agent-runtime-vs-research-standards-audit.md: every tool below
 * looks its named entity up by name at EXECUTION time and throws a 404 Cp2Error on a miss
 * (findRuntimeProductByName and friends, above) - but that only fires after the merchant has
 * already confirmed the drafted action, since createRuntimeTurn mints the confirmation token
 * before execution ever runs. Calling this first, before the confirmation token is minted, turns
 * a hallucinated or mis-parsed entity name (model-invented or badly parser-extracted - either way
 * the merchant never actually confirmed that name refers to that record) into an immediate,
 * ordinary clarification instead of a wasted confirm round-trip that ends in a raw 404.
 */
export function findRuntimeUnknownEntityReferenceError(
  deps: AgentRuntimeDomainDeps,
  businessId: string,
  toolName: RuntimeToolName,
  toolInput: Record<string, unknown>
): string | null {
  const lookup = runtimeEntityReferenceFields[toolName];
  if (lookup === undefined) return null;

  if (isRuntimeUpdateTool(toolName)) {
    const id = toolInput[updateTargets[toolName].idField];
    if (typeof id === "string" && id.trim().length > 0)
      return findRuntimeUpdateTarget(deps, businessId, toolName, toolInput) === null
        ? `I couldn't find that ${lookup.noun} in your records. It may have been removed.`
        : null;
  }

  const rawName = toolInput[lookup.field];
  // An empty/missing name is already caught by validateRuntimeToolInput (packages/tool-core/src/
  // validation/runtime.ts) as a required-field error on every one of these tools - nothing to add
  // here for that case.
  if (typeof rawName !== "string" || rawName.trim().length === 0) return null;

  if (lookup.find(deps, businessId, rawName) !== null) return null;

  return `I couldn't find a ${lookup.noun} named "${rawName.trim()}" in your records. Please check the name, or add it first.`;
}

/** A contact with the edited details applied; a detail not given keeps its current value. */
export function editedContact(
  current: { name: string; phone: string | null; email: string | null; notes: string | null },
  changes: Record<string, unknown>
) {
  const text = (field: "name" | "phone" | "email" | "notes") =>
    typeof changes[field] === "string" ? (changes[field] as string) : current[field];
  return {
    name:
      typeof changes.name === "string" && changes.name.trim() !== "" ? changes.name : current.name,
    phone: text("phone"),
    email: text("email"),
    notes: text("notes")
  };
}
