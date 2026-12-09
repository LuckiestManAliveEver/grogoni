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
