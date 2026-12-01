// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../apps/web/src/lib/api";
import {
  ConversationVoice,
  conversationPlaybackFailedNotice,
  conversationRetryNotice,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import { DictationError, type SpeechPlayback } from "../apps/web/src/messaging/voice-speech";
import {
  classifyMicrophoneFailure,
  classifyTranscriptionFailure,
  endsCall,
  newVoiceTurnId,
  retriesSameRecording
} from "../apps/web/src/messaging/voice-failure";
import { feedbackForFailure, voiceFeedbackText } from "../apps/web/src/messaging/voice-feedback";
import {
  saveVoiceLanguage,
  transcriptionLanguageHint
} from "../apps/web/src/messaging/voice-language";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};

function call(transcribe: (file: File, signal: AbortSignal, turnId?: string) => Promise<string>) {
  const states: ConversationVoiceState[] = [];
  const notices: string[] = [];
  const said: string[] = [];
  let finishSaying!: () => void;
  const say = vi.fn((text: string) => {
    said.push(text);
    return new Promise<boolean>((resolve) => (finishSaying = () => resolve(true)));
  });
  const record = vi.fn(async (): Promise<VoiceNoteRecording> => ({
    startedAt: new Date(),
    cancel: vi.fn(),
    stop: vi.fn(async () => new File(["x".repeat(1024)], "v.webm", { type: "audio/webm" }))
  }));
  let activity!: (value: "speech" | "silence") => void;
  let finishSpeech!: (outcome: "finished" | "stopped" | "failed") => void;
  const send = vi.fn(() => true);
  const voice = new ConversationVoice({
    record,
    watch: (_recording, callback) => {
      activity = callback;
      return () => {};
    },
    transcribe: vi.fn(transcribe),
    send,
    speech: {
      speak: (): SpeechPlayback => ({
        done: new Promise((resolve) => (finishSpeech = resolve)),
        stop: vi.fn()
      }),
      close: vi.fn(),
      say,
      hush: vi.fn()
    },
    changed: (state, notice) => {
      states.push(state);
      if (notice) notices.push(notice);
    }
  });
  return {
    voice,
    states,
    notices,
    said,
    say,
    record,
    send,
    speak: () => activity("speech"),
    pause: () => activity("silence"),
    doneSaying: () => finishSaying(),
    endReply: (outcome: "finished" | "failed") => finishSpeech(outcome)
  };
}

afterEach(() => saveVoiceLanguage("en"));

describe("a call's turn failures are told apart, and said out loud", () => {
  it("sends the same recording once more after a provider hiccup, without bothering the person", async () => {
    const transcribe = vi
      .fn<(file: File, signal: AbortSignal, turnId?: string) => Promise<string>>()
      .mockRejectedValueOnce(
        new DictationError(
          "failed",
          "x",
          classifyTranscriptionFailure(new TypeError("Failed to fetch"))
        )
      )
      .mockResolvedValueOnce("Two bags of sugar");
    const c = call(transcribe);
    c.voice.start();
    await flush();
    c.speak();
    c.pause();
    await flush();
    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(transcribe.mock.calls[0]![0]).toBe(transcribe.mock.calls[1]![0]);
    // One turn id across both attempts, so the server logs join up.
    expect(transcribe.mock.calls[0]![2]).toMatch(/^voice-/u);
    expect(transcribe.mock.calls[1]![2]).toBe(transcribe.mock.calls[0]![2]);
    expect(c.send).toHaveBeenCalledWith("Two bags of sugar");
    expect(c.said).toEqual([]);
    c.voice.stop();
  });

  it("says why it did not understand, and opens the microphone only after saying it", async () => {
    const c = call(async () => {
      throw new DictationError("empty", "No speech was heard.");
    });
    c.voice.start();
    await flush();
    expect(c.record).toHaveBeenCalledTimes(1);
    c.speak();
    c.pause();
    await flush();
    expect(c.said).toEqual([voiceFeedbackText.en.not_understood]);
    expect(c.notices).toContain(conversationRetryNotice);
    // Still speaking the prompt: the microphone stays closed so the call cannot hear itself.
    expect(c.record).toHaveBeenCalledTimes(1);
    c.doneSaying();
    await flush();
    expect(c.record).toHaveBeenCalledTimes(2);
    expect(c.states.at(-1)).toBe("listening");
    c.voice.stop();
  });

  it("hearing nothing never ends the call, however often it happens", async () => {
    const c = call(async () => {
      throw new DictationError("empty", "No speech was heard.");
    });
    c.voice.start();
    await flush();
    for (let turn = 0; turn < 5; turn += 1) {
      c.speak();
      c.pause();
      await flush();
      c.doneSaying();
      await flush();
    }
    expect(c.states).not.toContain("failed");
    c.voice.stop();
  });

  it("says a dropped connection in the chosen language and keeps listening", async () => {
    saveVoiceLanguage("sw");
    const c = call(async () => {
      throw new DictationError("failed", "x", "network");
    });
    c.voice.start();
    await flush();
    c.speak();
    c.pause();
    await flush();
    // Retried once (same recording), then the prompt.
    expect(c.said).toEqual([voiceFeedbackText.sw.connection_lost]);
    expect(c.say.mock.calls[0]![1]).toBe(true);
    c.doneSaying();
    await flush();
    expect(c.states.at(-1)).toBe("listening");
    c.voice.stop();
  });

  it("says why before ending the call when no retry can help (a spent allowance)", async () => {
    const c = call(async () => {
      throw new DictationError("quota", "You have used today's voice allowance.");
    });
    c.voice.start();
    await flush();
    c.speak();
    c.pause();
    await flush();
    expect(c.said).toEqual([voiceFeedbackText.en.quota]);
    expect(c.states).not.toContain("failed");
    c.doneSaying();
    await flush();
    expect(c.states.at(-1)).toBe("failed");
    expect(c.notices.at(-1)).toBe("You have used today's voice allowance.");
  });

  it("a reply no voice could play is reported on screen and listening resumes", async () => {
    const c = call(async () => "Price of rice?");
    c.voice.start();
    await flush();
    c.speak();
    c.pause();
    await flush();
    c.voice.final("Rice is 150 shillings.");
    await flush();
    c.endReply("failed");
    await flush();
    expect(c.notices).toContain(conversationPlaybackFailedNotice);
    expect(c.states.at(-1)).toBe("listening");
    c.voice.stop();
  });
});

