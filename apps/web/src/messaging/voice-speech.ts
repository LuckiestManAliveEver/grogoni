/**
 * Talking with agents: dictation (speech-to-text) and read-aloud (text-to-speech) through the
 * server's OpenRouter speech endpoints (services/api/src/cp2/voice/), with the browser's own speech
 * as the fallback when the server has no speech service. Kept free of React so the chunking,
 * fallback choice and playback queue can be tested directly.
 */

import { apiFetch, ApiRequestError } from "../lib/api";
import { dataUrlToBlob } from "./voice-note";
import { readVoiceLanguage } from "./voice-language";
import { classifyTranscriptionFailure, type VoiceFailureCategory } from "./voice-failure";

/** Dictation stops itself here; the server accepts up to two minutes. */
export const dictationMaxMs = 60_000;
/** Below the server's 1000-character limit, so trimming or a long word never pushes it over. */
export const speechChunkMaxCharacters = 900;
/** Browser speech parts stay short: Chrome drops onend on utterances over about 15 s. */
export const localSpeechMaxCharacters = 200;
/**
 * A reply's first speech request is a short lead, so its audio comes back first: server speech
 * returns a whole MP3 per request, and its time grows with the text (production 2026-12-02: one
 * 156-character reply sent as a single request took 7,720 ms on the server before any sound). The
 * lead is the first sentence, joined by the next ones (or the start of the next one, cut at a
 * comma or space) while it is under the minimum, so "Sure." alone is not a request whose audio
 * ends before the next part arrives, and never over the maximum.
 */
export const speechLeadMaxCharacters = 120;
export const speechLeadMinCharacters = 40;
/**
 * After the lead, each request may grow only as much as can be synthesized while the ones before
 * it play, so the reply never pauses between parts. The model, from production: synthesis takes
 * about 49 ms per character (7,720 ms for 156 characters), and speech plays at about 15 characters
 * a second (67 ms per character). speakReply keeps at most two parts ahead: the lead and part two
 * are requested together, and part k+2 when part k starts playing.
 *
 * - Part two is ready at 49·c2 ms; the lead ends at 49·c1 + 67·c1 = 116·c1 ms. So c2 <= 2.36·c1,
 *   and 2.3 leaves a margin.
 * - Part k+2 has parts k and k+1 playing to be synthesized in: 49·c(k+2) <= 67·(c(k) + c(k+1)).
 *   Growing by g each time, 49·g² <= 67·(1 + g), so g <= 2.03, and 1.9 leaves a margin. Any mix
 *   of full and short parts holds (timing simulations in tests/voice-speech.test.ts).
 *
 * Cost: a reply up to 3.3 times its lead costs one request more than packing it into 900
 * characters, as do nearly all replies up to 200 characters; longer replies cost 2 to 5 more
 * (docs/integrations/voice.md).
 */
export const speechSecondChunkGrowth = 2.3;
export const speechLaterChunkGrowth = 1.9;

const entities: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " "
};
/** A link target, with one level of balanced parentheses ("https://x/a_(b)"). */
const linkTarget = String.raw`\((?:[^()\s]|\([^()\s]*\))*\)`;

/**
 * Reply text as it should be spoken: no code blocks, markdown markers, link targets, bare URLs or
 * HTML entities. Underscores and asterisks inside words (stock_level, 2*3) stay. Deterministic so
 * a reply always sounds the same.
 */
