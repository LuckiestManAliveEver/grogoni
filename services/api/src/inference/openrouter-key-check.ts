import type { OwnModelKeySpend } from "@grogoni/shared-types";

import { hostedJsonRequest } from "./hosted-http.js";
import { ModelRuntimeError } from "./model-runtime.js";

/**
 * Asks OpenRouter about one key (GET /api/v1/key): whether it is accepted, and its spending limit
 * and spend so far. Used for a shop owner's own model key (docs/agents/own-model-key.md) when it is
 * saved or turned on, and to show the owner what it has spent. Never logs or returns the key.
 */
export type OwnModelKeyCheck =
  | { status: "accepted"; spend: OwnModelKeySpend }
  | { status: "rejected" }
  | { status: "unreachable" };

export type OwnModelKeyChecker = (apiKey: string) => Promise<OwnModelKeyCheck>;

const keyInfoUrl = new URL("https://openrouter.ai/api/v1/key");
/** Where the owner sets the key's spending limit. Sent by the server so the app names no provider. */
export const openRouterKeysUrl = "https://openrouter.ai/settings/keys";

function money(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function createOpenRouterKeyChecker(request?: typeof fetch): OwnModelKeyChecker {
  return async (apiKey) => {
    try {
      const body = (await hostedJsonRequest({
        url: keyInfoUrl,
        timeoutMs: 10_000,
        ...(request === undefined ? {} : { request }),
        init: { method: "GET", headers: { authorization: `Bearer ${apiKey}` } }
      })) as { data?: Record<string, unknown> } | null;
      const data = body?.data ?? {};
      return {
        status: "accepted",
        spend: {
          limit: money(data.limit),
          limitRemaining: money(data.limit_remaining),
          limitReset: typeof data.limit_reset === "string" ? data.limit_reset : null,
          usageDaily: money(data.usage_daily),
          usageMonthly: money(data.usage_monthly)
        }
      };
    } catch (error) {
      if (
        error instanceof ModelRuntimeError &&
        (error.code === "PROVIDER_AUTH_FAILED" || error.code === "PROVIDER_REQUEST_REJECTED")
      )
        return { status: "rejected" };
      return { status: "unreachable" };
    }
  };
}

export const checkOpenRouterKey: OwnModelKeyChecker = (apiKey) =>
  createOpenRouterKeyChecker()(apiKey);
