// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  conversationReplyTimeoutNotice,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";
import type { SpeechPlayback } from "../apps/web/src/messaging/voice-speech";

function fixture(replyTimeoutMs?: number) {
  const states: ConversationVoiceState[] = [];
  const notices: string[] = [];
  const recordings: Array<VoiceNoteRecording & { cancel: ReturnType<typeof vi.fn> }> = [];
  let activity!: (value: "speech" | "silence") => void;
  let finishSpeech!: (outcome: "finished" | "stopped" | "failed") => void;
  const stopSpeech = vi.fn();
  const speak = vi.fn((): SpeechPlayback => ({
    done: new Promise((resolve) => (finishSpeech = resolve)),
    stop: stopSpeech
  }));
  const send = vi.fn(() => true);
  const transcribe = vi.fn<(file: File, signal: AbortSignal) => Promise<string>>(
    async () => "send one crate"
  );
  const close = vi.fn();
  const controller = new ConversationVoice({
    record: async () => {
      const recording = {
        startedAt: new Date(),
        cancel: vi.fn(),
        stop: vi.fn(async () => new File(["sound"], "voice.webm", { type: "audio/webm" }))
      };
      recordings.push(recording);
      return recording;
    },
    watch: (_recording, callback) => {
      activity = callback;
      return vi.fn();
    },
    transcribe,
    send,
    speech: { speak, close },
    changed: (state, notice) => {
      states.push(state);
      if (notice) notices.push(notice);
    },
    ...(replyTimeoutMs === undefined ? {} : { replyTimeoutMs })
  });
  return {
    controller,
    states,
    notices,
    recordings,
    speak,
    stopSpeech,
    send,
    transcribe,
    close,
    activity: (value: "speech" | "silence") => activity(value),
    finish: () => finishSpeech("finished")
  };
}

const flush = async () => {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
};

describe("hands-free voice conversation", () => {
  it("listens, sends after a pause, speaks a reply, and reopens the microphone", async () => {
    const f = fixture();
    f.controller.start();
    await flush();
    expect(f.states.at(-1)).toBe("listening");
    f.activity("speech");
    f.activity("silence");
    await flush();
    expect(f.send).toHaveBeenCalledWith("send one crate");
    expect(f.states.at(-1)).toBe("waiting");
    f.controller.final("Your order is ready.");
    await flush();
    expect(f.speak).toHaveBeenCalledWith("Your order is ready.");
    expect(f.states.at(-1)).toBe("speaking");
    f.finish();
    await flush();
    expect(f.states.at(-1)).toBe("listening");
    expect(f.recordings).toHaveLength(3);
    expect(f.recordings[1]!.cancel).toHaveBeenCalledOnce();
    f.controller.stop();
    expect(f.recordings[2]!.cancel).toHaveBeenCalledOnce();
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("interrupts playback on speech and queues a new turn while the old turn is busy", async () => {
    const f = fixture();
    f.controller.start();
    await flush();
    f.activity("speech");
    f.activity("silence");
    await flush();
    f.controller.preview("First sentence. More");
    await flush();
    f.activity("speech");
    expect(f.stopSpeech).toHaveBeenCalledOnce();
    expect(f.states.at(-1)).toBe("listening");
    f.send.mockReturnValueOnce(false);
    f.activity("silence");
    await flush();
    expect(f.states.at(-1)).toBe("queued");
    f.controller.readyToSend();
    expect(f.states.at(-1)).toBe("waiting");
    expect(f.send).toHaveBeenCalledTimes(3);
    f.controller.stop();
  });

  it("tap interrupts playback and disabling releases the microphone", async () => {
    const f = fixture();
    f.controller.start();
    await flush();
    f.activity("speech");
    f.activity("silence");
    await flush();
    f.controller.final("Hello.");
    await flush();
    f.controller.bargeIn();
    expect(f.stopSpeech).toHaveBeenCalledOnce();
    f.controller.stop();
    expect(f.recordings.at(-1)!.cancel).toHaveBeenCalledOnce();
  });

  it("releases a microphone granted after the session was stopped", async () => {
    let grant!: (recording: VoiceNoteRecording) => void;
    const cancel = vi.fn();
    const watch = vi.fn(() => () => {});
    const close = vi.fn();
    const machine = new ConversationVoice({
      record: () => new Promise((resolve) => (grant = resolve)),
      watch,
      transcribe: vi.fn(async () => ""),
      send: vi.fn(() => false),
      speech: {
        speak: vi.fn(() => ({ done: Promise.resolve("finished" as const), stop: vi.fn() })),
        close
      },
      changed: vi.fn()
    });
    machine.start();
    machine.stop();
    grant({ startedAt: new Date(), cancel, stop: vi.fn(async () => null) });
    await flush();
    expect(cancel).toHaveBeenCalledOnce();
    expect(watch).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("aborts a pending transcript and never sends it after stopping", async () => {
    const f = fixture();
    let resolve!: (text: string) => void;
    f.transcribe.mockImplementation(() => new Promise((done) => (resolve = done)));
    f.controller.start();
    await flush();
    f.activity("speech");
    f.activity("silence");
    await flush();
    const signal = f.transcribe.mock.calls[0]![1];
    f.controller.stop();
    expect(signal.aborted).toBe(true);
    resolve("late transcript");
    await flush();
    expect(f.send).not.toHaveBeenCalled();
  });

  it("listens again with a notice when the agent turn produces no reply", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(1_000);
      f.controller.start();
      await flush();
      f.activity("speech");
      f.activity("silence");
      await flush();
      expect(f.states.at(-1)).toBe("waiting");
      await vi.advanceTimersByTimeAsync(999);
      expect(f.states.at(-1)).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(f.notices).toEqual([conversationReplyTimeoutNotice]);
      expect(f.states.at(-1)).toBe("listening");
      expect(f.recordings).toHaveLength(2);
      f.controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps waiting once reply text starts arriving, and stopping cancels the wait", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(1_000);
      f.controller.start();
      await flush();
      f.activity("speech");
      f.activity("silence");
      await flush();
      f.controller.preview("Still thinking");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(f.notices).toEqual([]);
      expect(f.states.at(-1)).toBe("waiting");
      f.controller.stop();

      const g = fixture(1_000);
      g.controller.start();
      await flush();
      g.activity("speech");
      g.activity("silence");
      await flush();
      g.controller.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(g.notices).toEqual([]);
      expect(g.states.at(-1)).toBe("off");
    } finally {
      vi.useRealTimers();
    }
  });
});
