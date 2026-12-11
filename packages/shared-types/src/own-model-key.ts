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
}

export interface OwnModelKeyInput {
  /** A new key to save; omit to keep the saved one. */
  apiKey?: string;
  enabled: boolean;
}
