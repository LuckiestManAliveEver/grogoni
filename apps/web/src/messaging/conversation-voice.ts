import {
  detectNavigation,
  navigationConfirmation,
  type VoiceDestination
} from "./voice-navigation";
import {
  detectSpokenYes,
  tapToConfirmText,
  callFarewellText,
  callFarewellTimeoutMs,
  detectCallEnd,
  type CallEndLanguage
} from "./voice-call-commands";
import type { ChatMessage } from "../app-shell";
import type * as Self from "./conversation-voice";
import { agentPreviewIdPrefix } from "../inference/agent-turn-preview";
import { ApiRequestError } from "../lib/api";
import type * as SileroModule from "./silero-activity";
import { sileroAllowed, watchVoiceActivity, type VoiceActivityListener } from "./voice-activity";
import { loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import { readVoiceLanguage, transcriptionLanguageHint } from "./voice-language";
import {
  conversationEchoCancelled,
  releaseConversationMicrophone,
  startConversationRecording
} from "./voice-note";
import {
  DictationError,
  minimumRecordingBytes,
  postVoice,
  transcribeRecording
} from "./voice-speech";
import {
  classifyMicrophoneFailure,
  classifyTranscriptionFailure,
  endsCall,
  markVoiceTiming,
  newVoiceTurnId,
  retriesSameRecording,
  type VoiceFailureCategory
} from "./voice-failure";
import {
  feedbackForFailure,
  feedbackNeedsLocalVoice,
  voiceFeedbackText,
  type VoiceFeedbackKind
} from "./voice-feedback";
import { StreamedSpeech } from "./streamed-speech";
import type { VoiceNoteRecording } from "./voice-note";
import type { SpeakOptions, SpeechPlayback, VoicePost } from "./voice-speech";

/**
 * One call's states. "opening" is connecting the microphone; "listening" waits for speech and
 * "user_speaking" hears it; "transcribing" turns it into text; "queued" and "waiting" are the agent
 * thinking; "speaking" is the agent's reply (interrupting it returns to listening);
 * "reconnecting" waits out a lost connection with the turn kept; "paused" is the app in the
 * background; "muted" is the person's microphone switched off (the agent still speaks); "off" and
 * "failed" are ended.
 */
export type ConversationVoiceState =
  | "off"
  | "opening"
  | "listening"
  | "user_speaking"
  | "transcribing"
  | "queued"
  | "waiting"
  | "speaking"
  | "paused"
  | "reconnecting"
  | "muted"
  | "failed";

export interface ConversationVoiceDependencies {
  record(): Promise<VoiceNoteRecording>;
  watch(
    recording: VoiceNoteRecording,
    /** "silence" comes with how long ago the voice went quiet (end-of-turn measure). */
    onActivity: VoiceActivityListener,
    onFailure: () => void
  ): () => void;
  /** `turnId` correlates this turn's server log lines (sent as x-request-id). */
  transcribe(file: File, signal: AbortSignal, turnId?: string): Promise<string>;
  send(text: string): boolean;
  speech: {
    speak(text: string, options?: SpeakOptions): SpeechPlayback;
    close(): void;
    /** Says a fixed prompt (voice-feedback.ts); resolves when done. Absent: prompts are shown only. */
    say?(text: string, localOnly?: boolean): Promise<boolean>;
    /** Silences a prompt still being said (a reply is about to play). */
    hush?(): void;
  };
  changed(state: ConversationVoiceState, notice?: string): void;
  /** How long to wait for any reply text before listening again. Default 120 s. */
  replyTimeoutMs?: number;
  /** After this long transcribing or waiting, the call says it is still working. Default 8 s. */
  progressAfterMs?: number;
  /** Clock for latency measures; tests inject one. */
  now?: () => number;
  /** Lets the microphone go (the call ended, paused or lost its connection). */
  release?(): void;
  /**
   * Whether the call may listen while the agent speaks (for spoken interruptions). False where
   * the microphone has no echo cancellation: the agent would hear itself. Default true.
   */
  fullDuplex?(): boolean;
  /** Whether the device is online, and a way to hear when it comes back. */
  isOnline?(): boolean;
  onOnline?(listener: () => void): () => void;
  /** How long a lost connection may last before the call ends. Default 2 minutes. */
  reconnectTimeoutMs?: number;
  /**
   * Whether a transcribed utterance asks to end the call (voice-call-commands.ts), decided on the
   * device with no model call. Returns the closing's language, or null for an ordinary turn.
   */
  endsCall?(text: string): CallEndLanguage | null;
  /**
   * Acts on a navigation command ("open my customers", voice-navigation.ts) and returns the fixed
   * confirmation to say, or null when the utterance is not one (it then goes to the agent).
   */
  navigate?(text: string): string | null;
  /** Called once when the call ended because the person asked it to (after the farewell). */
  endedByRequest?(): void;
}

/** A transcription failure that retrying cannot fix (voice off, offline, quota): ends the call. */
export class ConversationVoiceStop extends Error {
  constructor(
    message: string,
    readonly category: VoiceFailureCategory = "provider_config"
  ) {
    super(message);
  }
}

export const conversationReplyTimeoutNotice = voiceFeedbackText.en.no_reply;
export const conversationRetryNotice = voiceFeedbackText.en.not_understood;
export const conversationPlaybackFailedNotice =
  "The reply could not be played aloud. It is in the chat above.";
/** A call outlives a dropped upload; this many failed transcriptions in a row end it. */
export const conversationTranscriptionAttempts = 3;

function categoryOf(error: unknown): VoiceFailureCategory {
  if (error instanceof ConversationVoiceStop) return error.category;
  if (error instanceof DictationError) return error.category;
  return classifyTranscriptionFailure(error);
}

/**
 * One spoken turn: its correlation id, when its recording finished (`endedAt`), when the person's
 * voice last went quiet (`spokeUntil`, null when the detector did not say: a 60 s cap, a tap, or
 * a recording held while offline), and whether its reply has been requested and heard.
 */
interface VoiceTurn {
  id: string;
  endedAt: number;
  spokeUntil: number | null;
  firstAudio: boolean;
  firstHeard: boolean;
}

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
  private progressTimer: ReturnType<typeof setTimeout> | null = null;
  private failedTranscriptions = 0;
  private pausedFrom: ConversationVoiceState | null = null;
  /** A prompt being said: the microphone does not open until it ends (no self-hearing). */
  private announcing: Promise<void> | null = null;
  /** The current turn: its correlation id and timings. */
  private turn: VoiceTurn | null = null;
  /** While reconnecting: the recording the connection dropped, sent once it is back. */
  private heldRecording: File | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopWaitingOnline: (() => void) | null = null;
  /** The person switched the microphone off: nothing is recorded until they switch it on. */
  private isMuted = false;

  /** Waiting for the person to speak, or hearing them. */
  private get hearing(): boolean {
    return this.state === "listening" || this.state === "user_speaking";
  }

  constructor(private readonly deps: ConversationVoiceDependencies) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  start(): void {
    if (this.state !== "off") return;
    this.generation += 1;
    this.isMuted = false;
    this.failedTranscriptions = 0;
    void this.openCapture(false);
  }

  stop(): void {
    this.generation += 1;
    this.clearCapture();
    this.clearReplyTimer();
    this.clearProgress();
    this.upload?.abort();
    this.upload = null;
    this.reply?.stop();
    this.reply = null;
    this.pendingText = null;
    this.pausedFrom = null;
    this.announcing = null;
    this.turn = null;
    this.heldRecording = null;
    this.isMuted = false;
    this.clearReconnect();
    this.deps.release?.();
    this.deps.speech.close();
    this.setState("off");
  }

  /** Release microphone and playback while the app is hidden, keeping the call open. */
  pause(): void {
    if (this.state === "off" || this.state === "failed" || this.state === "paused") return;
    this.pausedFrom = this.state;
    this.generation += 1;
    this.clearCapture();
    this.clearReplyTimer();
    this.clearProgress();
    this.upload?.abort();
    this.upload = null;
    this.reply?.stop();
    this.reply = null;
    this.announcing = null;
    this.clearReconnect();
    // Browsers stop background microphones anyway; the call never keeps one while hidden.
    this.deps.release?.();
    this.deps.speech.hush?.();
    this.setState("paused", "Call paused. Listening resumes when you return.");
  }

  resume(): void {
    if (this.state !== "paused") return;
    const previous = this.pausedFrom;
    this.pausedFrom = null;
    if (previous === "queued" && this.pendingText) {
      this.setState("queued");
      this.readyToSend();
    } else if (previous === "waiting") {
      this.setState("waiting");
      this.armReplyTimer();
    } else if (previous === "reconnecting" || this.heldRecording) {
      this.waitForConnection(this.heldRecording);
    } else void this.openCapture(false);
  }

  get muted(): boolean {
    return this.isMuted;
  }

  /**
   * Mute: the microphone is let go at once (the browser's indicator goes off) and nothing is
   * recorded or sent; a reply already on its way is still spoken. Unmute listens again.
   */
  setMuted(muted: boolean): void {
    if (this.state === "off" || this.state === "failed" || muted === this.isMuted) return;
    this.isMuted = muted;
    if (muted) {
      const wasHearing = this.hearing || this.state === "opening";
      this.clearCapture();
      this.deps.release?.();
      if (wasHearing) this.setState("muted");
      else this.deps.changed(this.state);
    } else if (this.state === "muted") void this.openCapture(false);
    else {
      this.deps.changed(this.state);
      // Unmuted mid-reply: listen for a spoken interruption again.
      if (this.state === "speaking" && !this.recording && this.deps.fullDuplex?.() !== false)
        void this.openCapture(true);
    }
  }

  /** The agent's reply is playing (speech detectors raise their bar against its echo). */
  get speaking(): boolean {
    return this.state === "speaking";
  }

  /** Tapping during playback interrupts it and resumes listening. */
  bargeIn(): void {
    if (this.state !== "speaking") return;
    this.reply?.stop();
    this.reply = null;
    this.setState("listening");
    if (!this.recording && !this.opening) void this.openCapture(false);
  }

  /** Explicitly finish an utterance if automatic speech detection missed it. */
  finishUtterance(): void {
    if (this.hearing && this.recording) void this.finishCapture();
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

  /**
   * The last utterance never left the device (its send failed): stop waiting for a reply that
   * will not come and listen again, saying why.
   */
  sendFailed(notice: string): void {
    if (this.state !== "waiting" || this.reply) return;
    this.clearReplyTimer();
    this.clearProgress();
    this.deps.changed(this.state, notice);
    this.announce("send_failed", false);
    void this.openCapture(false);
  }

  preview(text: string): void {
    if (!this.canSpeak()) return;
    this.ensureReply().preview(text);
  }

  /** A finished agent message. A turn may finish with several; each is spoken in order. */
  final(text: string): void {
    if (!this.canSpeak()) return;
    const reply = this.ensureReply();
    if (reply.finalized) reply.more(text);
    else reply.final(text);
  }

  /**
   * Replies are spoken while waiting or speaking, and also when one arrives late (after the
   * no-reply notice) while the microphone listens, as long as the person has not started talking.
   */
  private canSpeak(): boolean {
    if (this.state === "waiting" || this.state === "speaking" || this.state === "muted")
      return true;
    return this.state === "listening" && !this.heardSpeech;
  }

  /**
   * Says a fixed prompt in the chosen language and, with `notice`, shows it too. The microphone
   * stays closed until it ends (openCapture waits), so a prompt can never be heard as a turn.
   */
  private announce(kind: VoiceFeedbackKind, notice = true): void {
    this.say(voiceFeedbackText[readVoiceLanguage()][kind], feedbackNeedsLocalVoice(kind), notice);
  }

  /**
   * Says fixed text (a prompt or a confirmation, never generated) with the device's voice first,
   * and with `notice` shows it too. The microphone stays closed until it ends (openCapture waits).
   */
  private say(text: string, localOnly: boolean, notice: boolean): void {
    if (notice) this.deps.changed(this.state, text);
    const say = this.deps.speech.say;
    if (!say) return;
    const session = this.generation;
    const spoken: Promise<void> = say
      .call(this.deps.speech, text, localOnly)
      .then(
        () => {},
        () => {}
      )
      .finally(() => {
        if (session === this.generation && this.announcing === spoken) this.announcing = null;
      });
    this.announcing = spoken;
  }

  /** While transcribing or waiting too long, say so once (the person cannot see the screen). */
  private armProgress(kind: VoiceFeedbackKind, from: ConversationVoiceState): void {
    this.clearProgress();
    const after = this.deps.progressAfterMs ?? 8_000;
    if (after >= (this.deps.replyTimeoutMs ?? 120_000)) return;
    const session = this.generation;
    this.progressTimer = setTimeout(() => {
      this.progressTimer = null;
      if (session !== this.generation || this.state !== from || this.reply) return;
      this.announce(kind, false);
    }, after);
  }

  private clearProgress(): void {
    if (this.progressTimer) clearTimeout(this.progressTimer);
    this.progressTimer = null;
  }

  /** A failed or silent agent turn must not leave the session waiting with the microphone shut. */
  private armReplyTimer(): void {
    this.clearReplyTimer();
    this.armProgress("still_working", "waiting");
    const session = this.generation;
    this.replyTimer = setTimeout(() => {
      this.replyTimer = null;
      if (session !== this.generation || this.state !== "waiting" || this.reply) return;
      this.clearProgress();
      if (this.turn) markVoiceTiming("voice.turn_failed", this.turn.id, 0, "agent_timeout");
      this.announce("no_reply");
      void this.openCapture(false);
    }, this.deps.replyTimeoutMs ?? 120_000);
  }

  private clearReplyTimer(): void {
    if (this.replyTimer) clearTimeout(this.replyTimer);
    this.replyTimer = null;
  }

  private ensureReply(): StreamedSpeech {
    this.clearReplyTimer();
    this.clearProgress();
    if (this.reply) return this.reply;
    const reply = new StreamedSpeech(
      (text, options) => {
        // A progress prompt still being said gives way to the real answer.
        if (this.announcing) {
          this.deps.speech.hush?.();
          this.announcing = null;
        }
        const turn = this.turn;
        // voice.first_audio_ms keeps its meaning since it was added: the reply's first speech is
        // requested (the speech request itself is not included). voice.first_heard_ms below adds it.
        if (turn && !turn.firstAudio) {
          turn.firstAudio = true;
          markVoiceTiming("voice.first_audio_ms", turn.id, this.now() - turn.endedAt);
        }
        this.setState("speaking");
        // Listen during the reply for a spoken interruption, unless this device's microphone
        // would hear the agent too (no echo cancellation): then the call is half-duplex and
        // Interrupt is a tap.
        if (!this.recording && !this.opening && this.deps.fullDuplex?.() !== false)
          void this.openCapture(true);
        const playback = options
          ? this.deps.speech.speak(text, options)
          : this.deps.speech.speak(text);
        // Heard: playback started, so the speech request is part of the wait.
        void playback.started?.then(() => this.markFirstHeard(turn));
        return playback;
      },
      (failed) => {
        if (this.reply !== reply) return;
        this.reply = null;
        if (failed) {
          // No server or device voice could play it: say so on screen; the words are in the chat.
          if (this.turn) markVoiceTiming("voice.turn_failed", this.turn.id, 0, "tts_failed");
          this.deps.changed(this.state, conversationPlaybackFailedNotice);
        }
        if (this.state === "speaking" || this.state === "waiting" || this.state === "muted") {
          this.clearCapture();
          void this.openCapture(false);
        }
      }
    );
    this.reply = reply;
    return reply;
  }

  /** The turn's reply first heard: from its recording's end, and from the end of its speech. */
  private markFirstHeard(turn: VoiceTurn | null): void {
    if (!turn || turn.firstHeard) return;
    turn.firstHeard = true;
    const now = this.now();
    markVoiceTiming("voice.first_heard_ms", turn.id, now - turn.endedAt);
    if (turn.spokeUntil !== null)
      markVoiceTiming("voice.full_turn_ms", turn.id, now - turn.spokeUntil);
  }

  private async openCapture(duringPlayback: boolean): Promise<void> {
    if (this.isMuted) {
      // Muted: no microphone. Rest in "muted" rather than listening.
      this.captureGeneration += 1;
      this.opening = false;
      if (!duringPlayback) this.setState("muted");
      return;
    }
    const session = this.generation;
    const capture = ++this.captureGeneration;
    this.opening = true;
    if (!duringPlayback) this.setState("opening");
    if (!duringPlayback && this.announcing) {
      await this.announcing;
      if (session !== this.generation || capture !== this.captureGeneration) return;
    }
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
        (activity, quietMs) => {
          if (capture !== this.captureGeneration) return;
          if (activity === "speech") {
            this.heardSpeech = true;
            if (this.state === "speaking") this.bargeIn();
            if (this.state === "listening") this.setState("user_speaking");
          } else if (activity === "noise") {
            // A cough or a till drawer, not a word: keep listening for the real utterance.
            this.heardSpeech = false;
            if (this.state === "user_speaking") this.setState("listening");
          } else if (this.hearing && this.heardSpeech) {
            void this.finishCapture(
              typeof quietMs === "number" && Number.isFinite(quietMs) && quietMs >= 0
                ? this.now() - quietMs
                : null
            );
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
        if (!this.hearing) return;
        if (this.heardSpeech) void this.finishCapture();
        else {
          this.clearCapture();
          void this.openCapture(false);
        }
      }, 60_000);
      if (!duringPlayback || this.state !== "speaking") this.setState("listening");
    } catch (error) {
      if (session !== this.generation || capture !== this.captureGeneration) return;
      const category = classifyMicrophoneFailure(error);
      markVoiceTiming("voice.turn_failed", newVoiceTurnId(), 0, category);
      await this.sayThenFail(
        "mic_unavailable",
        category === "mic_denied"
          ? "Allow microphone access to keep talking, then start the call again."
          : "Could not start the microphone.",
        session
      );
    }
  }

  /** `spokeUntil`: when the person's voice last went quiet, when the detector reported it. */
  private async finishCapture(spokeUntil: number | null = null): Promise<void> {
    const recording = this.recording;
    if (!recording || !this.hearing) return;
    const session = this.generation;
    this.recording = null;
    this.unwatch?.();
    this.unwatch = null;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    this.captureGeneration += 1;
    this.setState("transcribing");
    const file = await recording.stop();
    if (session !== this.generation) return;
    if (!file || file.size === 0) return void this.openCapture(false);
    await this.transcribeTurn(file, session, spokeUntil);
  }

  /** Transcribes one turn's recording and sends it (or says why not and listens again). */
  private async transcribeTurn(
    file: File,
    session: number,
    spokeUntil: number | null = null
  ): Promise<void> {
    const turn = {
      id: newVoiceTurnId(),
      endedAt: this.now(),
      spokeUntil,
      firstAudio: false,
      firstHeard: false
    };
    this.turn = turn;
    // End of turn: the pause that tells the person has finished, plus stopping the recorder.
    if (spokeUntil !== null)
      markVoiceTiming("voice.end_of_turn_ms", turn.id, Math.max(0, turn.endedAt - spokeUntil));
    this.setState("transcribing");
    this.armProgress("still_processing", "transcribing");
    try {
      const controller = new AbortController();
      this.upload = controller;
      let text: string;
      for (let attempt = 0; ; attempt += 1) {
        try {
          text = (await this.deps.transcribe(file, controller.signal, turn.id)).trim();
          break;
        } catch (error) {
          // The same recording is sent once more when the failure was in transit or at the
          // provider (nothing was transcribed, nothing was billed): the person need not repeat.
          if (
            attempt === 0 &&
            session === this.generation &&
            !controller.signal.aborted &&
            !(error instanceof ConversationVoiceStop) &&
            retriesSameRecording(categoryOf(error))
          )
            continue;
          throw error;
        }
      }
      if (session !== this.generation) return;
      this.clearProgress();
      this.upload = null;
      this.failedTranscriptions = 0;
      markVoiceTiming("voice.transcribe_ms", turn.id, this.now() - turn.endedAt);
      if (!text) {
        this.announce("not_understood");
        return void this.openCapture(false);
      }
      const closing = this.deps.endsCall?.(text) ?? null;
      if (closing !== null) return void this.hangUpOnRequest(closing);
      // The screen opens at once and the call keeps listening: nothing reaches the agent.
      let navigated: string | null = null;
      try {
        navigated = this.deps.navigate?.(text) ?? null;
      } catch {
        navigated = null;
      }
      if (navigated !== null) {
        this.say(navigated, false, true);
        return void this.openCapture(false);
      }
      this.pendingText = text;
      this.setState("queued");
      this.readyToSend();
    } catch (error) {
      if (session !== this.generation) return;
      this.clearProgress();
      this.upload = null;
      const category = categoryOf(error);
      markVoiceTiming("voice.turn_failed", turn.id, this.now() - turn.endedAt, category);
      const message =
        error instanceof ConversationVoiceStop || error instanceof DictationError
          ? error.message
          : "Could not transcribe your speech.";
      if (error instanceof ConversationVoiceStop || endsCall(category))
        return this.sayThenFail(feedbackForFailure(category), message, session);
      // The connection is gone: keep this recording, wait for it to come back, then send it.
      if (category === "offline" || (category === "network" && this.deps.isOnline?.() === false))
        return this.waitForConnection(file);
      // Hearing nothing is not a failure of the call: say so and listen again, however often.
      if (category === "no_speech" || category === "empty_recording") {
        this.announce("not_understood");
        return void this.openCapture(false);
      }
      // One dropped upload or provider hiccup must not hang up the call.
      this.failedTranscriptions += 1;
      if (this.failedTranscriptions >= conversationTranscriptionAttempts)
        return this.sayThenFail("voice_service_trouble", message, session);
      this.announce(feedbackForFailure(category));
      void this.openCapture(false);
    }
  }

  /**
   * Holds the call while the device is offline: the microphone is let go, the call says so (with
   * the device's own voice), and the unsent recording is kept. When the connection returns it says
   * so and sends that recording, so nothing has to be repeated. Ends the call if the connection
   * stays away too long.
   */
  private waitForConnection(file: File | null): void {
    const session = this.generation;
    this.clearCapture();
    this.clearReconnect();
    this.deps.release?.();
    this.heldRecording = file;
    this.setState("reconnecting");
    this.announce("connection_lost");
    const resume = () => {
      if (session !== this.generation || this.state !== "reconnecting") return;
      this.clearReconnect();
      this.announce("reconnected");
      const held = this.heldRecording;
      this.heldRecording = null;
      if (held) void this.transcribeTurn(held, session);
      else void this.openCapture(false);
    };
    this.stopWaitingOnline = this.deps.onOnline?.(resume) ?? null;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (session !== this.generation || this.state !== "reconnecting") return;
      this.heldRecording = null;
      void this.sayThenFail(
        "connection_lost",
        "The connection did not come back, so the call ended. What you said before is in the chat.",
        session
      );
    }, this.deps.reconnectTimeoutMs ?? 120_000);
    // Back already (a blip shorter than the prompt): carry on.
    if (this.deps.isOnline?.() === true) resume();
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopWaitingOnline?.();
    this.stopWaitingOnline = null;
  }

  /** Says why the call is ending (the speech session closes with the call), then ends it. */
  private async sayThenFail(
    kind: VoiceFeedbackKind,
    message: string,
    session: number
  ): Promise<void> {
    this.announce(kind, false);
    if (this.announcing) await this.announcing;
    if (session !== this.generation) return;
    this.fail(message);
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

  /**
   * The person said goodbye or asked to hang up: the microphone is released at once, a short
   * fixed farewell is said (at most callFarewellTimeoutMs, skipped when it cannot play), and the
   * call ends whatever happens. Nothing is sent to the agent and no committed work is undone.
   */
  private async hangUpOnRequest(language: CallEndLanguage): Promise<void> {
    const session = this.generation;
    this.clearCapture();
    this.clearReplyTimer();
    this.clearProgress();
    this.reply?.stop();
    this.reply = null;
    this.deps.release?.();
    const say = this.deps.speech.say;
    if (say) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        say.call(this.deps.speech, callFarewellText[language], true).catch(() => false),
        new Promise((resolve) => (timer = setTimeout(resolve, callFarewellTimeoutMs)))
      ]);
      clearTimeout(timer);
    }
    // Hung up by hand during the farewell: already stopped.
    if (session !== this.generation) return;
    this.stop();
    this.deps.endedByRequest?.();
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

