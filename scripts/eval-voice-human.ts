// Human-speech evaluation (voice Phase 8). Consented recordings of real people, transcribed by the
// production transcriber exactly as a call sends them (no language hint unless Kiswahili), scored
// for word error rate and, separately, for amounts, quantities and names
// (services/api/src/cp2/voice/human-speech-eval.ts).
//
// Run (billed, needs OPENROUTER_API_KEY):
//   pnpm eval:voice:human --recordings /path/to/recordings [--report out.json]
// Score transcripts made elsewhere instead (no key, no audio upload):
//   pnpm eval:voice:human --recordings DIR --transcripts heard.json   ({ "r01": "text", ... })
// Recordings and transcripts never go in the repository. Exit 0 = pass, 1 = fail, 2 = not run.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import {
  parseHumanSpeechManifest,
  scoreHumanSpeech,
  summarizeHumanSpeech,
  type HumanSpeechResult
} from "../services/api/src/cp2/voice/human-speech-eval.ts";
import {
  createVoiceServices,
  type VoiceAudioFormat
} from "../services/api/src/cp2/voice/voice-speech.ts";

const argument = (name: string) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};
const recordings = argument("--recordings");
const transcriptsPath = argument("--transcripts");
const reportPath = argument("--report") ?? "/tmp/voicecom/eval/human-report.json";
const write = (report: unknown) => {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Report: ${reportPath}`);
};

if (!recordings) {
  write({ status: "not_run", reason: "--recordings DIR (with manifest.json) is required." });
  process.exit(2);
}
const { entries, refused } = parseHumanSpeechManifest(
  JSON.parse(readFileSync(join(recordings, "manifest.json"), "utf8"))
);
for (const item of refused) console.warn(`Refused entry ${item.index}: ${item.reason}`);

const formats: Readonly<Record<string, VoiceAudioFormat>> = {
  ".webm": "webm",
  ".ogg": "ogg",
  ".m4a": "m4a",
  ".mp4": "m4a",
  ".mp3": "mp3",
  ".wav": "wav"
};

let heardFrom: (id: string, file: string, language: string) => Promise<string>;
if (transcriptsPath) {
  const heard = JSON.parse(readFileSync(transcriptsPath, "utf8")) as Record<string, string>;
  heardFrom = async (id) => {
    if (typeof heard[id] !== "string") throw new Error("no transcript for this recording");
    return heard[id];
  };
} else {
  const { transcriber } = createVoiceServices(process.env);
  if (!transcriber) {
    write({ status: "not_run", reason: "OPENROUTER_API_KEY is not set or transcription is off." });
    process.exit(2);
  }
  heardFrom = async (_id, file, language) => {
    const format = formats[extname(file).toLowerCase()];
    if (!format) throw new Error("unsupported audio format");
    const result = await transcriber({
      bytes: readFileSync(join(recordings, file)),
      format,
      // As a call sends it: a hint only for Kiswahili (voice-language.ts transcriptionLanguageHint).
      ...(language === "sw" ? { language: "sw" } : {})
    });
    return result.text;
  };
}

const results: HumanSpeechResult[] = [];
for (const entry of entries) {
  const started = Date.now();
  try {
    const heard = await heardFrom(entry.id, entry.file, entry.language);
    results.push({
      id: entry.id,
      language: entry.language,
      tags: entry.tags ?? [],
      score: scoreHumanSpeech(entry, heard),
      error: null,
      ms: transcriptsPath ? null : Date.now() - started
    });
  } catch (error) {
    results.push({
      id: entry.id,
      language: entry.language,
      tags: entry.tags ?? [],
      score: null,
      error: error instanceof Error ? error.message.slice(0, 120) : "failed",
      ms: null
    });
  }
}
const report = { ...summarizeHumanSpeech(results), refused };
write(report);
console.log(report.status, report.failures.join("; "));
process.exit(report.status === "pass" ? 0 : 1);
