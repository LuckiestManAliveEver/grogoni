import type { BusinessEnvironmentManifest, RuntimeToolName } from "@grogoni/tool-core";

/**
 * Where each capability's record is committed, so verification can reread it by the id the tool
 * returned. Every capability of the environment must be listed here: a record that cannot be
 * reread cannot be verified, and an unverified step never completes a task.
 */
export const businessRecordTables = {
  "product.create": "cp2_products",
  "customer.create": "cp2_customers",
  "supplier.create": "cp2_suppliers",
  "invoice.draft": "cp2_invoices",
  "sale.record": "cp2_sale_records",
  "purchase.record": "cp2_purchase_records",
  "product.update": "cp2_products",
  "customer.update": "cp2_customers",
  "supplier.update": "cp2_suppliers"
} as const satisfies Partial<Record<RuntimeToolName, string>>;

/**
 * Edits of existing records: the field that names the record by id, the field shown to the owner,
 * and the details an edit may change. Invoices, sales and purchases have no edit: they are the
 * shop's history, so a correction is a new record, not a rewrite.
 */
export const businessRecordEdits = {
  "product.update": {
    idField: "productId",
    nameField: "productName",
    noun: "product",
    fields: ["name", "unit", "quantity", "buyingPrice", "sellingPrice"]
  },
  "customer.update": {
    idField: "customerId",
    nameField: "customerName",
    noun: "customer",
    fields: ["name", "phone", "email", "notes"]
  },
  "supplier.update": {
    idField: "supplierId",
    nameField: "supplierName",
    noun: "supplier",
    fields: ["name", "phone", "email", "notes"]
  }
} as const;

export type BusinessRecordEdit = keyof typeof businessRecordEdits;

export function isBusinessRecordEdit(name: string): name is BusinessRecordEdit {
  return Object.hasOwn(businessRecordEdits, name);
}

export type BusinessRecordCapability = keyof typeof businessRecordTables;

export const businessRecordsVerificationPolicyId = "grogoni.business.records.created.v1";
export const businessRecordsEvaluationPolicyId = "grogoni.business.records.outcomes.v1";

const createCapabilities = [
  "product.create",
  "customer.create",
  "supplier.create",
  "invoice.draft",
  "sale.record",
  "purchase.record"
] as const satisfies readonly BusinessRecordCapability[];

/**
 * Lets the agent plan multi-step tasks that create the shop's business records and edit its
 * products, customers and suppliers. Everything stays inside the shop: nothing here sends a
 * message, moves money, deletes or reaches outside the shop. Every step waits for the shop owner's
 * approval (OWNER_EVERY_WRITE), and only the owner can start a task in it (business-task-routes.ts).
 */
export const businessRecordsEnvironment: BusinessEnvironmentManifest = {
  id: "grogoni.business.records",
  version: "1.1.0",
  name: "Business Records",
  description:
    "Create the shop's products, customers, suppliers, invoice drafts, sales and purchases, and edit its products, customers and suppliers. Every step waits for the owner's approval.",
  domain: "business",
  capabilities: Object.keys(businessRecordTables) as BusinessRecordCapability[],
  observationSchema: {
    version: "1.1.0",
    records: "committed-record-by-returned-id",
    edits: "committed-record-matches-requested-details",
    approval: "owner-claimed-exact-action"
  },
  verificationPolicyId: businessRecordsVerificationPolicyId,
  evaluationPolicyId: businessRecordsEvaluationPolicyId,
  executionMode: "LIVE",
  approval: "OWNER_EVERY_WRITE",
  status: "ACTIVE"
};

/**
 * The first, create-only version. It stays registered so tasks pinned to it keep running and
 * verifying exactly as they were planned; new tasks use the version above.
 */
export const businessRecordsEnvironmentV1: BusinessEnvironmentManifest = {
  ...businessRecordsEnvironment,
  version: "1.0.0",
  description:
    "Create the shop's products, customers, suppliers, invoice drafts, sales and purchases. Every step waits for the owner's approval.",
  capabilities: [...createCapabilities],
  observationSchema: {
    version: "1.0.0",
    records: "committed-created-record-by-returned-id",
    approval: "owner-claimed-exact-action"
  }
};

const versions = [businessRecordsEnvironment, businessRecordsEnvironmentV1];

/** The Business Records manifest a task is pinned to, or null for any other environment. */
export function businessRecordsManifest(task: {
  environmentId: string;
  environmentVersion: string;
}): BusinessEnvironmentManifest | null {
  return (
    versions.find(
      (manifest) =>
        manifest.id === task.environmentId && manifest.version === task.environmentVersion
    ) ?? null
  );
}

export function isBusinessRecordCapability(name: string): name is BusinessRecordCapability {
  return Object.hasOwn(businessRecordTables, name);
}
