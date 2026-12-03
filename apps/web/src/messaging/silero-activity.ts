import { MicVAD } from "@ricky0123/vad-web/dist/real-time-vad";
import { sileroAllowed, watchVoiceActivity, type VoiceActivityListener } from "./voice-activity";
import { endOfTurnSilenceMs, minimumUtteranceMs } from "./voice-turn-taking";

/**
 * Silero reports the end of speech after this much non-speech; the call then waits the rest of the
 * adaptive end-of-turn pause (voice-turn-taking.ts), cancelled by any new speech in between.
 */
export const sileroRedemptionMs = 600;

/**
 * Speech detection for voice calls with the Silero model (@ricky0123/vad-web's real-time detector
 * on ONNX Runtime WebAssembly). It tells speech from noise, music and tones far better than a
 * loudness threshold. Its engine and model come from our own origin (vite.config.ts
 * voiceVadAssets) the first time a call starts, then from the browser cache; this module is not
 * even loaded on data saver (conversation-voice.ts).
 *
 * Silero listens only while the agent is silent. It judges whether sound is speech, not how loud
 * it is or whose voice it is, so while a reply plays the agent's echo is speech to it, and a
 * person talking over the reply joins the same segment. Interrupting the agent is therefore left
 * to the loudness detector and its echo guard (voice-activity.ts), as before Silero.
 */
export const voiceVadAssetPath = "/voice-vad/";
const assets = [
  "ort-wasm-simd-threaded.wasm",
  "ort-wasm-simd-threaded.mjs",
  "silero_vad_v5.onnx",
  "vad.worklet.bundle.min.js"
];
let loading: Promise<boolean> | null = null;
let ready = false;
let failed = false;

/** Fetches the engine and model into the browser cache once; true when all are here. */
export function preloadSilero(fetcher: typeof fetch = (input, init) => fetch(input, init)) {
  if (!sileroAllowed() || failed) return Promise.resolve(false);
  loading ??= Promise.all(
    assets.map(async (file) => {
      const response = await fetcher(`${voiceVadAssetPath}${file}`);
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      await response.arrayBuffer();
    })
  ).then(
    () => (ready = true),
    () => {
      loading = null; // A later call tries again.
      return false;
    }
  );
  return loading;
}

/** Whether a turn can use Silero: downloaded, and it has not failed to start on this page. */
export function sileroReady(): boolean {
  return ready && !failed;
}

/** Test seam: forget the download and failure state. */
export function resetSilero(): void {
  loading = null;
  ready = false;
  failed = false;
}

/**
 * Watches the call's microphone stream for one turn (the recording owns the stream: neither
 * detector stops its tracks). The loudness detector listens from the first instant; once Silero
 * is running it takes over, unless an utterance is in progress (the loudness detector finishes
 * it) or the agent is speaking (the loudness detector handles interrupting). If a reply starts
 * while Silero listens, the turn goes back to the loudness detector. "speech" once speech is
 * real, "silence" after the pause that ends it.
 */
export function watchSpeech(
  stream: MediaStream,
  onActivity: VoiceActivityListener,
  onFailure: () => void,
  options: { playing: () => boolean },
  create: typeof MicVAD.new = (vadOptions) => MicVAD.new(vadOptions),
  newAudioContext: () => AudioContext = () => new AudioContext()
): () => void {
  let stopped = false;
  let loudUtterance = false;
  let stopLoudness: (() => void) | null = null;
  const listenByLoudness = () => {
    try {
      stopLoudness = watchVoiceActivity(
        stream,
        (activity, quietMs) => {
          loudUtterance = activity === "speech";
          if (quietMs === undefined) onActivity(activity);
          else onActivity(activity, quietMs);
        },
        onFailure,
        options
      );
      return true;
    } catch {
      onFailure();
      return false;
    }
  };
  if (!listenByLoudness()) return () => {};
  if (!sileroReady() || options.playing()) return () => stopLoudness?.();

  let active = false;
  let counted = false;
  /** When this utterance's first speech began, and a pending end of turn (cancelled by speech). */
  let utteranceStartedAt: number | null = null;
  let ending: ReturnType<typeof setTimeout> | null = null;
  const cancelEnding = () => {
    if (ending) clearTimeout(ending);
    ending = null;
  };
  let vad: MicVAD | null = null;
  let context: AudioContext | null = null;
  const release = () => {
    void vad?.destroy();
    vad = null;
    void context?.close().catch(() => {});
    context = null;
  };
  try {
    context = newAudioContext();
  } catch {
    failed = true;
    return () => stopLoudness?.();
  }
  void context.resume().catch(() => {});
  void create({
    model: "v5",
    baseAssetPath: voiceVadAssetPath,
    onnxWASMBasePath: voiceVadAssetPath,
    audioContext: context,
    // One thread: no cross-origin isolation needed, and no extra workers.
    ortConfig: (ort) => {
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = "error";
    },
    getStream: async () => stream,
    pauseStream: async () => {},
    resumeStream: async () => stream,
    positiveSpeechThreshold: 0.5,
    negativeSpeechThreshold: 0.35,
    redemptionMs: sileroRedemptionMs,
    minSpeechMs: minimumUtteranceMs,
    preSpeechPadMs: 0,
    onFrameProcessed: () => {
      // A reply began while Silero listened: the loudness detector handles interrupting it.
      if (!active || stopped || !options.playing()) return;
      active = false;
      counted = false;
      cancelEnding();
      release();
      listenByLoudness();
    },
    onSpeechStart: () => {
      // More speech before the adaptive pause ran out: the same utterance goes on.
      if (ending) cancelEnding();
      utteranceStartedAt ??= performance.now();
    },
    onSpeechRealStart: () => {
      if (!active || stopped || counted) return;
      counted = true;
      onActivity("speech");
    },
    onSpeechEnd: () => {
      if (!active || stopped || !counted) return;
      const speechEndedAt = performance.now() - sileroRedemptionMs;
      const spokenMs = speechEndedAt - (utteranceStartedAt ?? 0);
      const rest = Math.max(0, endOfTurnSilenceMs(spokenMs) - sileroRedemptionMs);
      cancelEnding();
      ending = setTimeout(() => {
        ending = null;
        if (!active || stopped || !counted) return;
        counted = false;
        utteranceStartedAt = null;
        onActivity("silence", performance.now() - speechEndedAt);
      }, rest);
    },
    onVADMisfire: () => {
      // Too short to be a word: not an utterance (the loudness detector says "noise" likewise).
      if (!counted) utteranceStartedAt = null;
    }
  }).then(
    (created) => {
      vad = created;
      if (stopped || loudUtterance || options.playing()) {
        // Not this turn's detector after all (the loudness detector has its own audio context);
        // the next turn tries again.
        release();
        return;
      }
      active = true;
      stopLoudness?.();
      stopLoudness = null;
      performance.mark?.("voice.vad.silero");
    },
    () => {
      void context?.close().catch(() => {});
      context = null;
      if (stopped) return;
      // It will not start on this device: every later turn keeps the loudness detector.
      failed = true;
      performance.mark?.("voice.vad.fallback");
    }
  );
  return () => {
    stopped = true;
    cancelEnding();
    stopLoudness?.();
    stopLoudness = null;
    // A detector still starting is released when it arrives (closing its context under it would
    // fail its start and leak its model session).
    if (vad) release();
  };
}
