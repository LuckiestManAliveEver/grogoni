/**
 * The record a finished hands-free voice call leaves in an agent chat
 * (docs/integrations/voice.md, "Voice calls"). The call's words are ordinary text messages already;
 * this is the marker that says a call happened, when, and how long it ran.
 */

/**
 * Prefix of a voice-call record's idempotency key, `voice-call:<userId>:<callId>@<start>-<end>`
 * (epoch ms, the server times of the call's first and last messages). The key is stored with the
 * message, so the call's window survives a restart and is the same on every API instance.
 */
export const voiceCallRecordPrefix = "voice-call:";
/** Records are accepted up to a week after the call's last message (sent from a device queue). */
export const voiceCallMaximumAgeMs = 7 * 24 * 60 * 60 * 1000;

export function voiceCallRecordKey(
  userId: string,
  callId: string,
  window: { started: number; ended: number }
): string {
  return `${voiceCallRecordPrefix}${userId}:${callId}@${window.started}-${window.ended}`;
}

/** The part of a key that identifies the call, whatever times a retry reports. */
export function voiceCallRecordIdentity(userId: string, callId: string): string {
  return `${voiceCallRecordPrefix}${userId}:${callId}@`;
}

export function voiceCallRecordWindow(
  key: string | null | undefined
): { started: number; ended: number } | null {
  const match = /@(\d+)-(\d+)$/u.exec(key ?? "");
  return match ? { started: Number(match[1]), ended: Number(match[2]) } : null;
}
/** A longer call is refused as implausible (the client ends a call when the page is hidden). */
export const voiceCallMaximumMs = 4 * 60 * 60 * 1000;

/** "Voice call · 2 min 14 s · 3 spoken messages". Deterministic, so tests pin the wording. */
export function voiceCallRecordText(durationMs: number, spokenMessages: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(seconds / 60);
  const duration =
    minutes === 0
      ? `${seconds} s`
      : seconds % 60 === 0
        ? `${minutes} min`
        : `${minutes} min ${seconds % 60} s`;
  const count = spokenMessages === 1 ? "1 spoken message" : `${spokenMessages} spoken messages`;
  return `Voice call · ${duration} · ${count}`;
}

/** A call record is metadata about the conversation, never something the person said to a model. */
export function isVoiceCallRecord(message: { author: string; idempotencyKey?: string | null }) {
  return (
    message.author === "system" && (message.idempotencyKey ?? "").startsWith(voiceCallRecordPrefix)
  );
}
