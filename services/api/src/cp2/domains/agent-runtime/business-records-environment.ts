import type { BusinessEnvironmentManifest, RuntimeToolName } from "@grogoni/tool-core";

/**
 * Where each capability's created record is committed, so verification can reread it by the id
 * the tool returned. Every capability of the environment must be listed here: a record that
 * cannot be reread cannot be verified, and an unverified step never completes a task.
 */
export const businessRecordTables = {
  "product.create": "cp2_products",
  "customer.create": "cp2_customers",
  "supplier.create": "cp2_suppliers",
  "invoice.draft": "cp2_invoices",
  "sale.record": "cp2_sale_records",
  "purchase.record": "cp2_purchase_records"
} as const satisfies Partial<Record<RuntimeToolName, string>>;

export type BusinessRecordCapability = keyof typeof businessRecordTables;

export const businessRecordsVerificationPolicyId = "grogoni.business.records.created.v1";
export const businessRecordsEvaluationPolicyId = "grogoni.business.records.outcomes.v1";

/**
 * Lets the agent plan multi-step tasks that create any of the shop's own business records. It
 * creates records inside the shop only: nothing here sends a message, moves money, deletes or
 * reaches outside the shop. Every step waits for the shop owner's approval (OWNER_EVERY_WRITE),
 * and only the owner can start a task in it (business-task-routes.ts).
 */
export const businessRecordsEnvironment: BusinessEnvironmentManifest = {
  id: "grogoni.business.records",
  version: "1.0.0",
  name: "Business Records",
  description:
    "Create the shop's products, customers, suppliers, invoice drafts, sales and purchases. Every step waits for the owner's approval.",
  domain: "business",
  capabilities: Object.keys(businessRecordTables) as BusinessRecordCapability[],
  observationSchema: {
    version: "1.0.0",
    records: "committed-created-record-by-returned-id",
    approval: "owner-claimed-exact-action"
  },
  verificationPolicyId: businessRecordsVerificationPolicyId,
  evaluationPolicyId: businessRecordsEvaluationPolicyId,
  executionMode: "LIVE",
  approval: "OWNER_EVERY_WRITE",
  status: "ACTIVE"
};

export function isBusinessRecordCapability(name: string): name is BusinessRecordCapability {
  return Object.hasOwn(businessRecordTables, name);
}
