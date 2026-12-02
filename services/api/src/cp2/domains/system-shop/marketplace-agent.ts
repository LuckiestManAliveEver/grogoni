import { commerceAddressFromGrogoniId } from "../../text-normalization.js";
import { systemShop } from "./catalogue.js";

/**
 * How any shop agent, person, external agent or MCP client finds the marketplace's own agent
 * without importing a contact or relying on a model's memory: a fixed, versioned descriptor served
 * at `GET /public/marketplace-agent` (Node and Edge; the Edge copy in
 * supabase/functions/api/public-routes.ts is kept identical by tests/system-shop.test.ts).
 *
 * Grogoni Shop works at the marketplace level only. The descriptor says so: its capabilities are
 * discovery, the shared catalogue, first-time onboarding and marketplace advertising, and it
 * declares that it holds no authority over any other shop.
 */
export const marketplaceAgentDescriptor = Object.freeze({
  kind: "grogoni.marketplace_agent",
  version: 1,
  shop: Object.freeze({
    businessId: systemShop.businessId,
    name: systemShop.name,
    handle: `@${systemShop.handle}`,
    grogoniId: systemShop.grogoniId,
    commerceAddress: commerceAddressFromGrogoniId(systemShop.grogoniId),
    storefrontPath: `/s/${systemShop.grogoniId}`,
    legacyGrogoniIds: Object.freeze([...systemShop.legacyGrogoniIds]),
    verified: true,
    ownership: "platform"
  }),
  agent: Object.freeze({
    name: systemShop.operatorDisplayName,
    role: systemShop.agentRole,
    level: "marketplace"
  }),
  capabilities: Object.freeze([
    "marketplace.discovery",
    "marketplace.shared_catalogue",
    "marketplace.onboarding",
    "marketplace.advertising"
  ]),
  restrictions: Object.freeze([
    "no_shop_management",
    "no_private_shop_records",
    "not_a_transaction_intermediary"
  ])
});

export type MarketplaceAgentDescriptor = typeof marketplaceAgentDescriptor;

/**
 * The fixed line every shop agent's identity rules carry, so it can always name and point to the
 * marketplace agent (and knows it holds no authority over the shop).
 */
export const marketplaceAgentIdentityLine =
  `The marketplace's own shop is ${systemShop.name} (${marketplaceAgentDescriptor.shop.handle}, ` +
  `${marketplaceAgentDescriptor.shop.commerceAddress}). Point people there to discover other ` +
  `shops, the shared catalogue or how Grogoni works. It has no authority over this shop.`;