describe("voice failure classification", () => {
  it.each([
    [new ApiRequestError(400, "x", { code: "voice_audio_invalid" }), "unmeasurable_audio"],
    [new ApiRequestError(400, "x", { code: "voice_audio_unsupported" }), "unsupported_format"],
    [new ApiRequestError(503, "x", { code: "voice_unavailable" }), "provider_config"],
    [new ApiRequestError(429, "x", { code: "voice_quota_exceeded" }), "quota"],
    [new ApiRequestError(429, "x", { code: "voice_rate_limited" }), "rate_limited"],
    [new ApiRequestError(502, "x", { code: "voice_provider_failed" }), "provider_failed"],
    [new ApiRequestError(503, "x", { code: "voice_usage_unavailable" }), "usage_store"],
    [new ApiRequestError(401, "x", { code: "auth_required" }), "auth"],
    [new TypeError("Failed to fetch"), "network"],
    [new Error("The request timed out."), "provider_timeout"],
    [new Error("???"), "unknown"]
  ])("%s is %s", (error, category) => {
    expect(classifyTranscriptionFailure(error)).toBe(category);
  });

  it("maps microphone errors", () => {
    expect(classifyMicrophoneFailure({ name: "NotAllowedError" })).toBe("mic_denied");
    expect(classifyMicrophoneFailure({ reason: "unsupported" })).toBe("mic_unavailable");
    expect(classifyMicrophoneFailure({ name: "NotReadableError" })).toBe("mic_unavailable");
    expect(classifyMicrophoneFailure(new Error("boom"))).toBe("recording_failed");
  });

  it("retries only in-transit or provider failures; ends only on unfixable ones", () => {
    expect(retriesSameRecording("network")).toBe(true);
    expect(retriesSameRecording("rate_limited")).toBe(false);
    expect(retriesSameRecording("quota")).toBe(false);
    expect(retriesSameRecording("unmeasurable_audio")).toBe(false);
    expect(endsCall("quota")).toBe(true);
    expect(endsCall("network")).toBe(false);
    expect(feedbackForFailure("unmeasurable_audio")).toBe("not_understood");
  });

  it("turn ids fit the server's x-request-id pattern for voice turns", () => {
    expect(newVoiceTurnId()).toMatch(/^voice-[A-Za-z0-9_-]{8,80}$/u);
  });

  it("does not force English transcription; a Kiswahili choice is a hint", () => {
    saveVoiceLanguage("en");
    expect(transcriptionLanguageHint()).toBeUndefined();
    saveVoiceLanguage("sw");
    expect(transcriptionLanguageHint()).toBe("sw");
  });

  it("every feedback prompt has a Kiswahili equivalent", () => {
    expect(Object.keys(voiceFeedbackText.sw).sort()).toEqual(
      Object.keys(voiceFeedbackText.en).sort()
    );
  });
});
