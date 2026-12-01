import { describe, expect, it } from "vitest";
import {
  parseHumanSpeechManifest,
  scoreHumanSpeech,
  summarizeHumanSpeech,
  type HumanSpeechEntry,
  type HumanSpeechResult
} from "./human-speech-eval.js";

const consent = { speakerId: "s01", recordedAt: "2026-12-01", purpose: "grogoni-voice-eval" };
const entry = (overrides: Partial<HumanSpeechEntry>): HumanSpeechEntry => ({
  id: "r",
  file: "r.webm",
  language: "en",
  transcript: "Record a payment of KES 1,500 from Mama Wanjiru",
  names: ["Mama Wanjiru"],
  consent: consent as HumanSpeechEntry["consent"],
  ...overrides
});
const result = (item: HumanSpeechEntry, heard: string): HumanSpeechResult => ({
  id: item.id,
  language: item.language,
  tags: item.tags ?? [],
  score: scoreHumanSpeech(item, heard),
  error: null,
  ms: 2_000
});

describe("human speech evaluation", () => {
  it("scores only recordings with a consent record, and only files inside the folder", () => {
    const { entries, refused } = parseHumanSpeechManifest([
      entry({ id: "ok" }),
      { ...entry({ id: "no-consent" }), consent: undefined },
      { ...entry({ id: "other-purpose" }), consent: { ...consent, purpose: "marketing" } },
      entry({ id: "escape", file: "../secret.webm" })
    ]);
    expect(entries.map((item) => item.id)).toEqual(["ok"]);
    expect(refused.map((item) => item.reason)).toEqual([
      "no consent record for this evaluation",
      "no consent record for this evaluation",
      "file must be a name inside the recordings folder"
    ]);
  });

  it("passes when the words are close and every amount, quantity and name is right", () => {
    const a = entry({ id: "a" });
    const b = entry({
      id: "b",
      language: "sw",
      transcript: "Nimeuza magunia mawili kwa shilingi elfu sita",
      names: []
    });
    const report = summarizeHumanSpeech([
      result(a, "Record a payment of KES 1,500 from Mama Wanjiru"),
      result(b, "Nimeuza magunia mawili kwa shilingi elfu sita")
    ]);
    expect(report.status).toBe("pass");
    expect(report.byLanguage.sw).toMatchObject({ amountAccuracy: 1, quantityAccuracy: 1 });
  });

  it("fails on one wrong amount however good the word error rate, and reports no words or names", () => {
    const a = entry({ id: "a" });
    const report = summarizeHumanSpeech([
      result(a, "Record a payment of KES 15,000 from Mama Wanjiru")
    ]);
    expect(report.overall.meanWer).toBeLessThan(0.15);
    expect(report.status).toBe("fail");
    expect(report.failures).toContain("overall: amount accuracy 0 < 1");
    const text = JSON.stringify(report);
    expect(text).not.toContain("Wanjiru");
    expect(text).not.toContain("payment");
  });

  it("counts failed transcriptions apart from WER, and reports p50/p95 latency", () => {
    const a = entry({ id: "a" });
    const report = summarizeHumanSpeech([
      result(a, "Record a payment of KES 1,500 from Mama Wanjiru"),
      { ...result(a, ""), id: "x", score: null, error: "timeout", ms: null },
      { ...result(a, ""), id: "y", score: null, error: "timeout", ms: null }
    ]);
    expect(report.transcriptionFailures).toBe(2);
    expect(report.failures).toContain("2 transcription calls failed");
    expect(report.latencyMs).toEqual({ p50: 2_000, p95: 2_000 });
  });
});