/** One finished call, as POST /v1/conversations/:id/voice-calls takes it. */
export interface VoiceCallRecord {
  callId: string;
  conversationId: string;
  /** Only this account sends it: a queue on a shared device never mixes people's calls. */
  accountId: string;
  startedAt: string;
  endedAt: string;
  /** The clientMessageIds of the call's messages; the server counts the ones it received. */
  messageIds: string[];
}

/** Where unsent records wait on this device (the hook owns the storage key). */
export interface VoiceCallQueue {
  read(): string | null;
  write(value: string | null): void;
}

type Post = (path: string, body: Record<string, unknown>) => Promise<unknown>;

const queueLimit = 20;
const partialAfterMs = 24 * 60 * 60 * 1000;
const queueMaximumAgeMs = 7 * 24 * 60 * 60 * 1000;

function readQueue(queue: VoiceCallQueue, now: number): VoiceCallRecord[] {
  try {
    const parsed: unknown = JSON.parse(queue.read() ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VoiceCallRecord =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as VoiceCallRecord).callId === "string" &&
        typeof (item as VoiceCallRecord).conversationId === "string" &&
        typeof (item as VoiceCallRecord).accountId === "string" &&
        Array.isArray((item as VoiceCallRecord).messageIds) &&
        now - Date.parse((item as VoiceCallRecord).endedAt) < queueMaximumAgeMs
    );
  } catch {
    return [];
  }
}

