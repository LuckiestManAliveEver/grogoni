/**
 * A shop's own model key (docs/agents/own-model-key.md): the owner may add their own OpenRouter
 * key so the shop's hosted model runs on their account instead of the platform's. Off by default;
 * only the owner adds it, turns it on or removes it. The key itself never leaves the server.
 */
export type OwnModelKeyProvider = "openrouter";

export interface OwnModelKeySummary {
  businessId: string;
  provider: OwnModelKeyProvider;
  /** A key is saved (encrypted on the server). */
  configured: boolean;
  /** The shop's hosted model uses the owner's key. False until the owner turns it on. */
  enabled: boolean;
  /** Last four characters, so the owner can tell which key is saved. */
  hint: string | null;
  updatedAt: string | null;
  /**
   * Why the shop stopped using the key by itself: OpenRouter refused it, or it ran out of credit
   * or hit its spending limit. The shop's chats then run on the platform's model until the owner
   * saves a key again (checked first). Null while the key is fine or not in use.
   */
  paused: OwnModelKeyPause | null;
}

export type OwnModelKeyPause = "rejected" | "out_of_credit";

/**
 * What OpenRouter says about the key, in US dollars. The spending cap is the key's own limit,
 * set by the owner on OpenRouter and enforced there; null fields are ones OpenRouter left out.
 */
export interface OwnModelKeySpend {
  limit: number | null;
  limitRemaining: number | null;
  /** How often the limit resets ("daily", "weekly", "monthly"), or null if it never does. */
  limitReset: string | null;
  usageDaily: number | null;
  usageMonthly: number | null;
}

export interface OwnModelKeyInput {
  /** A new key to save; omit to keep the saved one. */
  apiKey?: string;
  enabled: boolean;
}

/** GET /businesses/:id/own-model-key/spend: OpenRouter's answer about the saved key. */
export interface OwnModelKeySpendResponse {
  status: "accepted" | "rejected" | "unreachable";
  spend: OwnModelKeySpend | null;
  /** The provider's page for setting the key's spending limit. */
  manageUrl: string;
}
