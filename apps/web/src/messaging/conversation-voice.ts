import { StreamedSpeech } from "./streamed-speech";
import type { VoiceNoteRecording } from "./voice-note";
import type { SpeechPlayback } from "./voice-speech";

export type ConversationVoiceState =
  "off" | "opening" | "listening" | "transcribing" | "queued" | "waiting" | "speaking" | "failed";

export interface ConversationVoiceDependencies {
  record(): Promise<VoiceNoteRecording>;
  watch(
    recording: VoiceNoteRecording,
    onActivity: (activity: "speech" | "silence") => void,
    onFailure: () => void
  ): () => void;
  transcribe(file: File, signal: AbortSignal): Promise<string>;
  send(text: string): boolean;
  speech: { speak(text: string): SpeechPlayback; close(): void };
  changed(state: ConversationVoiceState, notice?: string): void;
  /** How long to wait for any reply text before listening again. Default 120 s. */
  replyTimeoutMs?: number;
}

export const conversationReplyTimeoutNotice = "No reply arrived. Listening again.";

/** One explicitly enabled hands-free session. It owns all recording and playback resources. */
export class ConversationVoice {
  private state: ConversationVoiceState = "off";
  private generation = 0;
  private captureGeneration = 0;
  private recording: VoiceNoteRecording | null = null;
  private opening = false;
  private unwatch: (() => void) | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private heardSpeech = false;
  private upload: AbortController | null = null;
  private reply: StreamedSpeech | null = null;
  private pendingText: string | null = null;
  private replyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: ConversationVoiceDependencies) {}

  start(): void {
    if (this.state !== "off") return;
    this.generation += 1;
    void this.openCapture(false);
  }

  stop(): void {
    this.generation += 1;
    this.clearCapture();
    this.clearReplyTimer();
    this.upload?.abort();
    this.upload = null;
    this.reply?.stop();
    this.reply = null;
    this.pendingText = null;
    this.deps.speech.close();
    this.setState("off");
  }

  /** Tapping during playback interrupts it and resumes listening. */
  bargeIn(): void {
    if (this.state !== "speaking") return;
    this.reply?.stop();
    this.reply = null;
    this.setState("listening");
    if (!this.recording && !this.opening) void this.openCapture(false);
  }

  /** Send a transcribed interruption once the preceding turn has finished. */
  readyToSend(): void {
    if (this.state !== "queued" || !this.pendingText) return;
    try {
      if (this.deps.send(this.pendingText)) {
        this.pendingText = null;
        this.setState("waiting");
        this.armReplyTimer();
      }
    } catch {
      this.fail("Could not send your speech.");
    }
  }

  preview(text: string): void {
    if (this.state !== "waiting" && this.state !== "speaking") return;
    this.ensureReply().preview(text);
  }

  final(text: string): void {
    if (this.state !== "waiting" && this.state !== "speaking") return;
    this.ensureReply().final(text);
  }

  /** A failed or silent agent turn must not leave the session waiting with the microphone shut. */
  private armReplyTimer(): void {
    this.clearReplyTimer();
    const session = this.generation;
    this.replyTimer = setTimeout(() => {
      this.replyTimer = null;
      if (session !== this.generation || this.state !== "waiting" || this.reply) return;
      this.deps.changed(this.state, conversationReplyTimeoutNotice);
      void this.openCapture(false);
    }, this.deps.replyTimeoutMs ?? 120_000);
  }

  private clearReplyTimer(): void {
    if (this.replyTimer) clearTimeout(this.replyTimer);
    this.replyTimer = null;
  }

  private ensureReply(): StreamedSpeech {
    this.clearReplyTimer();
    if (this.reply) return this.reply;
    const reply = new StreamedSpeech(
      (text) => {
        this.setState("speaking");
        if (!this.recording && !this.opening) void this.openCapture(true);
        return this.deps.speech.speak(text);
      },
      () => {
        if (this.reply !== reply) return;
        this.reply = null;
        if (this.state === "speaking" || this.state === "waiting") {
          this.clearCapture();
          void this.openCapture(false);
        }
      }
    );
    this.reply = reply;
    return reply;
  }

  private async openCapture(duringPlayback: boolean): Promise<void> {
    const session = this.generation;
    const capture = ++this.captureGeneration;
    this.opening = true;
    if (!duringPlayback) this.setState("opening");
    try {
      const recording = await this.deps.record();
      if (session !== this.generation || capture !== this.captureGeneration) {
        recording.cancel();
        return;
      }
      this.opening = false;
      this.recording = recording;
      this.heardSpeech = false;
      this.unwatch = this.deps.watch(
        recording,
        (activity) => {
          if (capture !== this.captureGeneration) return;
          if (activity === "speech") {
            this.heardSpeech = true;
            if (this.state === "speaking") this.bargeIn();
          } else if (this.state === "listening" && this.heardSpeech) {
            void this.finishCapture();
          }
        },
        () => {
          if (capture === this.captureGeneration)
            this.fail("Microphone activity detection failed.");
        }
      );
      if (capture !== this.captureGeneration) {
        this.unwatch();
        this.unwatch = null;
        return;
      }
      this.timeout = setTimeout(() => {
        if (this.state !== "listening") return;
        if (this.heardSpeech) void this.finishCapture();
        else {
          this.clearCapture();
          void this.openCapture(false);
        }
      }, 60_000);
      if (!duringPlayback || this.state !== "speaking") this.setState("listening");
    } catch {
      if (session === this.generation && capture === this.captureGeneration)
        this.fail("Could not start the microphone.");
    }
  }

  private async finishCapture(): Promise<void> {
    const recording = this.recording;
    if (!recording || this.state !== "listening") return;
    const session = this.generation;
    this.recording = null;
    this.unwatch?.();
    this.unwatch = null;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    this.captureGeneration += 1;
    this.setState("transcribing");
    try {
      const file = await recording.stop();
      if (session !== this.generation) return;
      if (!file) return void this.openCapture(false);
      const controller = new AbortController();
      this.upload = controller;
      const text = (await this.deps.transcribe(file, controller.signal)).trim();
      if (session !== this.generation) return;
      this.upload = null;
      if (!text) return void this.openCapture(false);
      this.pendingText = text;
      this.setState("queued");
      this.readyToSend();
    } catch {
      if (session === this.generation) this.fail("Could not transcribe your speech.");
    }
  }

  private clearCapture(): void {
    this.captureGeneration += 1;
    this.opening = false;
    this.unwatch?.();
    this.unwatch = null;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    this.recording?.cancel();
    this.recording = null;
  }

  private fail(message: string): void {
    this.stop();
    this.setState("failed", message);
  }

  private setState(state: ConversationVoiceState, error?: string): void {
    this.state = state;
    this.deps.changed(state, error);
  }
}
