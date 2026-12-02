import type { MarketplaceParticipantRole } from "@grogoni/shared-types";

/**
 * What each participant role does next once onboarding is complete. Plain pointers to features
 * that already exist; nothing here grants access (sales reps join a shop only through the owner's
 * staff invitation, and an external agent needs an access token the owner creates).
 */
const guidance: Record<MarketplaceParticipantRole, string> = {
  customer: "To buy, ask me for anything; I search every shop on Grogoni for you.",
  photo_seller:
    "To add products, send your shop's assistant a photo or a receipt; it reads them for you.",
  small_business:
    "Tell your shop's assistant about stock, sales and payments in your own words; it keeps the records.",
  reseller:
    "To stock up, browse other shops' shared catalogues while adding products, and copy what you resell.",
  online_business:
    "Share your shop's storefront link from its settings wherever you already sell online.",
  sales_representative:
    "To work for a shop, ask its owner to invite you as staff; the invitation appears here.",
  external_agent:
    "To connect an agent, the shop owner creates an access token under Agent model settings, MCP access."
};

export function onboardingRoleGuidance(roles: readonly MarketplaceParticipantRole[]): string[] {
  const ordered = (Object.keys(guidance) as MarketplaceParticipantRole[]).filter((role) =>
    roles.includes(role)
  );
  return (ordered.length ? ordered : (["customer"] as MarketplaceParticipantRole[])).map(
    (role) => guidance[role]
  );
}
