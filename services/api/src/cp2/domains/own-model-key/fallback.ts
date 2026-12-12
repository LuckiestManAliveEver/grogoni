import type { OwnModelKeyPause } from "@grogoni/shared-types";

import { ModelRuntimeError, type ModelRuntimeAdapter } from "../../../inference/model-runtime.js";

/** Provider answers that mean the owner's key itself is the problem (hosted-http.ts codes). */
const pauseReasons: Record<string, OwnModelKeyPause> = {
  PROVIDER_AUTH_FAILED: "rejected",
  PROVIDER_CREDITS_EXHAUSTED: "out_of_credit"
};

/**
 * The owner's key for a shop's chat (docs/agents/own-model-key.md). When OpenRouter refuses the key
 * or it is out of credit, the key pauses itself (the owner is told) and this same reply is made on
 * the platform's model, so a customer is never left without an answer. Other failures (a timeout,
 * a provider outage) are the provider's, not the key's, and pass through unchanged.
 */
export function withOwnKeyFallback(input: {
  own: ModelRuntimeAdapter;
  platform: ModelRuntimeAdapter | undefined;
  pause: (reason: OwnModelKeyPause) => void;
}): ModelRuntimeAdapter {
  const { own, platform } = input;
  return {
    provider: own.provider,
    executionTarget: own.executionTarget,
    canRun: (context) => own.canRun(context),
    healthCheck: (context) => own.healthCheck(context),
    async generate(request) {
      try {
        return await own.generate(request);
      } catch (error) {
        const reason = error instanceof ModelRuntimeError ? pauseReasons[error.code] : undefined;
        if (reason === undefined) throw error;
        input.pause(reason);
        if (platform === undefined) throw error;
        return platform.generate(request);
      }
    }
  };
}
