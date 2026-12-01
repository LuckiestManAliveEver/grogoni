/**
 * When a call decides the person has finished speaking. One rule for both detectors (the loudness
 * detector in voice-activity.ts and Silero in silero-activity.ts):
 *
 * - The pause that ends a turn grows with how long the person has been talking: a short answer
 *   ("Yes", "Hapana") ends after about 0.7 s, a long request after up to about 1.4 s, so a person
 *   who pauses mid-sentence to think ("I want... two crates of soda") is not cut off.
 * - The person can choose shorter or longer pauses (`grogoni.voice.pause`), for fast talkers or for
 *   someone who needs time to read a price off a shelf.
 * - Sound too short to be a word (a cough, a till drawer, a door) is not a turn.
 */

export type PausePreference = "short" | "normal" | "long";

const storageKey = "grogoni.voice.pause";
const factors: Readonly<Record<PausePreference, number>> = { short: 0.75, normal: 1, long: 1.4 };
let current: PausePreference = "normal";

export function readPausePreference(): PausePreference {
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    if (saved === "short" || saved === "normal" || saved === "long") current = saved;
  } catch {
    // Storage blocked: the in-memory choice still applies for this page.
  }
  return current;
}

export function savePausePreference(preference: PausePreference): void {
  current = preference;
  try {
    globalThis.localStorage?.setItem(storageKey, preference);
  } catch {
    // Kept for this page only.
  }
}

/** Shortest and longest end-of-turn pause, before the person's preference. */
export const endOfTurnMinMs = 700;
export const endOfTurnMaxMs = 1_400;

/**
 * How long a pause ends a turn, given how long the person has been speaking in it. Grows by
 * 100 ms per second of speech, from 0.7 s to 1.4 s, then the preference scales it.
 */
export function endOfTurnSilenceMs(
  speechMs: number,
  preference: PausePreference = readPausePreference()
): number {
  const adaptive = Math.min(endOfTurnMaxMs, endOfTurnMinMs + Math.max(0, speechMs) * 0.1);
  return Math.round(adaptive * factors[preference]);
}

/** Voiced sound shorter than this is a blip (cough, click, drawer), not a word. */
export const minimumUtteranceMs = 200;
/** While the agent speaks, an interruption must be at least this long (echo bursts are short). */
export const minimumInterruptionMs = 250;
