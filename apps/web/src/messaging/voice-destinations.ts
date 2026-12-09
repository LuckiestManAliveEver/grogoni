import type { MerchantTab } from "../MerchantTabBar";

/*
 * Where a voice call can take the person, kept apart from the phrase tables
 * (voice-navigation.ts, loaded with the call) so the app shell can decide what is open to whom
 * without loading them.
 */

/** Where a call can take the person: a screen, a tab of the shop owner's bar, or the chat. */
export type VoiceDestination =
  | "chat"
  | "today"
  | "jobs"
  | "shop"
  | "settings"
  | "products"
  | "suppliers"
  | "customers"
  | "pos"
  | "invoices"
  | "payments"
  | "network"
  | "imports"
  | "logistics"
  | "reports"
  | "notifications"
  | "marketplace"
  | "messages"
  | "menu";

/**
 * A buyer's places, each opened over the chat in the buyer's own (marketplace) mode. A buyer who
 * owns a shop also has "go to my shop" and settings, as the menu offers; both move to seller mode
 * in the same conversation, so a call goes on (with the shop's assistant).
 */
export const buyerDestinations = ["marketplace", "messages", "menu"] as const;
export type BuyerDestination = (typeof buyerDestinations)[number];

/** The shop owner's bottom-bar tabs a call can open. */
export const merchantTabForVoice = {
  today: "leo",
  jobs: "kazi",
  shop: "duka",
  settings: "mimi"
} as const satisfies Partial<Record<VoiceDestination, MerchantTab>>;

/**
 * What a call can open for this person now. The shop's screens are for a seller with a shop; the
 * bottom bar's tabs only where the bar is shown; the marketplace, messages and menu for a buyer (and
 * their shop and settings, when they own one);
 * "back to the chat" only while a screen is open.
 */
export function voiceDestinationsFor(input: {
  seller: boolean;
  buyer?: boolean;
  hasShop: boolean;
  merchantTabs: boolean;
  screenOpen: boolean;
}): VoiceDestination[] {
  return [
    ...(input.screenOpen ? (["chat"] as const) : []),
    ...(input.buyer ? buyerDestinations : []),
    ...(input.buyer && input.hasShop ? (["shop", "settings"] as const) : []),
    ...(input.merchantTabs ? (["today", "jobs", "shop", "settings"] as const) : []),
    ...(input.seller && input.hasShop
      ? ([
          "products",
          "suppliers",
          "customers",
          "pos",
          "invoices",
          "payments",
          "network",
          "imports",
          "logistics",
          "reports",
          "notifications"
        ] as const)
      : [])
  ];
}

/**
 * The app shell's side of navigating by voice: what is open to this person and how to get there.
 * A tab goes through the bar; anything else first closes whatever is open over the chat.
 */
export function shellVoiceNavigation(input: {
  seller: boolean;
  /** In the buyer's (marketplace) mode, with its menu rather than the shop owner's bar. */
  buyer: boolean;
  hasShop: boolean;
  merchantTabs: boolean;
  /** A screen other than the chat is shown (not counting the jobs view or the shop hub). */
  screenShown: boolean;
  jobsOpen: boolean;
  shopHubOpen: boolean;
  /** The buyer's marketplace, message history or menu is open over the chat. */
  buyerPlaceOpen: boolean;
  selectMerchantTab(tab: MerchantTab): void;
  closeJobs(): void;
  closeShopHub(): void;
  closeBuyerPlaces(): void;
  returnToChat(): void;
  openScreen(
    destination: Exclude<
      VoiceDestination,
      "chat" | BuyerDestination | keyof typeof merchantTabForVoice
    >
  ): void;
  openBuyerPlace(destination: BuyerDestination): void;
}): { available: VoiceDestination[]; go(destination: VoiceDestination): void } {
  return {
    available: voiceDestinationsFor({
      ...input,
      screenOpen: input.screenShown || input.jobsOpen || input.shopHubOpen || input.buyerPlaceOpen
    }),
    go(destination) {
      if (Object.hasOwn(merchantTabForVoice, destination))
        return input.selectMerchantTab(
          merchantTabForVoice[destination as keyof typeof merchantTabForVoice]
        );
      if (input.jobsOpen) input.closeJobs();
      if (input.shopHubOpen) input.closeShopHub();
      if (input.buyerPlaceOpen) input.closeBuyerPlaces();
      if ((buyerDestinations as readonly string[]).includes(destination))
        input.openBuyerPlace(destination as BuyerDestination);
      else if (destination !== "chat")
        input.openScreen(destination as Parameters<typeof input.openScreen>[0]);
      else if (input.screenShown) input.returnToChat();
    }
  };
}
