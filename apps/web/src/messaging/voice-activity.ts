import { voiceDeviceProfile } from "./voice-device";
import { endOfTurnSilenceMs, minimumInterruptionMs, minimumUtteranceMs } from "./voice-turn-taking";

/**
 * Whether this device may download and run the Silero detector (5.35 MB once, a WebAssembly
 * runtime in memory): not on data saver, a 2G connection or a low-memory or low-core phone
 * (voice-device.ts), which keep the lightweight loudness detector.
 */
export function sileroAllowed(): boolean {
  return !voiceDeviceProfile().constrained;
}

/** The quietest level that counts as speech; while the agent is speaking it must be this much louder. */
export const speechLevel = 0.015;
export const echoGuardFactor = 2.5;
/** Speech must be this many times louder than the room's steady background noise. */
export const noiseMargin = 3;
/** Background estimate: a quiet room starts here; a noisy shop raises it (to at most the cap). */
export const initialNoiseFloor = 0.003;
export const maximumNoiseFloor = 0.025;
/** Once speaking, a syllable this fraction of the start level still counts (no early cut-off). */
export const continueFactor = 0.6;
/** Onset: sustained this long before it is speech (an interruption needs longer, see below). */
export const speechOnsetMs = 120;

/**
 * What one turn's microphone is doing: "speech" once speech is real, "silence" after the pause
 * that ends an utterance, "noise" when what started as speech was too short to be a word (a cough
 * or a till drawer): the turn goes on listening.
 */
export type VoiceActivity = "speech" | "silence" | "noise";

/**
 * A detector's report. With "silence", `quietMs` says how long ago the voice last went quiet, so
 * the call can measure the delay from the end of speech to the end of its recording.
 */
export type VoiceActivityListener = (activity: VoiceActivity, quietMs?: number) => void;

/**
 * Detects speech followed by a pause, by loudness. Adapts to the room: the background level is
 * tracked while nobody speaks (rising slowly, falling quickly), and speech must stand clear of it,
 * so a noisy shop does not count as talking while a quiet voice in a quiet room still does. The
 * pause that ends a turn grows with the utterance (voice-turn-taking.ts).
 */
export class VoiceActivityDetector {
  private loudSince: number | null = null;
  private lastLoud = 0;
  private speaking = false;
  private speechStartedAt = 0;
  private voicedMs = 0;
  private lastSampleAt: number | null = null;
  private floor = initialNoiseFloor;
  /** At the last "silence": how long the voice had been quiet. */
  private quietForMs = 0;

  constructor(
    private readonly endOfTurn: (speechMs: number) => number = (speechMs) =>
      endOfTurnSilenceMs(speechMs)
  ) {}

  /** How long the voice had been quiet when the last "silence" was reported. */
  get quietMs(): number {
    return this.quietForMs;
  }

  /** The room's background level as currently estimated. */
  get noiseFloor(): number {
    return this.floor;
  }

  /** The level that starts speech now. */
  startLevel(playing = false): number {
    const level = Math.max(speechLevel, this.floor * noiseMargin);
    return playing ? level * echoGuardFactor : level;
  }

  /**
   * `playing`: the agent's reply is coming out of the speaker. What leaks back into the microphone
   * despite echo cancellation must not count as the person interrupting, so the bar is raised and
   * an interruption must last longer than an echo burst.
   */
  sample(level: number, now: number, playing = false): VoiceActivity | null {
    const elapsed = this.lastSampleAt === null ? 0 : Math.min(100, now - this.lastSampleAt);
    this.lastSampleAt = now;
    const start = this.startLevel(playing);
    const loud = level >= (this.speaking ? start * continueFactor : start);
    if (loud) {
      if (this.speaking) this.voicedMs += elapsed;
      this.loudSince ??= now;
      this.lastLoud = now;
      const onset = playing ? minimumInterruptionMs : speechOnsetMs;
      if (!this.speaking && now - this.loudSince >= onset) {
        this.speaking = true;
        this.speechStartedAt = this.loudSince;
        this.voicedMs = now - this.loudSince;
        return "speech";
      }
      return null;
    }
    if (!this.speaking && this.loudSince === null && elapsed > 0) {
      // Background only: follow it, up slowly (a voice must not become "background") and down fast.
      const rate = 1 - Math.exp(-elapsed / (level > this.floor ? 1_500 : 300));
      this.floor = Math.min(maximumNoiseFloor, this.floor + (level - this.floor) * rate);
    }
    this.loudSince = null;
    if (
      this.speaking &&
      now - this.lastLoud >= this.endOfTurn(this.lastLoud - this.speechStartedAt)
    ) {
      this.speaking = false;
      this.quietForMs = now - this.lastLoud;
      return this.voicedMs < minimumUtteranceMs ? "noise" : "silence";
    }
    return null;
  }
}

/** Monitor the already-authorized microphone stream; the caller owns the stream and its tracks. */
export function watchVoiceActivity(
  stream: MediaStream,
  onActivity: VoiceActivityListener,
  onFailure: () => void,
  options: { playing?: () => boolean } = {}
): () => void {
  const AudioContextClass =
    globalThis.AudioContext ??
    (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextClass) throw new Error("Voice activity detection is unavailable.");
  const context = new AudioContextClass();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const detector = new VoiceActivityDetector();
  let stopped = false;
  let frame = 0;
  const tick = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(samples);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const activity = detector.sample(
      Math.sqrt(power / samples.length),
      performance.now(),
      options.playing?.() === true
    );
    if (activity === "silence") onActivity(activity, detector.quietMs);
    else if (activity) onActivity(activity);
    if (!stopped) frame = requestAnimationFrame(tick);
  };
  void context
    .resume()
    .then(() => {
      if (!stopped) frame = requestAnimationFrame(tick);
    })
    .catch(() => {
      if (!stopped) onFailure();
    });
  return () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    source.disconnect();
    void context.close().catch(() => {});
  };
}
