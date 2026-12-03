import type { SpeakOptions, SpeechPlayback } from "./voice-speech";

/**
 * Queues completed preview sentences and reconciles the final reply without repeating them. The
 * reply's first spoken text starts with a short lead (speakReply's default), so the first words
 * are heard after one small speech request; later text is passed `{ lead: false }`, packed, so a
 * reply costs at most one speech request more than it did before the lead.
 */
export class StreamedSpeech {
  private consumed = "";
  private queue: string[] = [];
  private active: SpeechPlayback | null = null;
  private stopped = false;
  private finished = false;
  private spoken = false;

  constructor(
    private readonly speak: (text: string, options?: SpeakOptions) => SpeechPlayback,
    /** `failed`: playback stopped because no voice could play a part (not a stop or barge-in). */
    private readonly onDone: (failed: boolean) => void = () => {}
  ) {}

  preview(text: string): void {
    if (this.stopped || this.finished || !text.startsWith(this.consumed)) return;
    const rest = text.slice(this.consumed.length);
    const boundary = /[.!?…]["')\]]*\s+/gu;
    let match: RegExpExecArray | null;
    let end = 0;
    while ((match = boundary.exec(rest)) !== null) end = match.index + match[0].length;
    if (end === 0) return;
    const completed = rest.slice(0, end);
    this.consumed += completed;
    this.enqueue(completed);
  }

  final(text: string): void {
    if (this.stopped || this.finished) return;
    this.finished = true;
    // The validated final response may differ from a provisional preview. Do not repeat or
    // invent a continuation when it is no longer a prefix of the validated response.
    if (text === this.consumed.trimEnd()) {
      // The preview's trailing separator is not part of the validated reply.
    } else if (text.startsWith(this.consumed)) this.enqueue(text.slice(this.consumed.length));
    else {
      this.stop();
      this.onDone(false);
      return;
    }
    this.completeIfDrained();
  }

  /** The final reply has been given; later text of the same turn goes through more(). */
  get finalized(): boolean {
    return this.finished;
  }

  /** Another message of the same turn (a card's text, then the answer), spoken after the first. */
  more(text: string): void {
    if (this.stopped || !this.finished) return;
    this.enqueue(text);
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.active?.stop();
    this.active = null;
  }

  private enqueue(text: string): void {
    if (text.trim()) this.queue.push(text.trim());
    this.pump();
  }

  private pump(): void {
    if (this.stopped || this.active || this.queue.length === 0) return;
    const text = this.queue.shift()!;
    const playback = this.spoken ? this.speak(text, { lead: false }) : this.speak(text);
    this.spoken = true;
    this.active = playback;
    void playback.done.then((outcome) => {
      if (this.active !== playback) return;
      this.active = null;
      if (outcome !== "finished") {
        this.stop();
        this.onDone(outcome === "failed");
        return;
      }
      this.pump();
      this.completeIfDrained();
    });
  }

  private completeIfDrained(): void {
    if (!this.stopped && this.finished && !this.active && this.queue.length === 0) {
      this.stopped = true;
      this.onDone(false);
    }
  }
}
