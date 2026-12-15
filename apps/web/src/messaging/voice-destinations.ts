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
  /** The owner's chats and contacts: the inbox, or on the seller canvas a card in the thread. */
  | "messages"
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
  | "notifications";

/** The shop owner's bottom-bar tabs a call can open. */
export const merchantTabForVoice = {
  today: "leo",
  jobs: "kazi",
  shop: "duka",
  settings: "mimi"
} as const satisfies Partial<Record<VoiceDestination, MerchantTab>>;

/**
 * What a call can open for this person now. The shop's screens are for a seller with a shop; the
 * bottom bar's tabs only where the bar is shown; "back to the chat" only while a screen is open.
 */
export function voiceDestinationsFor(input: {
  seller: boolean;
  hasShop: boolean;
  merchantTabs: boolean;
  screenOpen: boolean;
}): VoiceDestination[] {
  return [
    ...(input.screenOpen ? (["chat"] as const) : []),
    ...(input.merchantTabs ? (["today", "jobs", "shop", "settings", "messages"] as const) : []),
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
 * A tab goes through the bar; anything else first closes the jobs view and the shop hub.
 */
export function shellVoiceNavigation(input: {
  seller: boolean;
  hasShop: boolean;
  merchantTabs: boolean;
  /** A screen other than the chat is shown (not counting the jobs view or the shop hub). */
  screenShown: boolean;
  jobsOpen: boolean;
  shopHubOpen: boolean;
  selectMerchantTab(tab: MerchantTab): void;
  closeJobs(): void;
  closeShopHub(): void;
  returnToChat(): void;
  /** The owner's chats: the message inbox over the chat. */
  openMessages(): void;
  openScreen(
    destination: Exclude<VoiceDestination, "chat" | "messages" | keyof typeof merchantTabForVoice>
  ): void;
}): { available: VoiceDestination[]; go(destination: VoiceDestination): void } {
  return {
    available: voiceDestinationsFor({
      ...input,
      screenOpen: input.screenShown || input.jobsOpen || input.shopHubOpen
    }),
    go(destination) {
      if (Object.hasOwn(merchantTabForVoice, destination))
        return input.selectMerchantTab(
          merchantTabForVoice[destination as keyof typeof merchantTabForVoice]
        );
      if (input.jobsOpen) input.closeJobs();
      if (input.shopHubOpen) input.closeShopHub();
      if (destination === "messages") return input.openMessages();
      if (destination !== "chat")
        input.openScreen(destination as Parameters<typeof input.openScreen>[0]);
      else if (input.screenShown) input.returnToChat();
    }
  };
}
