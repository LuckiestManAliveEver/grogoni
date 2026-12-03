// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  ConversationVoiceStop,
  conversationReplyTimeoutNotice,
  conversationRetryNotice,
  conversationTranscriptionAttempts,
  flushVoiceCalls,
  saveVoiceCall,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import { ApiRequestError } from "../apps/web/src/lib/api";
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
    // Interrupted by speech: the person is talking now.
    expect(f.states.at(-1)).toBe("user_speaking");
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

  it("a late reply is spoken while listening, but never over someone who started talking", async () => {
    const f = fixture();
    f.controller.start();
    await flush();
    expect(f.states.at(-1)).toBe("listening");
    f.controller.final("Late answer.");
    expect(f.speak).toHaveBeenCalledWith("Late answer.");
    f.finish();
    await flush();
    expect(f.states.at(-1)).toBe("listening");
    f.activity("speech");
    f.controller.final("Another late answer.");
    expect(f.speak).toHaveBeenCalledTimes(1);
    f.controller.stop();
  });

  it("a failed transcription does not hang up: it says so and listens again", async () => {
    const f = fixture();
    f.transcribe.mockRejectedValueOnce(new Error("upload dropped"));
    f.controller.start();
    await flush();
    f.activity("speech");
    f.activity("silence");
    await flush();
    expect(f.notices).toEqual([conversationRetryNotice]);
    expect(f.states.at(-1)).toBe("listening");
    expect(f.recordings).toHaveLength(2);
    // The next utterance goes through, and resets the failure count.
    f.activity("speech");
    f.activity("silence");
    await flush();
    expect(f.send).toHaveBeenCalledWith("send one crate");
    f.controller.stop();
  });

  it(`ends the call after ${conversationTranscriptionAttempts} failed transcriptions in a row`, async () => {
    const f = fixture();
    f.transcribe.mockRejectedValue(new Error("provider down"));
    f.controller.start();
    await flush();
    for (let attempt = 1; attempt <= conversationTranscriptionAttempts; attempt += 1) {
      f.activity("speech");
      f.activity("silence");
      await flush();
    }
    expect(f.states.at(-1)).toBe("failed");
    expect(f.notices.at(-1)).toBe("Could not transcribe your speech.");
    expect(f.notices.filter((notice) => notice === conversationRetryNotice)).toHaveLength(
      conversationTranscriptionAttempts - 1
    );
    expect(f.close).toHaveBeenCalled();
    expect(f.recordings.every((recording) => recording.cancel.mock.calls.length <= 1)).toBe(true);
  });

  it("ends the call at once when retrying cannot help (quota, offline, voice off)", async () => {
    const f = fixture();
    f.transcribe.mockRejectedValueOnce(new ConversationVoiceStop("Daily voice allowance used."));
    f.controller.start();
    await flush();
    f.activity("speech");
    f.activity("silence");
    await flush();
    expect(f.states.at(-1)).toBe("failed");
    expect(f.notices).toEqual(["Daily voice allowance used."]);
    expect(f.recordings).toHaveLength(1);
  });
});

function memoryQueue(initial: string | null = null) {
  let value = initial;
  return {
    read: () => value,
    write: (next: string | null) => void (value = next),
    records: () => (value === null ? [] : (JSON.parse(value) as Array<{ callId: string }>))
  };
}