function writeQueue(queue: VoiceCallQueue, records: VoiceCallRecord[]): void {
  try {
    queue.write(records.length ? JSON.stringify(records.slice(-queueLimit)) : null);
  } catch {
    // Storage full or blocked: the record is only lost if this device also cannot send it now.
  }
}

/**
 * A refusal that will never change (an invalid record, someone else's chat): stop sending it.
 * Signed out (401), PIN needed (403), timeouts, "messages still arriving" (409) and rate limits
 * pass with time.
 */
function isFinalRefusal(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false;
  if ([401, 403, 408, 429].includes(error.status)) return false;
  if (error.code === "voice_call_messages_pending") return false;
  return error.status >= 400 && error.status < 500;
}

/**
 * Sends every waiting record, oldest first. A sent or finally refused record leaves the queue; one
 * that could not be sent yet (offline, server error, its spoken messages still in the outbox)
 * stays for the next attempt: the next call's end, the next app start, or coming back online.
 * The call id makes a repeat add one record, never two.
 */
export async function flushVoiceCalls(
  post: Post,
  queue: VoiceCallQueue,
  accountId: string
): Promise<number> {
  for (const record of readQueue(queue, Date.now())) {
    if (record.accountId !== accountId) continue;
    const { callId, startedAt, endedAt, messageIds } = record;
    const body = { callId, startedAt, endedAt, messageIds };
    // After a day, a message that never arrived is not coming: record the ones that did.
    const allowPartial = Date.now() - Date.parse(record.endedAt) > partialAfterMs;
    try {
      await post(`/v1/conversations/${encodeURIComponent(record.conversationId)}/voice-calls`, {
        ...body,
        ...(allowPartial ? { allowPartial: true } : {})
      });
    } catch (error) {
      if (!isFinalRefusal(error)) continue;
    }
    writeQueue(
      queue,
      readQueue(queue, Date.now()).filter((item) => item.callId !== record.callId)
    );
  }
  return readQueue(queue, Date.now()).filter((item) => item.accountId === accountId).length;
}

