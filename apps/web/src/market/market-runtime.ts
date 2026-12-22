/*
 * What the 3D market (docs/frontend/market.md) asks its host for. The engine was first built for a
 * claude.ai page, where these come from `claude.use(name)`; grogoni answers the same calls, so one
 * engine serves both. Every capability may be missing: `use` resolves null and the engine falls
 * back (typing instead of speech, the built-in market instead of shared data, rules instead of a
 * model).
 */

export interface MarketDictation {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  onPartial: (listener: (event: { text: string }) => void) => void;
  onFinal: (listener: (event: { text: string }) => void) => void;
  onState: (listener: (event: { state: "listening" | "idle"; reason?: string }) => void) => void;
}

export interface MarketSpeech {
  speak: (text: string, options?: { voice?: string }) => Promise<void>;
  stop: () => void;
}

export type MarketCapability = "dictation" | "tts" | "db" | "user" | "sample" | "mcp";

export interface MarketRuntime {
  use: (name: string) => Promise<unknown>;
}

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(scope: object): RecognitionConstructor | null {
  const candidate =
    (scope as { SpeechRecognition?: unknown }).SpeechRecognition ??
    (scope as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  return typeof candidate === "function" ? (candidate as RecognitionConstructor) : null;
}

/** Live dictation from the browser's own speech recognition, shaped as the engine expects. */
export function browserDictation(
  scope: object = globalThis,
  language: () => string = () => "en-KE"
): MarketDictation | null {
  const Constructor = recognitionConstructor(scope);
  if (Constructor === null) return null;
  const partial = new Set<(event: { text: string }) => void>();
  const final = new Set<(event: { text: string }) => void>();
  const state = new Set<(event: { state: "listening" | "idle"; reason?: string }) => void>();
  let current: Recognition | null = null;
  let stopping = false;
  const emitState = (next: "listening" | "idle", reason?: string) =>
    state.forEach((listener) =>
      listener(reason === undefined ? { state: next } : { state: next, reason })
    );

  return {
    start() {
      if (current !== null) return Promise.resolve();
      const recognition = new Constructor();
      recognition.lang = language();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let interim = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result === undefined) continue;
          const text = result[0].transcript.trim();
          if (result.isFinal) {
            if (text) final.forEach((listener) => listener({ text }));
          } else {
            interim += ` ${text}`;
          }
        }
        if (interim.trim()) partial.forEach((listener) => listener({ text: interim.trim() }));
      };
      recognition.onend = () => {
        const reason = stopping ? "stopped" : "ended";
        current = null;
        stopping = false;
        emitState("idle", reason);
      };
      return new Promise((resolve, reject) => {
        recognition.onerror = (event) => {
          if (event.error === "not-allowed" || event.error === "service-not-allowed") {
            reject({ code: "not_granted", message: event.error });
          }
        };
        try {
          recognition.start();
          current = recognition;
          emitState("listening");
          resolve();
        } catch (error) {
          reject({ code: "unavailable", message: String(error) });
        }
      });
    },
    stop() {
      if (current === null) return Promise.resolve();
      stopping = true;
      current.stop();
      return Promise.resolve();
    },
    onPartial: (listener) => void partial.add(listener),
    onFinal: (listener) => void final.add(listener),
    onState: (listener) => void state.add(listener)
  };
}

interface SpeechSynthesisLike {
  speak: (utterance: SpeechSynthesisUtterance) => void;
  cancel: () => void;
}

/** Spoken replies from the browser's own voices. */
export function browserSpeech(
  synthesis: SpeechSynthesisLike | undefined = globalThis.speechSynthesis,
  Utterance: typeof SpeechSynthesisUtterance | undefined = globalThis.SpeechSynthesisUtterance,
  language: () => string = () => "en-KE"
): MarketSpeech | null {
  if (synthesis === undefined || Utterance === undefined) return null;
  return {
    speak(text) {
      return new Promise((resolve) => {
        const utterance = new Utterance(text);
        utterance.lang = language();
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        synthesis.speak(utterance);
      });
    },
    stop: () => synthesis.cancel()
  };
}

/**
 * The market on its own: browser speech in and out, and the built-in market kept on this device.
 * Shared data, models and grogoni's own voice are added by the grogoni runtime.
 */
export function createBrowserMarketRuntime(
  options: { dictation?: MarketDictation | null; speech?: MarketSpeech | null } = {}
): MarketRuntime {
  const dictation = options.dictation === undefined ? browserDictation() : options.dictation;
  const speech = options.speech === undefined ? browserSpeech() : options.speech;
  return {
    use(name) {
      if (name === "dictation") return Promise.resolve(dictation);
      if (name === "tts") return Promise.resolve(speech);
      return Promise.resolve(null);
    }
  };
}
