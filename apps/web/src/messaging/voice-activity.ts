/** Whether this device may download the Silero detector (about 6 MB once): not on data saver. */
export function sileroAllowed(): boolean {
  const connection = (globalThis.navigator as Navigator & { connection?: { saveData?: boolean } })
    ?.connection;
  return connection?.saveData !== true;
}

/** The loudness that counts as speech; while the agent is speaking it must be this much louder. */
export const speechLevel = 0.035;
export const echoGuardFactor = 2.5;

/** Detect speech followed by a pause, without treating a single noisy sample as an utterance. */
export class VoiceActivityDetector {
  private loudSince: number | null = null;
  private lastLoud = 0;
  private speaking = false;

  /**
   * `playing`: the agent's reply is coming out of the speaker. What leaks back into the microphone
   * despite echo cancellation must not count as the person interrupting, so the bar is raised.
   */
  sample(level: number, now: number, playing = false): "speech" | "silence" | null {
    if (level >= (playing ? speechLevel * echoGuardFactor : speechLevel)) {
      this.loudSince ??= now;
      this.lastLoud = now;
      if (!this.speaking && now - this.loudSince >= 120) {
        this.speaking = true;
        return "speech";
      }
      return null;
    }
    this.loudSince = null;
    if (this.speaking && now - this.lastLoud >= 900) {
      this.speaking = false;
      return "silence";
    }
    return null;
  }
}

/** Monitor the already-authorized microphone stream; the caller owns the stream and its tracks. */
export function watchVoiceActivity(
  stream: MediaStream,
  onActivity: (activity: "speech" | "silence") => void,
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
    if (activity) onActivity(activity);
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