/** Keeps the call's record on the device first, then sends what is waiting. */
export async function saveVoiceCall(
  post: Post,
  record: VoiceCallRecord,
  queue: VoiceCallQueue
): Promise<number> {
  const waiting = readQueue(queue, Date.now()).filter((item) => item.callId !== record.callId);
  writeQueue(queue, [...waiting, record]);
  return flushVoiceCalls(post, queue, record.accountId);
}

// What a call does with the chat's messages. These run only during a call, so they live here,
// loaded with the call, rather than in the hook every chat loads.

export interface Utterance {
  text: string;
  /** The thread's message keys before it was sent, so an older identical message is not it. */
  before: Set<string>;
  /** Its message's key once it appears in the thread (follows the copy that replaces it). */
  key: string | null;
  /** The key it first appeared under: the clientMessageId its send used, which the server keeps. */
  clientId: string | null;
  fate: UtteranceFate;
}

/**
 * "pending": not in the thread yet, or in flight. "server": the server has it. "outbox": queued
 * on this device to be sent. "local": kept on this device by design (a buyer's marketplace
 * search), never sent. "failed": it will not reach the server (send failed, removed, refused).
 */
export type UtteranceFate = "pending" | "server" | "outbox" | "local" | "failed";

/** A message's identity across its local and server copies (the server keeps the client id). */
export const keyOf = (message: ChatMessage) => message.clientMessageId ?? message.id;

