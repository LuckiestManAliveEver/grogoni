import { scoreRecording, type RecordingScore } from "./commerce-entities.js";

/**
 * The human-speech evaluation (Phase 8): consented recordings of real people, scored for word
 * error rate and, separately, for commerce-critical entities (commerce-entities.ts). Synthetic
 * speech from another model is not enough to release on; this is the gate for that.
 *
 * Recordings live outside the repository (never committed) with a manifest.json:
 * [{ "id": "r01", "file": "r01.webm", "language": "en" | "sw" | "mixed",
 *    "transcript": "what was actually said", "names": ["Mama Wanjiru"],
 *    "tags": ["shop-noise", "fast"], "consent": { "speakerId": "s07", "recordedAt": "2026-12-04",
 *    "purpose": "grogoni-voice-eval" } }]
 * An entry without that consent record is refused, not scored.
 */
export interface HumanSpeechEntry {
  id: string;
  file: string;
  language: "en" | "sw" | "mixed";
  transcript: string;
  names?: string[];
  tags?: string[];
  consent: { speakerId: string; recordedAt: string; purpose: "grogoni-voice-eval" };
}

export const humanSpeechThresholds = {
  /** Mean word error rate, overall and for each language. */
  meanWer: 0.15,
  /** Amounts and quantities: every one must be right. A wrong price is not a rounding error. */
  amountAccuracy: 1,
  quantityAccuracy: 1,
  nameAccuracy: 0.9
} as const;

export function parseHumanSpeechManifest(value: unknown): {
  entries: HumanSpeechEntry[];
  refused: { index: number; reason: string }[];
} {
  if (!Array.isArray(value)) throw new Error("manifest.json must be an array of recordings.");
  const entries: HumanSpeechEntry[] = [];
  const refused: { index: number; reason: string }[] = [];
  value.forEach((raw, index) => {
    const entry = raw as Partial<HumanSpeechEntry> | null;
    const consent = entry?.consent;
    const reason = !entry
      ? "not an object"
      : typeof entry.id !== "string" || typeof entry.file !== "string"
        ? "id and file are required"
        : entry.file.includes("/") || entry.file.includes("..")
          ? "file must be a name inside the recordings folder"
          : !["en", "sw", "mixed"].includes(entry.language ?? "")
            ? "language must be en, sw or mixed"
            : typeof entry.transcript !== "string" || !entry.transcript.trim()
              ? "transcript (what was actually said) is required"
              : !consent ||
                  typeof consent.speakerId !== "string" ||
                  typeof consent.recordedAt !== "string" ||
                  consent.purpose !== "grogoni-voice-eval"
                ? "no consent record for this evaluation"
                : null;
    if (reason) refused.push({ index, reason });
    else entries.push(entry as HumanSpeechEntry);
  });
  return { entries, refused };
}

export interface HumanSpeechResult {
  id: string;
  language: HumanSpeechEntry["language"];
  tags: string[];
  score: RecordingScore | null;
  /** Transcription failed (provider error, timeout): counted separately from WER. */
  error: string | null;
  ms: number | null;
}

export function scoreHumanSpeech(entry: HumanSpeechEntry, heard: string): RecordingScore {
  return scoreRecording(entry.transcript, heard, entry.names ?? []);
}

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const round = (value: number | null) => (value === null ? null : Math.round(value * 1000) / 1000);
const percentile = (values: number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
};

/** The report: overall, by language and by tag, with the pass/fail gate. No words, no names. */
export function summarizeHumanSpeech(results: HumanSpeechResult[]) {
  const scored = results.filter((result) => result.score !== null);
  const group = (items: HumanSpeechResult[]) => {
    const scores = items.map((item) => item.score!).filter(Boolean);
    const withAmounts = scores.filter((score) => score.amounts.expected.length > 0);
    const withQuantities = scores.filter((score) => score.quantities.expected.length > 0);
    const withNames = scores.filter((score) => score.names.expected > 0);
    const share = (list: RecordingScore[], ok: (score: RecordingScore) => boolean) =>
      list.length ? list.filter(ok).length / list.length : null;
    return {
      recordings: items.length,
      meanWer: round(mean(scores.map((score) => score.wer))),
      amountAccuracy: round(share(withAmounts, (score) => score.amounts.ok)),
      quantityAccuracy: round(share(withQuantities, (score) => score.quantities.ok)),
      nameAccuracy: round(share(withNames, (score) => score.names.ok))
    };
  };
  const byKey = (key: (result: HumanSpeechResult) => string[]) => {
    const groups: Record<string, HumanSpeechResult[]> = {};
    for (const result of scored) for (const name of key(result)) (groups[name] ??= []).push(result);
    return Object.fromEntries(Object.entries(groups).map(([name, items]) => [name, group(items)]));
  };
  const overall = group(scored);
  const byLanguage = byKey((result) => [result.language]);
  const latencies = results.flatMap((result) => (result.ms === null ? [] : [result.ms]));
  const failures: string[] = [];
  const t = humanSpeechThresholds;
  if (!scored.length) failures.push("nothing was scored");
  for (const [name, stats] of [["overall", overall], ...Object.entries(byLanguage)] as const) {
    if (stats.meanWer !== null && stats.meanWer > t.meanWer)
      failures.push(`${name}: mean WER ${stats.meanWer} > ${t.meanWer}`);
    if (stats.amountAccuracy !== null && stats.amountAccuracy < t.amountAccuracy)
      failures.push(`${name}: amount accuracy ${stats.amountAccuracy} < ${t.amountAccuracy}`);
    if (stats.quantityAccuracy !== null && stats.quantityAccuracy < t.quantityAccuracy)
      failures.push(`${name}: quantity accuracy ${stats.quantityAccuracy} < ${t.quantityAccuracy}`);
    if (stats.nameAccuracy !== null && stats.nameAccuracy < t.nameAccuracy)
      failures.push(`${name}: name accuracy ${stats.nameAccuracy} < ${t.nameAccuracy}`);
  }
  const transcriptionFailures = results.filter((result) => result.error !== null).length;
  if (transcriptionFailures > Math.max(1, Math.floor(results.length * 0.02)))
    failures.push(`${transcriptionFailures} transcription calls failed`);
  return {
    status: failures.length ? ("fail" as const) : ("pass" as const),
    failures,
    thresholds: t,
    overall,
    byLanguage,
    byTag: byKey((result) => result.tags),
    transcriptionFailures,
    latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
    // Per recording: ids, scores and the critical values, never the words or the names.
    recordings: results.map((result) => ({
      id: result.id,
      language: result.language,
      error: result.error,
      ms: result.ms,
      wer: result.score ? round(result.score.wer) : null,
      amounts: result.score?.amounts ?? null,
      quantities: result.score?.quantities ?? null,
      namesOk: result.score?.names.ok ?? null,
      criticalOk: result.score?.criticalOk ?? null
    }))
  };
}
