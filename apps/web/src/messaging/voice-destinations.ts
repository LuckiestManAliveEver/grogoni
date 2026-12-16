/*
 * Where a voice call can take the person, kept apart from the phrase tables
 * (voice-navigation.ts, loaded with the call) so the app shell can decide what is open to whom
 * without loading them.
 */

/**
 * The shop owner's four modules (once the tabs of the retired bottom bar): Leo (today's summary),
 * Kazi (jobs), Duka (the Shop Hub) and Mimi (settings). On the seller canvas they are asked for,
 * never tapped (docs/frontend/frontend.md, "Seller canvas").
 */
export type MerchantTab = "leo" | "kazi" | "duka" | "mimi";

/** Where a call can take the person: a screen, one of the shop owner's modules, or the chat. */
export type VoiceDestination =
  | "chat"
  | "today"
  | "jobs"
  | "shop"
  | "settings"
  /** The owner's chats and contacts: the inbox, or on the seller canvas a card in the thread. */
  | "messages"
  /** A hands-free shop session of a chosen length: on the seller canvas's home only (PR 7). */
  | "session"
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

/** The shop owner's modules a call or a typed phrase can open. */
export const merchantTabForVoice = {
  today: "leo",
  jobs: "kazi",
  shop: "duka",
  settings: "mimi"
} as const satisfies Partial<Record<VoiceDestination, MerchantTab>>;

/**
 * What a call can open for this person now. The shop's screens are for a seller with a shop; the
 * owner's modules and messages only in the seller shell (`merchantTabs`, named after the retired
 * bar); "back to the chat" only while a screen is open.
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
    destination: Exclude<
      VoiceDestination,
      "chat" | "messages" | "session" | keyof typeof merchantTabForVoice
    >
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
      // A session is only offered on the canvas's home, which answers it with a card.
      if (destination === "session") return;
      if (destination !== "chat")
        input.openScreen(destination as Parameters<typeof input.openScreen>[0]);
      else if (input.screenShown) input.returnToChat();
    }
  };
}