export function utteranceFate(
  message: ChatMessage | undefined,
  previous: UtteranceFate
): UtteranceFate {
  if (previous === "server") return previous;
  // A device-only turn the app then sends (a buyer's first message) becomes the server's copy.
  if (message?.clientMessageId !== undefined && message.clientMessageId !== message.id)
    return "server";
  if (previous === "local") return previous;
  if (!message) return previous === "pending" ? "failed" : previous;
  if (message.outboxState === "rejected") return "failed";
  if (message.outboxState !== undefined || message.keptSend) return "outbox";
  if (message.deviceOnlyIn !== undefined) return "local";
  if (message.status === "failed") return "failed";
  return "pending";
}

/** Utterances a call's record can name: those the server has or will receive. */
export const recordable = (utterance: Utterance) =>
  utterance.clientId !== null &&
  (utterance.fate === "server" || utterance.fate === "outbox" || utterance.fate === "pending");

export const sendFailedNotice = "Couldn't send that. It is in the message box. Listening again.";

/**
 * Stand-ins that are not the agent's words: the Edge turn's "Working on a reply…" and the
 * on-device stream's empty "…" before its first token.
 */
export function isPlaceholder(message: ChatMessage): boolean {
  return message.id.startsWith("agent-turn-pending-") || message.body.trim() === "…";
}