describe("saving a finished call", () => {
  const record = {
    callId: "call-1234-abcd",
    conversationId: "chat/1",
    accountId: "account-1",
    startedAt: new Date(Date.now() - 134_000).toISOString(),
    endedAt: new Date().toISOString(),
    messageIds: ["client-1", "client-2", "client-3"]
  };
  const refusal = (status: number, code: string) =>
    new ApiRequestError(status, "refused", { code });

  it("posts the record to the chat (conversation in the path only) and clears it", async () => {
    const post = vi.fn(async () => ({}));
    const queue = memoryQueue();
    await saveVoiceCall(post, record, queue);
    expect(post).toHaveBeenCalledWith("/v1/conversations/chat%2F1/voice-calls", {
      callId: "call-1234-abcd",
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      messageIds: ["client-1", "client-2", "client-3"]
    });
    expect(queue.records()).toEqual([]);
  });

  it("keeps a record it could not send (offline, ended as the tab closed) and sends it later", async () => {
    const queue = memoryQueue();
    await saveVoiceCall(vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), record, queue);
    expect(queue.records().map((item) => item.callId)).toEqual(["call-1234-abcd"]);
    // Still waiting while the spoken messages are in the outbox, while signed out, or rate limited.
    for (const error of [
      refusal(409, "voice_call_messages_pending"),
      refusal(401, "auth_required"),
      refusal(429, "rate_limited")
    ]) {
      await flushVoiceCalls(vi.fn().mockRejectedValue(error), queue, "account-1");
      expect(queue.records()).toHaveLength(1);
    }
    const post = vi.fn(async () => ({}));
    await expect(flushVoiceCalls(post, queue, "account-1")).resolves.toBe(0);
    expect(post).toHaveBeenCalledOnce();
    expect(queue.records()).toEqual([]);
  });

  it("drops a record the server refuses for good, and only that one", async () => {
    const queue = memoryQueue();
    const other = { ...record, callId: "call-5678-efgh" };
    await saveVoiceCall(vi.fn().mockRejectedValue(new TypeError("offline")), record, queue);
    const post = vi
      .fn()
      .mockRejectedValueOnce(refusal(409, "voice_call_overlap"))
      .mockRejectedValueOnce(new TypeError("offline"));
    await saveVoiceCall(post, other, queue);
    expect(queue.records().map((item) => item.callId)).toEqual(["call-5678-efgh"]);
    await flushVoiceCalls(
      vi.fn().mockRejectedValue(refusal(400, "voice_call_invalid")),
      queue,
      "account-1"
    );
    expect(queue.records()).toEqual([]);
  });

  it("never queues a call twice, ignores damaged storage, and forgets week-old records", async () => {
    const queue = memoryQueue("not json");
    const failing = vi.fn().mockRejectedValue(new TypeError("offline"));
    await saveVoiceCall(failing, record, queue);
    await saveVoiceCall(failing, record, queue);
    expect(queue.records()).toHaveLength(1);
    const stale = memoryQueue(
      JSON.stringify([{ ...record, endedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() }])
    );
    const post = vi.fn(async () => ({}));
    await flushVoiceCalls(post, stale, "account-1");
    expect(post).not.toHaveBeenCalled();
  });

  it("sends only the signed-in account's records", async () => {
    const queue = memoryQueue(
      JSON.stringify([record, { ...record, callId: "call-other-acct", accountId: "account-2" }])
    );
    const post = vi.fn(async () => ({}));
    await expect(flushVoiceCalls(post, queue, "account-2")).resolves.toBe(0);
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]![1]).toMatchObject({ callId: "call-other-acct" });
    expect(post.mock.calls[0]![1]).not.toHaveProperty("accountId");
    expect(queue.records().map((item) => item.callId)).toEqual(["call-1234-abcd"]);
  });

  it("after a day, records the messages that arrived instead of waiting for the rest", async () => {
    const dayOld = {
      ...record,
      endedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
    };
    const post = vi.fn(async () => ({}));
    await flushVoiceCalls(
      post,
      memoryQueue(JSON.stringify([dayOld, { ...record, callId: "call-fresh-01" }])),
      "account-1"
    );
    expect(post.mock.calls[0]![1]).toMatchObject({ allowPartial: true });
    expect(post.mock.calls[1]![1]).not.toHaveProperty("allowPartial");
  });
});

