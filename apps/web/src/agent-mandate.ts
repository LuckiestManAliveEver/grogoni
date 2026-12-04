import type { PublicAgentMandate, PublicAgentStaffGate } from "@grogoni/shared-types";

/**
 * How a shop agent's public mandate reads to a buyer (docs/marketplace/agent-mandates.md). The
 * mandate is booleans only, so this copy never names a discount or a credit limit.
 */
export const staffGateLabels: Record<PublicAgentStaffGate, string> = {
  payments: "Taking or recording a payment",
  messages_outside_shop: "Messaging anyone outside the shop",
  deletions: "Deleting a record",
  supplier_orders: "Ordering from a supplier"
};

/** What the shop let its agent agree to, in a few words, for a directory card. */
export function agentMandateSummary(mandate: PublicAgentMandate): string {
  const can = [
    mandate.negotiates ? "negotiate" : null,
    mandate.offersCredit ? "offer credit" : null,
    mandate.substitutesOutOfStock ? "suggest substitutes" : null
  ].filter((item): item is string => item !== null);
  if (can.length === 0) return "Its agent quotes catalogue prices";
  const last = can.pop()!;
  return `Its agent can ${can.length === 0 ? last : `${can.join(", ")} and ${last}`}`;
}

/** The platform's promise about what always waits for a person at the shop. */
export function staffGateSentence(mandate: PublicAgentMandate): string | null {
  if (mandate.confirmedByShopStaff.length === 0) return null;
  return mandate.confirmedByShopStaff.includes("payments")
    ? "A person at the shop confirms every payment"
    : "A person at the shop confirms the important steps";
}