/**
 * Follows each utterance to its message: by key, or (when a copy replaces it without the
 * client's id) by its words, new since it was sent and not another utterance's. Calls onFailed
 * once for each that will not reach the server.
 */
export function trackUtterances(
  utterances: Utterance[],
  messages: ChatMessage[],
  onFailed: () => void
): void {
  const shownFor = (utterance: Utterance) =>
    messages.find(
      (message) =>
        message.author === "merchant" &&
        !message.system &&
        message.body === utterance.text &&
        !utterance.before.has(keyOf(message)) &&
        !utterances.some((other) => other !== utterance && other.key === keyOf(message))
    );
  for (const utterance of utterances) {
    if (utterance.key === null) {
      const shown = shownFor(utterance);
      if (!shown) continue;
      utterance.key = keyOf(shown);
      utterance.clientId = utterance.key;
    }
    let message = messages.find((item) => keyOf(item) === utterance.key);
    if (!message) {
      message = shownFor(utterance);
      if (message) utterance.key = keyOf(message);
    }
    const fate = utteranceFate(message, utterance.fate);
    if (fate === "failed" && utterance.fate !== "failed") onFailed();
    utterance.fate = fate;
  }
}

/**
 * Hands the agent's new messages to speech, each once (by key, so a local copy replaced by the
 * server's is not spoken again). Stand-ins are skipped; one still being written is previewed.
 */
