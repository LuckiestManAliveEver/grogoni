/** Detect speech followed by a pause, without treating a single noisy sample as an utterance. */
export class VoiceActivityDetector {
  private loudSince: number | null = null;
  private lastLoud = 0;
  private speaking = false;

  sample(level: number, now: number): "speech" | "silence" | null {
    if (level >= 0.035) {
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
  onFailure: () => void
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
    const activity = detector.sample(Math.sqrt(power / samples.length), performance.now());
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