describe("a call turn's latency measures", () => {
  /** A call on a fake clock whose reply is heard when the test says so. */
  function timedCall() {
    let clock = 10_000;
    let activity!: (value: "speech" | "silence", quietMs?: number) => void;
    let stopRecording!: (file: File) => void;
    const heard: Array<() => void> = [];
    const measures: Array<{ name: string; ms: number; id: unknown }> = [];
    const measure = vi.spyOn(performance, "measure").mockImplementation(((
      name: string,
      options: PerformanceMeasureOptions
    ) => {
      measures.push({
        name,
        ms: Math.round((options.end as number) - (options.start as number)),
        id: (options.detail as { clientMessageId?: unknown }).clientMessageId
      });
      return undefined as unknown as PerformanceMeasure;
    }) as typeof performance.measure);
    vi.spyOn(performance, "now").mockImplementation(() => 1_000_000);
    const speak = vi.fn((): SpeechPlayback => {
      const started = new Promise<void>((resolve) => heard.push(() => resolve()));
      // Each part "plays" instantly once heard.
      return { done: started.then(() => "finished" as const), started, stop: vi.fn() };
    });
    const controller = new ConversationVoice({
      record: async () => ({
        startedAt: new Date(),
        cancel: vi.fn(),
        stop: () => new Promise<File>((resolve) => (stopRecording = resolve))
      }),
      watch: (_recording, callback) => {
        activity = callback;
        return vi.fn();
      },
      transcribe: async () => "send one crate",
      send: () => true,
      speech: { speak, close: vi.fn() },
      changed: vi.fn(),
      now: () => clock
    });
    return {
      controller,
      speak,
      measures,
      restore: () => measure.mockRestore(),
      activity: (value: "speech" | "silence", quietMs?: number) => activity(value, quietMs),
      stopRecording: () => stopRecording(new File(["sound"], "voice.webm")),
      heard: (index = 0) => heard[index]!(),
      advance: (ms: number) => (clock += ms)
    };
  }

  it("measures end of turn, first audio when requested, first heard and the full turn", async () => {
    const call = timedCall();
    try {
      call.controller.start();
      await flush();
      call.activity("speech");
      // The detector waited 900 ms of quiet before saying the turn ended.
      call.activity("silence", 900);
      call.advance(150); // stopping the recorder
      call.stopRecording();
      await flush();
      call.advance(3_500); // the agent answers
      call.controller.final("Your order is ready. It ships today from the Kisumu depot.");
      await flush();
      expect(call.speak).toHaveBeenCalledWith(
        "Your order is ready. It ships today from the Kisumu depot."
      );
      // Requested is not heard: first_audio keeps its meaning (requested), first_heard waits.
      expect(call.measures.map(({ name, ms }) => [name, ms])).toEqual([
        ["voice.end_of_turn_ms", 1_050],
        ["voice.transcribe_ms", 0],
        ["voice.first_audio_ms", 3_500]
      ]);
      // A second message of the same turn arrives while the first is still being fetched.
      call.controller.final("Anything else?");
      call.advance(1_200); // the speech request
      call.heard();
      await flush();
      expect(call.measures.map(({ name, ms }) => [name, ms])).toEqual([
        ["voice.end_of_turn_ms", 1_050],
        ["voice.transcribe_ms", 0],
        ["voice.first_audio_ms", 3_500],
        // From the recording's end: answer 3.5 s plus speech request 1.2 s.
        ["voice.first_heard_ms", 4_700],
        // From the end of speech: the 1,050 ms end of turn on top.
        ["voice.full_turn_ms", 5_750]
      ]);
      const ids = new Set(call.measures.map((entry) => entry.id));
      expect(ids.size).toBe(1);
      expect([...ids][0]).toMatch(/^voice-[0-9a-z]+$/u);
      // The second message is packed (no lead) and, heard later, is not a second first heard.
      expect(call.speak).toHaveBeenLastCalledWith("Anything else?", { lead: false });
      call.advance(5_000);
      call.heard(1);
      await flush();
      expect(call.measures).toHaveLength(5);
      call.controller.stop();
    } finally {
      call.restore();
      vi.restoreAllMocks();
    }
  });

  it("skips the end-of-speech measures when the detector did not say when speech ended", async () => {
    const call = timedCall();
    try {
      call.controller.start();
      await flush();
      call.activity("speech");
      call.activity("silence");
      call.stopRecording();
      await flush();
      call.controller.final("Done.");
      await flush();
      call.heard();
      await flush();
      expect(call.measures.map((entry) => entry.name)).toEqual([
        "voice.transcribe_ms",
        "voice.first_audio_ms",
        "voice.first_heard_ms"
      ]);
      call.controller.stop();
    } finally {
      call.restore();
      vi.restoreAllMocks();
    }
  });
});