export function routeReplies(
  messages: ChatMessage[],
  turn: {
    seen: Set<string>;
    spoken: Set<string>;
    busy: boolean;
    voice: Pick<ConversationVoice, "preview" | "final">;
    call: Pick<ActiveCall, "spokenMessages" | "startedAt">;
  }
): void {
  // Only answers to the call: nothing before its first utterance (a thread still loading when the
  // call started must not be read out), and nothing written well before the call began (the
  // allowance covers a device clock behind the server's).
  if (turn.call.spokenMessages === 0) return;
  const since = turn.call.startedAt.getTime() - historyAllowanceMs;
  for (const message of messages) {
    if (
      message.author !== "grogoniclaw" ||
      (message.createdAt !== undefined && Date.parse(message.createdAt) < since) ||
      turn.seen.has(keyOf(message)) ||
      turn.spoken.has(keyOf(message)) ||
      isPlaceholder(message)
    )
      continue;
    if (
      message.id.startsWith(agentPreviewIdPrefix) ||
      (message.id.startsWith("inference-agent-") && turn.busy)
    ) {
      turn.voice.preview(message.body);
      return;
    }
    turn.spoken.add(keyOf(message));
    turn.voice.final(message.body);
  }
}

/** How far before a call's start a message may be dated and still be heard as part of it. */
const historyAllowanceMs = 2 * 60 * 1000;

/**
 * Transcribes for a call; a failure retrying cannot fix (voice off, offline, quota) ends it.
 * The language hint is sent only when the person chose Kiswahili: otherwise the model detects the
 * language itself, so Kiswahili and English-Kiswahili mixing are never forced into English.
 */
export async function transcribeForCall(
  file: File,
  signal: AbortSignal,
  turnId?: string,
  /** The speech route: the signed-in API, or a storefront guest's (guestVoicePost). */
  post: VoicePost = postVoice
): Promise<string> {
  // Nothing worth sending (a recorder that stopped before its first packet): no upload, no bill.
  if (file.size < minimumRecordingBytes)
    throw new DictationError("empty", "No speech was heard.", "empty_recording");
  const language = transcriptionLanguageHint();
  try {
    return await transcribeRecording(post, file, {
      signal,
      ...(language ? { language } : {}),
      ...(turnId ? { requestId: turnId } : {}),
      online: globalThis.navigator?.onLine !== false
    });
  } catch (caught) {
    if (
      caught instanceof DictationError &&
      (caught.reason === "unavailable" || caught.reason === "quota")
    )
      throw new ConversationVoiceStop(
        caught.reason === "unavailable"
          ? "Voice calls are not available on this server."
          : caught.message,
        caught.category
      );
    throw caught;
  }
}

/** Retries for a record the server could not take yet (its messages still arriving). */
const retryDelaysMs = [10_000, 60_000];

/**
 * Sends call records for the signed-in account and retries a record the server cannot take yet
 * after 10 s and 60 s; after that, the next app start or reconnect sends it. Once closed (the chat
 * closed or the account changed) it schedules nothing: a timer must never send under whoever is
 * signed in later.
 */
export class CallRecords {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private closed = false;

  constructor(
    private readonly post: Post,
    private readonly queue: VoiceCallQueue,
    private readonly accountId: () => string | null
  ) {}

  async flush(): Promise<void> {
    const accountId = this.accountId();
    if (this.closed || accountId === null) return;
    this.settle(await flushVoiceCalls(this.post, this.queue, accountId));
  }

