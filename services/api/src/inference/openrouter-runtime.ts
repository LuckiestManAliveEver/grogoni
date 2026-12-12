import { createHash } from "node:crypto";
import {
  createOpenRouterModelAdapter,
  defaultOpenRouterImageReasoningEffort,
  defaultOpenRouterProviderSort,
  defaultOpenRouterReasoningEffort,
  lunaModel,
  openRouterProviderSorts,
  openRouterReasoningEfforts
} from "./openrouter-model-runtime.js";
import {
  createOpenRouterJsonCompletion,
  type JsonCompletion
} from "./openrouter-json-completion.js";

import type { ModelRuntimeAdapter } from "./model-runtime.js";

const loggedImageConfigurationErrors = new Set<string>();

/** A server-held key serves only operator-configured model IDs, never arbitrary request URLs. */
export function createOpenRouterRuntime(environment: NodeJS.ProcessEnv = process.env) {
  const models: Record<string, string> = environment.OPENROUTER_MODELS
    ? JSON.parse(environment.OPENROUTER_MODELS)
    : { "gpt-6-luna": "openai/gpt-6-luna" };
  if (
    !models ||
    typeof models !== "object" ||
    Array.isArray(models) ||
    Object.entries(models).some(([id, model]) => !id || typeof model !== "string" || !model.trim())
  )
    throw new Error("OPENROUTER_MODELS must map catalog IDs to OpenRouter model IDs.");
  const maxOutputTokens = Number(environment.OPENROUTER_MAX_OUTPUT_TOKENS ?? 2048);
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 16384)
    throw new Error("OPENROUTER_MAX_OUTPUT_TOKENS must be between 128 and 16384.");
  const reasoningEffort = readSetting(
    environment,
    "OPENROUTER_REASONING_EFFORT",
    openRouterReasoningEfforts,
    defaultOpenRouterReasoningEffort
  );
  // Only image calls read this, so a bad value fails image calls alone, never chat or daemons.
  let imageReasoningEffort = defaultOpenRouterImageReasoningEffort;
  let imageConfigurationError: string | undefined;
  try {
    imageReasoningEffort = readSetting(
      environment,
      "LUNA_RECEIPT_REASONING_EFFORT",
      openRouterReasoningEfforts,
      defaultOpenRouterImageReasoningEffort
    );
  } catch (error) {
    imageConfigurationError = (error as Error).message;
    // Once per process: the receipt reader builds a runtime per request.
    if (!loggedImageConfigurationErrors.has(imageConfigurationError)) {
      loggedImageConfigurationErrors.add(imageConfigurationError);
      console.error(
        JSON.stringify({
          event: "openrouter_image_configuration_invalid",
          message: imageConfigurationError
        })
      );
    }
  }
  const providerSort = readSetting(
    environment,
    "OPENROUTER_PROVIDER_SORT",
    openRouterProviderSorts,
    defaultOpenRouterProviderSort
  );
  const adapters = new Map<string, ModelRuntimeAdapter>();
  const ownKeyAdapters = new Map<string, ModelRuntimeAdapter>();
  /**
   * One configured model on a shop owner's own key (docs/agents/own-model-key.md). Only ids in
   * OPENROUTER_MODELS, exactly as with the server-held key; cached per model and key.
   */
  const resolveWithKey = (input: { modelId: string; apiKey: string }) => {
    if (!Object.hasOwn(models, input.modelId) || input.apiKey.trim() === "") return undefined;
    const cacheKey = `${input.modelId}\u0000${createHash("sha256").update(input.apiKey).digest("hex")}`;
    let adapter = ownKeyAdapters.get(cacheKey);
    if (!adapter) {
      if (ownKeyAdapters.size >= 256) ownKeyAdapters.clear();
      adapter = createOpenRouterModelAdapter({
        modelId: input.modelId,
        providerModelId: models[input.modelId]!,
        apiKey: input.apiKey.trim(),
        maxOutputTokens,
        reasoningEffort,
        imageReasoningEffort,
        ...(imageConfigurationError === undefined ? {} : { imageConfigurationError }),
        providerSort,
        billedTo: "owner_key"
      });
      ownKeyAdapters.set(cacheKey, adapter);
    }
    return adapter;
  };
  return {
    catalog() {
      return Object.entries(models).map(([id, providerModelId]) => ({
        ...lunaModel,
        id,
        label: id === lunaModel.id ? lunaModel.label : providerModelId,
        description:
          "Operator-configured hosted model served through the existing OpenRouter provider.",
        canonicalModelId: providerModelId,
        modelCardUrl: `https://openrouter.ai/${providerModelId}`,
        recommended: id === lunaModel.id,
        contextWindow: null,
        available: Boolean(environment.OPENROUTER_API_KEY?.trim())
      }));
    },
    resolve(input: { modelId: string; executionTarget: string; ownApiKey?: string }) {
      if (input.executionTarget !== "backend" || !Object.hasOwn(models, input.modelId))
        return undefined;
      if (input.ownApiKey !== undefined)
        return resolveWithKey({ modelId: input.modelId, apiKey: input.ownApiKey });
      let adapter = adapters.get(input.modelId);
      if (!adapter) {
        adapter = createOpenRouterModelAdapter({
          modelId: input.modelId,
          providerModelId: models[input.modelId]!,
          apiKey: environment.OPENROUTER_API_KEY?.trim() ?? "",
          maxOutputTokens,
          reasoningEffort,
          imageReasoningEffort,
          ...(imageConfigurationError === undefined ? {} : { imageConfigurationError }),
          providerSort
        });
        adapters.set(input.modelId, adapter);
      }
      return adapter;
    },
    resolveWithKey,
    /**
     * A plain structured call (openrouter-json-completion.ts) to one configured catalog model, with
     * the same server-held key. Undefined when the model is not mapped in OPENROUTER_MODELS.
     */
    jsonCompletion(modelId: string): JsonCompletion | undefined {
      if (!Object.hasOwn(models, modelId)) return undefined;
      return createOpenRouterJsonCompletion({
        modelId,
        providerModelId: models[modelId]!,
        apiKey: environment.OPENROUTER_API_KEY?.trim() ?? "",
        providerSort
      });
    }
  };
}

/**
 * One enumerated setting: trimmed and lower-cased; unset or blank means the default (a blank
 * secret never silently picks some other value); anything else outside the list fails at startup.
 */
function readSetting<T extends string>(
  environment: NodeJS.ProcessEnv,
  name: string,
  allowed: readonly T[],
  fallback: T
): T {
  const raw = environment[name]?.trim().toLowerCase() ?? "";
  if (raw === "") return fallback;
  if (!(allowed as readonly string[]).includes(raw))
    throw new Error(`${name} must be one of ${allowed.join(", ")}.`);
  return raw as T;
}
