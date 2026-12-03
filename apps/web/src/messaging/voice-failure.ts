import { ApiRequestError } from "../lib/api";

/**
 * Why one spoken turn failed, by pipeline stage. Every failure gets one of these instead of a
 * blanket "Didn't catch that": what the person hears, whether the same recording is retried, and
 * what the diagnostics beacon records all follow from it. Never carries audio or words.
 */
export type VoiceFailureCategory =
  | "mic_denied"
  | "mic_unavailable"
  | "recording_failed"
  | "empty_recording"
  | "unsupported_format"
  | "unmeasurable_audio"
  | "audio_too_long"
  | "no_speech"
  | "offline"
  | "network"
  | "auth"
  | "provider_config"
  | "rate_limited"
  | "quota"
  | "provider_timeout"
  | "provider_failed"
  | "usage_store"
  | "agent_failed"
  | "agent_timeout"
  | "send_failed"
  | "tts_failed"
  | "playback_rejected"
  | "unknown";

export const voiceFailureCategories: readonly VoiceFailureCategory[] = [
  "mic_denied",
  "mic_unavailable",
  "recording_failed",
  "empty_recording",
  "unsupported_format",
  "unmeasurable_audio",
  "audio_too_long",
  "no_speech",
  "offline",
  "network",
  "auth",
  "provider_config",
  "rate_limited",
  "quota",
  "provider_timeout",
  "provider_failed",
  "usage_store",
  "agent_failed",
  "agent_timeout",
  "send_failed",
  "tts_failed",
  "playback_rejected",
  "unknown"
];

/**
 * Whether sending the same recording again can help. A retry never re-bills: the server releases
 * a failed call's quota reservation, and only failures where no transcript was produced qualify.
 */
export function retriesSameRecording(category: VoiceFailureCategory): boolean {
  return (
    category === "network" ||
    category === "provider_timeout" ||
    category === "provider_failed" ||
    category === "usage_store"
  );
}

/**
 * Failures no retry in this call can fix: the call says why and ends. Being offline is not one:
 * the call waits for the connection with the turn kept (conversation-voice.ts reconnecting).
 */
export function endsCall(category: VoiceFailureCategory): boolean {
  return (
    category === "mic_denied" ||
    category === "mic_unavailable" ||
    category === "auth" ||
    category === "provider_config" ||
    category === "quota"
  );
}

const timeoutPattern = /code=-1001|timed out|timeout/u;
const networkPattern =
  /nsurlerrordomain|code=-100[0-9]|code=-120[0-9]|network request failed|failed to fetch|load failed|network error|offline|not connected to the internet/u;

/** Classifies a failed POST /v1/voice/transcribe (or a transport error before it answered). */
export function classifyTranscriptionFailure(error: unknown): VoiceFailureCategory {
  if (error instanceof ApiRequestError) {
    switch (error.code) {
      case "voice_unavailable":
        return "provider_config";
      case "voice_quota_exceeded":
        return "quota";
      case "voice_rate_limited":
        return "rate_limited";
      case "voice_audio_unsupported":
        return "unsupported_format";
      case "voice_audio_invalid":
        return "unmeasurable_audio";
      case "voice_audio_too_long":
      case "voice_audio_too_large":
        return "audio_too_long";
      case "voice_usage_unavailable":
        return "usage_store";
      case "voice_provider_failed":
        return "provider_failed";
      case "auth_required":
        return "auth";
    }
    if (error.status === 401 || error.status === 403) return "auth";
    if (error.status === 408 || error.status === 504) return "provider_timeout";
    if (error.status === 429) return "rate_limited";
    if (error.status >= 500) return "provider_failed";
  }
  const name = (error as { name?: unknown } | null)?.name;
  const message = (error instanceof Error ? error.message : String(error ?? "")).toLowerCase();
  if (name === "TimeoutError" || timeoutPattern.test(message)) return "provider_timeout";
  // By message only: a browser's failed fetch says so ("Failed to fetch", "Load failed",
  // "NetworkError"). Any other TypeError is a bug, not a lost connection, and must not tell the
  // person their connection dropped.
  if (networkPattern.test(message)) return "network";
  return "unknown";
}

/** Classifies a getUserMedia / MediaRecorder start failure. */
export function classifyMicrophoneFailure(error: unknown): VoiceFailureCategory {
  const reason = (error as { reason?: unknown } | null)?.reason;
  if (reason === "denied") return "mic_denied";
  if (reason === "unsupported") return "mic_unavailable";
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "mic_denied";
  if (name === "NotFoundError" || name === "NotReadableError" || name === "OverconstrainedError")
    return "mic_unavailable";
  return "recording_failed";
}

/** A short random id for one spoken turn, sent as x-request-id so server logs can be joined. */
export function newVoiceTurnId(): string {
  const random =
    globalThis.crypto?.randomUUID?.().replace(/-/gu, "") ??
    `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `voice-${random.slice(0, 24)}`;
}

/**
 * Records a turn's measures for the client-timings beacon (client-timings.ts): durations and a
 * failure category under the turn id, never audio or words. performance.measure is a no-op where
 * unsupported.
 */
export function markVoiceTiming(
  name:
    | "voice.end_of_turn_ms"
    | "voice.transcribe_ms"
    | "voice.first_audio_ms"
    | "voice.first_heard_ms"
    | "voice.full_turn_ms"
    | "voice.turn_failed",
  turnId: string,
  ms: number,
  category?: VoiceFailureCategory
): void {
  try {
    const end = globalThis.performance?.now?.() ?? 0;
    globalThis.performance?.measure?.(name, {
      start: Math.max(0, end - ms),
      end,
      detail: { clientMessageId: turnId, ...(category ? { category } : {}) }
    });
  } catch {
    // Diagnostics never affect the call.
  }
}