  async save(record: VoiceCallRecord): Promise<void> {
    this.attempt = 0;
    this.settle(await saveVoiceCall(this.post, record, this.queue));
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private settle(remaining: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const delay = retryDelaysMs[this.attempt];
    if (this.closed || remaining === 0 || delay === undefined) return;
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }
}

export const newCallId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** A call wired to this browser's microphone, voice-activity detection and transcription. */
export function createCallVoice(
  deps: Pick<ConversationVoiceDependencies, "send" | "speech" | "changed" | "endedByRequest"> & {
    /** How turns are transcribed; default the signed-in speech route (transcribeForCall). */
    transcribe?: ConversationVoiceDependencies["transcribe"];
    /** The agent's name and aliases, so "Amani, hang up" is recognized as a closing. */
    agentNames?: () => ReadonlyArray<string | null | undefined>;
    /** Where this person can go by voice right now, and how to get there. */
    navigation?: () => CallNavigation | undefined;
    /** Whether the agent's last message is a change waiting for its Confirm tap. */
    awaitingConfirmation?: () => boolean;
  }
): ConversationVoice {
  // The Silero detector (silero-activity.ts) loads while the call starts, never on data saver;
  // until it is here a turn uses the loudness detector, which raises its bar while the agent speaks.
  let silero: typeof SileroModule | null = null;
  if (sileroAllowed())
    void loadLazyModuleWithRecovery("silero-activity", () => import("./silero-activity"))
      .then((module) => {
        silero = module;
        return module.preloadSilero();
      })
      .catch(() => {});
  const { agentNames, awaitingConfirmation, navigation, transcribe, ...rest } = deps;
  const voice: ConversationVoice = new ConversationVoice({
    ...rest,
    endsCall: (text) => {
      const decision = detectCallEnd(text, agentNames?.() ?? []);
      return decision.end ? decision.language : null;
    },
    navigate: (text) => {
      // A change needs a tap (a microphone hears everyone), so a spoken yes says where to tap
      // instead of going to the agent as a new request.
      const yes = awaitingConfirmation?.() ? detectSpokenYes(text) : null;
      if (yes !== null) return tapToConfirmText[yes];
      const host = navigation?.();
      if (!host) return null;
      const command = detectNavigation(text, new Set(host.available), agentNames?.() ?? []);
      if (command === null) return null;
      host.go(command.destination);
      return navigationConfirmation(command);
    },
    record: () => startConversationRecording(),
    release: () => releaseConversationMicrophone(),
    fullDuplex: () => conversationEchoCancelled() !== false,
    isOnline: () => globalThis.navigator?.onLine !== false,
    onOnline: (listener) => {
      globalThis.addEventListener?.("online", listener);
      return () => globalThis.removeEventListener?.("online", listener);
    },
    watch: (recording, onActivity, onFailure) => {
      const stream = recording.stream;
      if (!stream) throw new Error("Microphone stream unavailable.");
      const options = { playing: () => voice.speaking };
      return silero
        ? silero.watchSpeech(stream, onActivity, onFailure, options)
        : watchVoiceActivity(stream, onActivity, onFailure, options);
    },
    transcribe: transcribe ?? transcribeForCall
  });
  return voice;
}

/** What a call may open by voice, as its host (the app shell) knows it right now. */
export interface CallNavigation {
  available: readonly VoiceDestination[];
  go(destination: VoiceDestination): void;
}

/** A sent utterance, before its message appears in the thread. */
export const newUtterance = (text: string, before: Set<string>): Utterance => ({
  text,
  before,
  key: null,
  clientId: null,
  fate: "pending"
});

/** The call in progress: what its record will say when it ends. */
export interface ActiveCall {
  callId: string;
  conversationId: string;
  accountId: string;
  startedAt: Date;
  /**
   * The last utterance sent. The hook reads it (and startedAt) when it renders: each change
   * comes with a call state change, which renders.
   */
  heard: string | null;
  spokenMessages: number;
  /** Each utterance sent, and what became of its message (see utteranceFate). */
  utterances: Utterance[];
  module: typeof Self;
}

/** What the hook lends a call it starts. */
export interface CallHost {
  conversationId: string;
  accountId: string;
  call: { current: ActiveCall | null };
  controller: { current: ConversationVoice | null };
  seen: { current: Set<string> };
  spoken: { current: Set<string> };
  chat: () => {
    messages: ChatMessage[];
    available: boolean;
    busy: boolean;
    send(text: string, options: { voiceCall: true; voiceSessionId: string }): void;
    /** The agent's name and aliases for this thread. */
    agentNames?: ReadonlyArray<string | null | undefined>;
    /** Screens this person can open by voice during the call. */
    navigation?: CallNavigation;
  };
  speech: ConversationVoiceDependencies["speech"];
  changed(state: ConversationVoiceState, notice?: string): void;
  closeCall(): void;
}

/**
 * Starts a call. Each utterance is sent as an ordinary text message (the agent acts on it as on
 * a typed one), remembered for the call's record, and what was already in the thread is never
 * read out. A failure ends the call's bookkeeping once.
 */
export function beginCall(host: CallHost, module: typeof Self): void {
  const activeCall: ActiveCall = {
    callId: newCallId(),
    conversationId: host.conversationId,
    accountId: host.accountId,
    startedAt: new Date(),
    heard: null,
    spokenMessages: 0,
    utterances: [],
    module
  };
  host.call.current = activeCall;
  host.seen.current = new Set(host.chat().messages.map(keyOf));
  host.spoken.current = new Set();
  const instance = createCallVoice({
    send: (text) => {
      const chat = host.chat();
      if (!chat.available || chat.busy) return false;
      host.seen.current = new Set(chat.messages.map(keyOf));
      host.spoken.current = new Set();
      chat.send(text, { voiceCall: true, voiceSessionId: activeCall.callId });
      if (host.call.current === activeCall) {
        activeCall.spokenMessages += 1;
        activeCall.utterances.push(newUtterance(text, host.seen.current));
      }
      activeCall.heard = text;
      return true;
    },
    speech: host.speech,
    agentNames: () => host.chat().agentNames ?? [],
    navigation: () => host.chat().navigation,
    awaitingConfirmation: () => host.chat().messages.at(-1)?.confirmationToken !== undefined,
    changed: (next, reason) => {
      host.changed(next, reason);
      // "failed", or "off" when the person ended the call by voice (hanging up by hand clears
      // the controller first, so this never closes a call twice).
      if ((next === "failed" || next === "off") && host.controller.current === instance) {
        host.controller.current = null;
        if (host.call.current === activeCall) host.closeCall();
      }
    }
  });
  host.controller.current = instance;
  instance.start();
}

/** Saves an ended call's record: the messages it sent that reached (or will reach) the server. */
export async function saveEndedCall(ended: ActiveCall, records: CallRecords): Promise<void> {
  const messageIds = ended.utterances.filter(recordable).map((utterance) => utterance.clientId!);
  if (!messageIds.length) return;
  await records.save({
    callId: ended.callId,
    conversationId: ended.conversationId,
    accountId: ended.accountId,
    startedAt: ended.startedAt.toISOString(),
    endedAt: new Date().toISOString(),
    messageIds
  });
}
