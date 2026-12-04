/**
 * What a buyer, or a buyer's agent, may know about the authority a shop gave its agent, published
 * with every public storefront (docs/marketplace/agent-mandates.md).
 *
 * Booleans only. A shop's discount ceiling, credit days or standing delegations would undercut
 * its own negotiation if published, so they stay private to the shop.
 */
export interface PublicAgentMandate {
  /** The shop let its agent negotiate price, within a limit it keeps private. */
  negotiates: boolean;
  /** The shop let its agent agree to pay-later terms, within a limit it keeps private. */
  offersCredit: boolean;
  /** The shop let its agent offer a substitute when something is out of stock. */
  substitutesOutOfStock: boolean;
  /**
   * Platform rule, not shop policy: these actions can never be delegated to the agent, so a
   * person at the shop confirms each one (docs/agents/delegated-authority.md). Empty for a shop
   * with no people, such as Grogoni Shop, which the Marketplace Agent runs and which takes no
   * payment.
   */
  confirmedByShopStaff: readonly PublicAgentStaffGate[];
}

export const publicAgentStaffGates = [
  "payments",
  "messages_outside_shop",
  "deletions",
  "supplier_orders"
] as const;

export type PublicAgentStaffGate = (typeof publicAgentStaffGates)[number];

/** The policy fields a public mandate is derived from. Nothing else is read. */
export interface PublicAgentMandateSource {
  negotiationAllowed: boolean;
  creditSalesAllowed: boolean;
  substituteOutOfStockAllowed: boolean;
}

export function publicAgentMandate(
  policy: PublicAgentMandateSource,
  shop: { staffed: boolean } = { staffed: true }
): PublicAgentMandate {
  return {
    negotiates: policy.negotiationAllowed === true,
    offersCredit: policy.creditSalesAllowed === true,
    substitutesOutOfStock: policy.substituteOutOfStockAllowed === true,
    confirmedByShopStaff: shop.staffed ? publicAgentStaffGates : []
  };
}
