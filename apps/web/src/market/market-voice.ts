/*
 * The market's voice through Grogoni (docs/frontend/market.md, PR 3).
 *
 * Out: replies are spoken by Grogoni's speech player (`speakReply`), which uses the server's voices
 * when the person is signed in and the device's own voice otherwise.
 *
 * In: where the browser has live speech recognition the market uses it, because it gives words
 * while the person is still talking. Where it has none (Grogoni's Android app runs in a WebView
 * without it), the market records from the microphone, cuts a phrase at the same pause a hands-free
 * call uses (`watchVoiceActivity`), and has the server transcribe it. Those phrases arrive whole:
 * the market acts on each as it is said, but cannot lean towards a place mid-sentence.
 */
import { readVoiceLanguage } from "../messaging/voice-language";
import { watchVoiceActivity } from "../messaging/voice-activity";
import {
  browserVoiceNoteEnvironment,
  voiceNoteMimeType,
  type VoiceNoteEnvironment
} from "../messaging/voice-note";
import {
  browserSpeechEnvironment,
  postVoice,
  speakReply,
  transcribeRecording,
  type SpeechEnvironment,
  type SpeechPlayback,
  type VoicePost
} from "../messaging/voice-speech";
import type { MarketDictation, MarketSpeech } from "./market-runtime";

/** Spoken replies through Grogoni's speech player. */
export function grogoniSpeech(
  environment: SpeechEnvironment = browserSpeechEnvironment(postVoice)
): MarketSpeech & { speaking: () => boolean } {
  let current: SpeechPlayback | null = null;
  return {
    speaking: () => current !== null,
    async speak(text) {
      current?.stop();
      const playback = speakReply(environment, text);
      current = playback;
      await playback.done;
      if (current === playback) current = null;
    },
    stop() {
      current?.stop();
      current = null;
    }
  };
}

type Listener<T> = (event: T) => void;

/** A recording that restarts after every phrase, so the start of the next one is never lost. */
interface Segment {
  stop: () => Promise<Blob | null>;
}

function startSegment(
  environment: VoiceNoteEnvironment,
  stream: MediaStream,
  mimeType: string
): Segment {
  const recorder = environment.createRecorder(stream, mimeType, 32_000);
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) parts.push(event.data);
  };
  recorder.start();
  return {
    stop: () =>
      new Promise((resolve) => {
        if (recorder.state === "inactive") return resolve(null);
        recorder.onstop = () =>
          resolve(parts.length ? new Blob(parts, { type: recorder.mimeType || mimeType }) : null);
        recorder.stop();
      })
  };
}

/** Phrases from the server's transcription, for browsers without live speech recognition. */
export function serverDictation(
  options: {
    environment?: VoiceNoteEnvironment | null;
    post?: VoicePost;
    watch?: typeof watchVoiceActivity;
    /** True while the market is speaking, so its own voice is not taken for the person's. */
    speaking?: () => boolean;
    /** Restart an idle recording this often, so silence does not pile up. */
    idleRestartMs?: number;
  } = {}
): MarketDictation | null {
  const environment =
    options.environment === undefined ? browserVoiceNoteEnvironment() : options.environment;
  if (environment === null) return null;
  const mimeType = voiceNoteMimeType(environment.isTypeSupported);
  if (mimeType === null) return null;
  const post = options.post ?? postVoice;
  const watch = options.watch ?? watchVoiceActivity;
  const partial = new Set<Listener<{ text: string }>>();
  const final = new Set<Listener<{ text: string }>>();
  const state = new Set<Listener<{ state: "listening" | "idle"; reason?: string }>>();
  let stream: MediaStream | null = null;
  let unwatch: (() => void) | null = null;
  let segment: Segment | null = null;
  let idle: ReturnType<typeof setTimeout> | null = null;
  let talking = false;

  const emitState = (next: "listening" | "idle", reason?: string) =>
    state.forEach((listener) =>
      listener(reason === undefined ? { state: next } : { state: next, reason })
    );
  const restart = () => {
    if (stream === null) return null;
    const previous = segment;
    segment = startSegment(environment, stream, mimeType);
    if (idle !== null) clearTimeout(idle);
    idle = setTimeout(() => {
      if (!talking) void restart()?.then(() => undefined);
    }, options.idleRestartMs ?? 20_000);
    return previous === null ? Promise.resolve(null) : previous.stop();
  };
  const shut = (reason: string) => {
    if (stream === null) return;
    unwatch?.();
    unwatch = null;
    if (idle !== null) clearTimeout(idle);
    void segment?.stop();
    segment = null;
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
    talking = false;
    emitState("idle", reason);
  };

  return {
    async start() {
      if (stream !== null) return;
      try {
        stream = await environment.getUserMedia({ audio: true });
      } catch {
        throw { code: "not_granted", message: "The microphone is off." };
      }
      void restart();
      unwatch = watch(
        stream,
        (activity) => {
          if (activity === "speech") {
            talking = true;
            partial.forEach((listener) => listener({ text: "…" }));
            return;
          }
          talking = false;
          const cut = restart();
          if (activity !== "silence" || cut === null) return;
          void cut.then(async (blob) => {
            if (blob === null) return;
            try {
              const text = (
                await transcribeRecording(post, blob, { language: readVoiceLanguage() })
              ).trim();
              if (text) final.forEach((listener) => listener({ text }));
            } catch {
              // A phrase that could not be transcribed is dropped; the session keeps listening.
            }
          });
        },
        () => shut("failed"),
        { playing: () => options.speaking?.() === true }
      );
      emitState("listening");
    },
    async stop() {
      shut("stopped");
    },
    onPartial: (listener) => void partial.add(listener),
    onFinal: (listener) => void final.add(listener),
    onState: (listener) => void state.add(listener)
  };
}
