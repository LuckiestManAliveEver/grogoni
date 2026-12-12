import { createHmac } from "node:crypto";
import { repositoryDefaultRuntimePolicy } from "@grogoni/shared-types";
import type { JsonCompletion } from "../inference/openrouter-json-completion.js";
import { createOpenRouterRuntime } from "../inference/openrouter-runtime.js";

/**
 * Live host settings (docs/commerce/live-host.md), read from the environment by both APIs.
 *
 * LIVE_HOST_ENABLED=true turns live hosts on for every storefront whose owner set one up. It also
 * needs FAL_KEY (a fal key with access to minimax/h3-max/director, which bills about $0.08 per
 * streamed second with a 60 second minimum per session) and the OpenRouter key and model the rest
 * of the platform uses for the showrunner.
 */
export interface LiveHostConfiguration {
  enabled: boolean;
  /** Why live hosts are off; null when on. */
  disabledReason: string | null;
  falKey: string;
  /** Signs and checks tickets. */
  ticketKey: Buffer;
  /** Background clips, written a clip ahead. */
  background: JsonCompletion | null;
  /** Answers to viewers, where a viewer is waiting. */
  answer: JsonCompletion | null;
  resolution: "480p" | "768p" | "1080p";
  /** Each host stops after this long; the client enforces it and the ticket expires after. */
  maxSeconds: number;
  ticketTtlMs: number;
}

function whole(raw: string | undefined, fallback: number, min: number, max: number, name: string) {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return value;
}

export function readLiveHostConfiguration(
  environment: NodeJS.ProcessEnv = process.env
): LiveHostConfiguration {
  const falKey = environment.FAL_KEY?.trim() ?? "";
  const explicitSecret = environment.LIVE_HOST_TICKET_SECRET?.trim() ?? "";
  // A dedicated secret when set; otherwise derived from the fal key, which is already secret and
  // already required. Without either, nothing can be signed and live hosts are off.
  const ticketKey = createHmac("sha256", explicitSecret || falKey || "unset")
    .update("grogoni-live-host-ticket-v1")
    .digest();
  const resolutionRaw = environment.LIVE_HOST_RESOLUTION?.trim().toLowerCase() || "768p";
  if (!["480p", "768p", "1080p"].includes(resolutionRaw))
    throw new Error("LIVE_HOST_RESOLUTION must be 480p, 768p or 1080p.");
  const maxSeconds = whole(environment.LIVE_HOST_MAX_SECONDS, 90, 60, 900, "LIVE_HOST_MAX_SECONDS");
  const base = {
    falKey,
    ticketKey,
    resolution: resolutionRaw as LiveHostConfiguration["resolution"],
    maxSeconds,
    // Long enough to watch several hosts in a row; short enough that a leaked ticket soon dies.
    ticketTtlMs:
      whole(environment.LIVE_HOST_TICKET_MINUTES, 20, 5, 120, "LIVE_HOST_TICKET_MINUTES") * 60_000
  };
  const off = (reason: string): LiveHostConfiguration => ({
    ...base,
    enabled: false,
    disabledReason: reason,
    background: null,
    answer: null
  });
  if (!/^(1|true|yes|on)$/iu.test(environment.LIVE_HOST_ENABLED?.trim() ?? ""))
    return off("LIVE_HOST_ENABLED is not true");
  if (falKey === "") return off("FAL_KEY is not set");
  if ((environment.OPENROUTER_API_KEY ?? "").trim() === "")
    return off("OPENROUTER_API_KEY is not set");
  const platformModel =
    environment.PLATFORM_DEFAULT_MODEL_ID?.trim() || repositoryDefaultRuntimePolicy.modelId;
  const runtime = createOpenRouterRuntime(environment);
  const backgroundModel = environment.LIVE_HOST_MODEL_ID?.trim() || platformModel;
  const answerModel = environment.LIVE_HOST_ANSWER_MODEL_ID?.trim() || backgroundModel;
  const background = runtime.jsonCompletion(backgroundModel);
  const answer = runtime.jsonCompletion(answerModel);
  if (background === undefined)
    return off(`live host model "${backgroundModel}" is not mapped in OPENROUTER_MODELS`);
  if (answer === undefined)
    return off(`live host answer model "${answerModel}" is not mapped in OPENROUTER_MODELS`);
  return { ...base, enabled: true, disabledReason: null, background, answer };
}

let cached: { key: string; configuration: LiveHostConfiguration } | null = null;

/** The configuration for process.env, read again only when a setting it uses changes. */
export function liveHostConfiguration(): LiveHostConfiguration {
  const key = JSON.stringify(
    Object.entries(process.env)
      .filter(
        ([name]) =>
          name.startsWith("LIVE_HOST_") ||
          name.startsWith("OPENROUTER_") ||
          name === "FAL_KEY" ||
          name === "PLATFORM_DEFAULT_MODEL_ID"
      )
      .sort(([left], [right]) => left.localeCompare(right))
  );
  if (cached?.key === key) return cached.configuration;
  let configuration: LiveHostConfiguration;
  try {
    configuration = readLiveHostConfiguration(process.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid";
    console.error(JSON.stringify({ event: "live_host_configuration_invalid", message }));
    configuration = {
      enabled: false,
      disabledReason: message,
      falKey: "",
      ticketKey: Buffer.alloc(32),
      background: null,
      answer: null,
      resolution: "768p",
      maxSeconds: 90,
      ticketTtlMs: 20 * 60_000
    };
  }
  cached = { key, configuration };
  return configuration;
}