export function speakableText(text: string): string {
  return (
    text
      .replace(/```[\s\S]*?```/gu, " ")
      .replace(/```[\s\S]*$/u, " ")
      .replace(/`([^`\n]*)`/gu, "$1")
      .replace(/`/gu, "")
      .replace(new RegExp(String.raw`!\[([^\]]*)\]${linkTarget}`, "gu"), "$1")
      .replace(new RegExp(String.raw`\[([^\]]+)\]${linkTarget}`, "gu"), "$1")
      .replace(/https?:\/\/\S+/gu, " ")
      // HTML tags before entities, so "&lt;5kg&gt;" still reads as "<5kg>".
      .replace(/<\/?[a-z][^<>]*>/giu, " ")
      .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp);/gu, (entity) => entities[entity]!)
      .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/giu, (entity, code: string) => {
        const point =
          code[0] === "x" || code[0] === "X" ? parseInt(code.slice(1), 16) : Number(code);
        return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
      })
      // Table separator rows ("| --- | :---: |") say nothing.
      .replace(/^[\s|:-]*-{3,}[\s|:-]*$/gmu, " ")
      .replace(/^\s{0,3}#{1,6}\s+/gmu, "")
      .replace(/^\s*[-*+]\s+/gmu, "")
      .replace(/^\s*>\s?/gmu, "")
      // ** and ~~ also work inside words ("**bold**text"); _, __ and * only at word edges, so
      // stock_level and 2*3 stay.
      .replace(/(\*\*|~~)(?=\S)([\s\S]*?\S)\1/gu, "$2")
      .replace(/(?<![\p{L}\p{N}])(__|\*|_)(?=\S)([\s\S]*?\S)\1(?![\p{L}\p{N}])/gu, "$2")
      // Stray markers that never pair up are not read out ("**", "~~", a lone "*" between spaces).
      .replace(/\*{2,}|~~|(?<![\p{L}\p{N}])\*(?![\p{L}\p{N}])/gu, " ")
      .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "")
      .replace(/\|/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
  );
}

const speakable = /[\p{L}\p{N}]/u;

/**
 * Splits speakable text into chunks of at most `max` characters, at sentence ends where it can,
 * then at commas or spaces, and as a last resort mid-word (never inside a surrogate pair). A
 * piece with nothing to say (only punctuation) joins its neighbour or is dropped, so no request
 * is spent on silence. Words are never dropped or repeated.
 *
 * `lead` (speakReply's default): the first chunk is a short lead (speechLeadMaxCharacters) and each
 * chunk after it is at most speechSecondChunkGrowth, then speechLaterChunkGrowth, times the one
 * before it (up to `max`), so each can be synthesized while the one before it plays.
 */
export function splitForSpeech(
  text: string,
  max = speechChunkMaxCharacters,
  options: { lead?: boolean } = {}
): string[] {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  // A sentence ends at . ! ? … (and closing quotes or brackets) followed by a space, so
  // "KES 1,250.50", "2.5 kg" and "grogoni.com" stay whole.
  const sentences = clean
    .split(/(?<=[.!?…]["')\]]*)\s+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const lead = options.lead ? takeLead(sentences, Math.min(max, speechLeadMaxCharacters)) : null;
  if (lead) return [lead, ...growChunks(sentences, lead.length, max)];
  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= max) pieces.push(sentence);
    else pieces.push(...hardSplit(sentence, max));
  }
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (!current) current = piece;
    else if (current.length + 1 + piece.length <= max) current = `${current} ${piece}`;
    else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((chunk) => speakable.test(chunk));
}

/** A grown chunk this full ends at a sentence end rather than cutting the next sentence. */
const chunkFullEnough = 0.75;

/**
 * Packs the sentences after a lead into chunks that grow from the lead's length: each at most
 * speechSecondChunkGrowth (the first) or speechLaterChunkGrowth times the length of the chunk
 * before it, and never over `max`. A sentence that does not fit is cut (leadCut: at a comma, or a
 * space away from any number) when the chunk is still under chunkFullEnough of its cap, so a short
 * chunk does not hold back the growth of the ones after it. Words are never dropped or reordered.
 */
function growChunks(sentences: string[], leadLength: number, max: number): string[] {
  const chunks: string[] = [];
  let previous = leadLength;
  const rest = [...sentences];
  while (rest.length > 0) {
    const growth = chunks.length === 0 ? speechSecondChunkGrowth : speechLaterChunkGrowth;
    const cap = Math.max(1, Math.min(max, Math.floor(previous * growth)));
    let current = "";
    while (rest.length > 0) {
      const sentence = rest[0]!;
      const joined = current ? `${current} ${sentence}` : sentence;
      if (joined.length <= cap) {
        current = joined;
        rest.shift();
        continue;
      }
      // Nearly full: the next sentence starts the next chunk whole.
      if (current.length >= cap * chunkFullEnough) break;
      const room = current ? cap - current.length - 1 : cap;
      let cut = room > 0 ? leadCut(sentence, room) : 0;
      // Nothing in the chunk and nowhere to cut in reach (a long word or number): the first
      // space past the cap away from any number, or the hard split at `max`; such a chunk may
      // exceed its cap.
      if (cut <= 0 && !current) {
        let space = sentence.indexOf(" ", cap);
        while (
          space > 0 &&
          (/\d/u.test(sentence[space - 1]!) || /\d/u.test(sentence[space + 1] ?? ""))
        )
          space = sentence.indexOf(" ", space + 1);
        const first = hardSplit(sentence, max)[0]!;
        if (space > 0 && space <= max) cut = space;
        else if (sentence.length <= max) cut = sentence.length;
        else cut = sentence.startsWith(first) ? first.length : max;
      }
      if (cut > 0) {
        const piece = sentence.slice(0, cut).trim();
        current = current ? `${current} ${piece}` : piece;
        rest[0] = sentence.slice(cut).trim();
        if (!rest[0]) rest.shift();
      }
      break;
    }
    // A part with nothing to say rides on the one before it rather than costing a request.
    const last = chunks.length - 1;
    if (!speakable.test(current) && last >= 0 && chunks[last]!.length + 1 + current.length <= max)
      chunks[last] += ` ${current}`;
    else chunks.push(current);
    if (speakable.test(current)) previous = current.length;
  }
  return chunks.filter((chunk) => speakable.test(chunk));
}

/**
 * Removes the lead from the front of `sentences` (changing it) and returns it, or null when the
 * text has no lead (a single sentence that is short enough is the whole reply).
 */
function takeLead(sentences: string[], max: number): string | null {
  const first = sentences[0];
  if (first === undefined) return null;
  let lead: string;
  if (first.length <= max) {
    lead = first;
    sentences.shift();
    while (
      lead.length < speechLeadMinCharacters &&
      sentences.length > 0 &&
      lead.length + 1 + sentences[0]!.length <= max
    )
      lead = `${lead} ${sentences.shift()!}`;
    // Still too short ("Sure." before a long sentence): the start of the next sentence joins it.
    const next = sentences[0];
    if (lead.length < speechLeadMinCharacters && next !== undefined) {
      const cut = leadCut(next, max - lead.length - 1);
      if (cut > 0) {
        lead = `${lead} ${next.slice(0, cut).trim()}`;
        sentences[0] = next.slice(cut).trim();
      }
    }
  } else {
    const cut = leadCut(first, max);
    // One long run with no place to cut in reach (a long word or number): no lead.
    if (cut <= 0) return null;
    lead = first.slice(0, cut).trim();
    sentences[0] = first.slice(cut).trim();
  }
  // Nothing after the lead, or a lead with nothing to say: the text is spoken as it was packed.
  if (sentences.length === 0 || !speakable.test(lead)) {
    sentences.unshift(...lead.split(/(?<=[.!?…]["')\]]*)\s+/u));
    return null;
  }
  return lead;
}

/**
 * Where a long first sentence is cut for the lead: after its last comma or semicolon in reach,
 * else at its last space in reach that is not next to a digit, so an amount and its unit
 * ("2.5 kg", "KES 1,250.50") stay in one request. 0 when there is no such place.
 */
function leadCut(sentence: string, max: number): number {
  const window = sentence.slice(0, max + 1);
  const comma = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "));
  if (comma > max / 3 && speakable.test(window.slice(0, comma))) return comma + 1;
  for (let index = window.lastIndexOf(" "); index > 0; index = window.lastIndexOf(" ", index - 1)) {
    // The character after the space is read from the sentence: at the window's edge it is past it.
    if (/\d/u.test(sentence[index - 1]!) || /\d/u.test(sentence[index + 1] ?? "")) continue;
    if (speakable.test(window.slice(0, index))) return index;
  }
  return 0;
}

function hardSplit(sentence: string, max: number): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "));
    cut = cut > max / 2 ? cut + 1 : window.lastIndexOf(" ");
    // A cut that leaves nothing speakable before it, or nothing at all, falls back to max.
    if (cut <= 0 || !speakable.test(rest.slice(0, cut))) cut = max;
    const code = rest.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  // Punctuation left on its own (", " after a mid-word cut) rides on the piece before it.
  const merged: string[] = [];
  for (const piece of out) {
    const previous = merged.at(-1);
    if (!speakable.test(piece) && previous !== undefined && previous.length + piece.length <= max)
      merged[merged.length - 1] = previous + piece;
    else merged.push(piece);
  }
  return merged;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export type VoicePost = <T>(
  path: string,
  body: Record<string, unknown>,
  options: { signal?: AbortSignal; timeoutMs: number; requestId?: string }
) => Promise<T>;

/** The app's API client for speech calls: skips the one-at-a-time queue (the person is waiting). */
export const postVoice: VoicePost = (path, body, options) =>
  apiFetch(path, { method: "POST", body, urgent: true, ...options });

/**
 * The same speech calls for a signed-out storefront guest: /v1/voice/* becomes
 * /public/storefronts/:agentId/voice/*, with the guest's capability token in the body.
 */
export function guestVoicePost(agentId: string, capabilityToken: () => string): VoicePost {
  return (path, body, options) =>
    apiFetch(
      path.replace(/^\/v1\/voice\//u, `/public/storefronts/${encodeURIComponent(agentId)}/voice/`),
      {
        method: "POST",
        body: { ...body, capabilityToken: capabilityToken() },
        urgent: true,
        ...options
      }
    );
}

/** Whether the server's speech service answered voice_unavailable during this page's life. */
const serverVoice = { transcribe: true, speak: true };

/** Test hook: forget which server speech services were found unavailable. */
export function resetServerVoiceAvailability(): void {
  serverVoice.transcribe = true;
  serverVoice.speak = true;
}

export function serverTranscriptionAvailable(): boolean {
  return serverVoice.transcribe;
}

export class DictationError extends Error {
  /** Which pipeline stage failed (voice-failure.ts); calls choose their spoken feedback by it. */
  readonly category: VoiceFailureCategory;
  constructor(
    readonly reason: "unavailable" | "offline" | "too_long" | "quota" | "failed" | "empty",
    message: string,
    category?: VoiceFailureCategory
  ) {
    super(message);
    this.name = "DictationError";
    this.category =
      category ??
      (reason === "unavailable"
        ? "provider_config"
        : reason === "offline"
          ? "offline"
          : reason === "too_long"
            ? "audio_too_long"
            : reason === "quota"
              ? "quota"
              : reason === "empty"
                ? "no_speech"
                : "unknown");
  }
}

/** Smaller than any real recording's container headers plus one audio packet. */
export const minimumRecordingBytes = 400;

/** Sends one recording to the server; resolves the transcript or throws a DictationError. */
export async function transcribeRecording(
  post: VoicePost,
  file: Blob,
  options: { language?: string; signal?: AbortSignal; online?: boolean; requestId?: string } = {}
): Promise<string> {
  if (options.online === false)
    throw new DictationError("offline", "You are offline. Voice typing needs a connection.");
  let result: { text?: unknown } | null;
  try {
    result = await post<{ text?: unknown }>(
      "/v1/voice/transcribe",
      {
        audioBase64: await blobToBase64(file),
        contentType: file.type || "audio/webm",
        ...(options.language ? { language: options.language } : {})
      },
      {
        timeoutMs: 45_000,
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.requestId ? { requestId: options.requestId } : {})
      }
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === "voice_unavailable") {
      serverVoice.transcribe = false;
      throw new DictationError(
        "unavailable",
        "Voice typing is not available on this server. Tap the microphone again to use this browser's speech recognition."
      );
    }
    if (error instanceof ApiRequestError && error.code === "voice_audio_too_long")
      throw new DictationError("too_long", error.message);
    if (error instanceof ApiRequestError && error.code === "voice_quota_exceeded")
      throw new DictationError(
        "quota",
        "You have used today's voice allowance. Type your message, or try again tomorrow."
      );
    throw new DictationError(
      "failed",
      transcriptionFailureMessage(error),
      classifyTranscriptionFailure(error)
    );
  }
  const text = typeof result?.text === "string" ? result.text.trim() : "";
  if (!text) throw new DictationError("empty", "No speech was heard. Please try again.");
  return text;
}

/** Network error classification adapted from OpenWhispr (MIT); see THIRD_PARTY_NOTICES.md. */
export function transcriptionFailureMessage(error: unknown): string {
  const message = (error instanceof Error ? error.message : String(error ?? "")).toLowerCase();
  if (/code=-1001|timed out|timeout/.test(message))
    return "Transcription timed out. Check your connection and try again.";
  if (
    /nsurlerrordomain|code=-100[0-9]|code=-120[0-9]|network request failed|failed to fetch|load failed|network error|offline|not connected to the internet/.test(
      message
    )
  )
    return "Could not connect to transcribe your speech. Check your connection and try again.";
  return "Your recording could not be turned into text. Please try again.";
}

export interface AudioLike {
  src: string;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export interface SpeechEnvironment {
  post: VoicePost;
  createAudio: () => AudioLike;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  /** The browser's own speech synthesis, when it has one. */
  synthesis: {
    /** onEnd(true) when spoken, onEnd(false) on any error, including a cancel. */
    speak: (text: string, onEnd: (ok: boolean) => void) => void;
    cancel: () => void;
    /** Called inside the tap: iOS only speaks later if speech first started in a gesture. */
    prime: () => void;
  } | null;
}

export function browserSpeechEnvironment(post: VoicePost): SpeechEnvironment {
  const synth = globalThis.speechSynthesis;
  const Utterance = (globalThis as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance })
    .SpeechSynthesisUtterance;
  return {
    post,
    createAudio: () => new Audio() as unknown as AudioLike,
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    // Presence, not getVoices(): Chrome lists no voices until voiceschanged, yet speaks with
    // its default voice.
    synthesis:
      synth && Utterance
        ? {
            speak: (text, onEnd) => {
              const utterance = new Utterance(text);
              utterance.lang = readVoiceLanguage();
              utterance.onend = () => onEnd(true);
              // Every error, "interrupted" included (an incoming call on iOS), is a failure; our
              // own Stop is told apart by the caller, which checks whether it stopped first.
              utterance.onerror = () => onEnd(false);
              synth.speak(utterance);
            },
            cancel: () => synth.cancel(),
            prime: () => synth.speak(new Utterance(""))
          }
        : null
  };
}

export interface SpeechPlayback {
  /** Resolves when every chunk has played, playback was stopped, or it failed. */
  done: Promise<"finished" | "stopped" | "failed">;
  /**
   * Resolves when the reply is first heard: the first part's audio started playing, or the
   * device's voice was given its first part. Never resolves when nothing was played.
   */
  started?: Promise<void>;
  stop(): void;
}

export interface SpeakOptions {
  /**
   * Whether the first request is a short lead (splitForSpeech). Default true. A streamed reply's
   * later sentences pass false: the person is already listening, and packing them saves requests.
   */
  lead?: boolean;
}

/** 50 ms of 8 kHz silence as WAV: played inside the tap to unlock the audio element. */
export function silentWav(): Blob {
  const samples = 400;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const text = (offset: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  for (let index = 0; index < samples; index += 1) view.setUint8(44 + index, 128);
  return new Blob([view.buffer], { type: "audio/wav" });
}

/**
 * Speaks a reply. Call it from the tap itself: it creates one audio element and starts it on a
 * moment of silence right away, while the tap still counts as a user gesture (iOS Safari only lets
 * an element play later if it first played inside a gesture), then reuses that element for every
 * chunk. The first chunk is a short lead (splitForSpeech), so the first words are heard after
 * one small request; the second chunk is fetched at the same time, and chunk k+2 when chunk k
 * starts playing. Chunks grow only as fast as they can be synthesized while the previous one
 * plays, so the reply does not pause between parts. Uses server speech until it
 * answers voice_unavailable, and the browser's speech synthesis from the chunk where server
 * speech failed for any reason, or where playback was refused or broke.
 * When it ends, for any reason, the pending fetch is aborted and every blob URL is revoked.
 */
export function speakReply(
  environment: SpeechEnvironment,
  text: string,
  prepared?: {
    audio: AudioLike | null;
    /**
     * Data saver or 2G (voice-device.ts): try the device's own voice first, and server speech only
     * if the device voice could not say anything (some phones expose speech synthesis with no
     * working voice).
     */
    preferDevice?: boolean;
  } & SpeakOptions
): SpeechPlayback {
  const chunks = splitForSpeech(speakableText(text), speechChunkMaxCharacters, {
    lead: prepared?.lead !== false
  });
  let heard!: () => void;
  const started = new Promise<void>((resolve) => (heard = resolve));
  const controller = new AbortController();
  let stopped = false;
  let finished = false;
  const urls: string[] = [];
  const keep = (url: string) => {
    if (finished) environment.revokeObjectUrl(url);
    else urls.push(url);
    return url;
  };
  const release = () => urls.splice(0).forEach((url) => environment.revokeObjectUrl(url));
  let audio: AudioLike | null = serverVoice.speak ? (prepared?.audio ?? null) : null;
  if (prepared === undefined && chunks.length > 0) environment.synthesis?.prime();
  if (prepared === undefined && chunks.length > 0 && serverVoice.speak) {
    audio = environment.createAudio();
    audio.src = keep(environment.createObjectUrl(silentWav()));
    audio.play().catch(() => {});
  }

  const fetchChunk = async (chunk: string): Promise<string | null> => {
    try {
      const result = await environment.post<{ audioBase64?: unknown; contentType?: unknown }>(
        "/v1/voice/speak",
        { text: chunk, language: readVoiceLanguage() },
        { timeoutMs: 45_000, signal: controller.signal }
      );
      const type = typeof result.contentType === "string" ? result.contentType : "audio/mpeg";
      const blob =
        typeof result.audioBase64 === "string"
          ? dataUrlToBlob(`data:${type};base64,${result.audioBase64}`)
          : null;
      if (!blob || finished) return null;
      return keep(environment.createObjectUrl(blob));
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "voice_unavailable")
        serverVoice.speak = false;
      return null;
    }
  };

  const playUrl = (player: AudioLike, url: string) =>
    new Promise<"ended" | "error" | "refused">((resolve) => {
      player.onended = () => resolve("ended");
      player.onerror = () => resolve("error");
      player.src = url;
      player.play().then(heard, () => resolve("refused"));
    });

  // Browser speech from server chunk `from` on, in short parts: Chrome stops firing onend on
  // utterances over about 15 s, and a watchdog ends a part that never reports back (iOS outside a
  // gesture), so `done` always settles.
  /** Parts the device's voice has finished speaking in this reply. */
  let localPartsSpoken = 0;
  const speakLocally = (from: number) =>
    new Promise<"finished" | "stopped" | "failed">((resolve) => {
      const synthesis = environment.synthesis;
      if (!synthesis) return resolve("failed");
      const parts = splitForSpeech(chunks.slice(from).join(" "), localSpeechMaxCharacters);
      const next = (index: number) => {
        if (stopped) return resolve("stopped");
        if (index >= parts.length) return resolve("finished");
        let settled = false;
        const watchdog = setTimeout(
          () => settle(false),
          Math.max(8_000, parts[index]!.length * 150)
        );
        function settle(ok: boolean) {
          if (settled) return;
          settled = true;
          clearTimeout(watchdog);
          if (stopped) return resolve("stopped");
          if (!ok) {
            synthesis!.cancel();
            return resolve("failed");
          }
          localPartsSpoken += 1;
          next(index + 1);
        }
        synthesis.speak(parts[index]!, settle);
        heard();
      };
      next(0);
    });

  const run = async (): Promise<"finished" | "stopped" | "failed"> => {
    if (chunks.length === 0) return "finished";
    if (!audio) return speakLocally(0);
    if (prepared?.preferDevice && environment.synthesis) {
      const local = await speakLocally(0);
      // Spoken (or stopped, or failed part-way: never start the reply again from the top).
      if (local !== "failed" || localPartsSpoken > 0 || stopped) return local;
      // The device's voice could not say anything: server speech reads the reply.
    }
    const player = audio;
    // The lead and the part after it are requested together, and part k+2 when part k starts
    // playing: each part has the playing time before it to be synthesized in (chunk sizes:
    // speechSecondChunkGrowth, speechLaterChunkGrowth), and at most two parts wait in memory.
    const fetches = chunks.slice(0, 2).map(fetchChunk);
    // The device's voice takes over: requests still running would be paid for and never played.
    const fallBack = (from: number) => {
      controller.abort();
      return speakLocally(from);
    };
    for (let index = 0; index < chunks.length; index += 1) {
      const url = await fetches[index]!;
      if (stopped) return "stopped";
      // Server speech failed for this part (provider error, timeout, voice off): the device's own
      // voice reads the rest, so a failing speech service never silences the reply. Before
      // 2026-12-01 only voice_unavailable fell back; any other failure ended playback silently.
      if (url === null) return fallBack(index);
      if (index + 2 < chunks.length) fetches[index + 2] ??= fetchChunk(chunks[index + 2]!);
      const played = await playUrl(player, url);
      // Played parts are let go at once: a long reply never holds every part in memory.
      const at = urls.indexOf(url);
      if (at >= 0 && played !== "refused") {
        urls.splice(at, 1);
        environment.revokeObjectUrl(url);
      }
      if (stopped) return "stopped";
      // The browser would not play (autoplay policy): its own speech still can.
      if (played === "refused" || played === "error") return fallBack(index);
    }
    return "finished";
  };

  const done = run().finally(() => {
    finished = true;
    controller.abort();
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
    }
    release();
  });
  return {
    done,
    started,
    stop: () => {
      if (stopped) return;
      stopped = true;
      controller.abort();
      const player = audio;
      player?.pause();
      player?.onended?.();
      environment.synthesis?.cancel();
    }
  };
}

/**
 * One gesture-unlocked player shared by all sentences of a streamed reply. `preferDevice` (data
 * saver, 2G): replies are read by the device's own voice where it has one, saving the speech
 * download; prompts already prefer it.
 */
export function createSpeechSession(
  environment: SpeechEnvironment,
  options: { preferDevice?: boolean } = {}
) {
  environment.synthesis?.prime();
  // Unlocked in the tap even when the device's voice is preferred: it is the fallback for a
  // device whose speech synthesis cannot actually speak.
  const audio = serverVoice.speak ? environment.createAudio() : null;
  const silentUrl = audio ? environment.createObjectUrl(silentWav()) : null;
  if (audio && silentUrl) {
    audio.src = silentUrl;
    audio.play().catch(() => {});
  }
  let closed = false;
  return {
    speak: (text: string, speakOptions: SpeakOptions = {}) =>
      speakReply(environment, text, {
        audio,
        preferDevice: options.preferDevice === true,
        ...speakOptions
      }),
    /**
     * Says a short fixed prompt (voice-feedback.ts). The device's own voice first: instant, free,
     * and it works with the network down. Without one, server speech unless `localOnly` (a
     * prompt about the connection or the speech service itself). Resolves true once something was
     * spoken, false when no audio path exists (the prompt is still shown on screen).
     */
    hush: () => environment.synthesis?.cancel(),
    say: (text: string, localOnly = false): Promise<boolean> => {
      if (closed) return Promise.resolve(false);
      const synthesis = environment.synthesis;
      if (synthesis)
        return new Promise((resolve) => {
          let settled = false;
          const settle = (ok: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            resolve(ok);
          };
          const watchdog = setTimeout(() => settle(false), Math.max(6_000, text.length * 150));
          try {
            synthesis.speak(text, settle);
          } catch {
            settle(false);
          }
        });
      if (localOnly || !audio) return Promise.resolve(false);
      return speakReply(environment, text, { audio }).done.then(
        (outcome) => outcome === "finished"
      );
    },
    close: () => {
      if (closed) return;
      closed = true;
      audio?.pause();
      if (silentUrl) environment.revokeObjectUrl(silentUrl);
    }
  };
}
