// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  type ConversationVoiceDependencies,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import { DictationError, type SpeechPlayback } from "../apps/web/src/messaging/voice-speech";
import { voiceFeedbackText } from "../apps/web/src/messaging/voice-feedback";
import {
  conversationEchoCancelled,
  releaseConversationMicrophone,
  startConversationRecording,
  type VoiceNoteRecording
} from "../apps/web/src/messaging/voice-note";
import type { VoiceActivity } from "../apps/web/src/messaging/voice-activity";

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};

function call(overrides: Partial<ConversationVoiceDependencies> = {}) {
  const states: ConversationVoiceState[] = [];
  const said: string[] = [];
  let online = true;
  const onlineListeners = new Set<() => void>();
  let activity!: (value: VoiceActivity) => void;
  let finishSpeech!: (outcome: "finished" | "stopped" | "failed") => void;
  const files: File[] = [];
  const record = vi.fn(async (): Promise<VoiceNoteRecording> => {
    const file = new File([`turn ${files.length}`.padEnd(1024, ".")], "t.webm", {
      type: "audio/webm"
    });
    files.push(file);
    return { startedAt: new Date(), cancel: vi.fn(), stop: vi.fn(async () => file) };
  });
  const transcribe = vi.fn(async (file: File) => `said ${files.indexOf(file)}`);
  const send = vi.fn(() => true);
  const release = vi.fn();
  const voice = new ConversationVoice({
    record,
    watch: (_recording, callback) => {
      activity = callback;
      return () => {};
    },
    transcribe,
    send,
    speech: {
      speak: (): SpeechPlayback => ({
        done: new Promise((resolve) => (finishSpeech = resolve)),
        stop: vi.fn()
      }),
      close: vi.fn(),
      say: async (text) => {
        said.push(text);
        return true;
      },
      hush: vi.fn()
    },
    changed: (state) => states.push(state),
    release,
    isOnline: () => online,
    onOnline: (listener) => {
      onlineListeners.add(listener);
      return () => onlineListeners.delete(listener);
    },
    ...overrides
  });
  return {
    voice,
    states,
    said,
    record,
    transcribe,
    send,
    release,
    files,
    utter: async () => {
      activity("speech");
      activity("silence");
      await flush();
    },
    activity: (value: VoiceActivity) => activity(value),
    reply: async (text: string) => {
      voice.final(text);
      await flush();
      finishSpeech("finished");
      await flush();
    },
    goOffline: () => (online = false),
    comeBack: async () => {
      online = true;
      [...onlineListeners].forEach((listener) => listener());
      await flush();
    },
    listening: () => onlineListeners.size
  };
}

afterEach(() => vi.useRealTimers());

describe("a continuous call", () => {
  it("sustains 20 consecutive turns with no screen taps, the microphone reopening each time", async () => {
    const c = call();
    c.voice.start();
    await flush();
    for (let turn = 0; turn < 20; turn += 1) {
      expect(c.states.at(-1)).toBe("listening");
      c.activity("speech");
      expect(c.states.at(-1)).toBe("user_speaking");
      c.activity("silence");
      await flush();
      expect(c.states.at(-1)).toBe("waiting");
      await c.reply(`Answer ${turn}.`);
    }
    expect(c.send).toHaveBeenCalledTimes(20);
    expect(c.states).not.toContain("failed");
    expect(c.release).not.toHaveBeenCalled();
    c.voice.stop();
    expect(c.release).toHaveBeenCalledOnce();
  });

  it("a cough is not a turn: back to listening, nothing sent", async () => {
    const c = call();
    c.voice.start();
    await flush();
    c.activity("speech");
    c.activity("noise");
    expect(c.states.at(-1)).toBe("listening");
    c.activity("silence");
    await flush();
    expect(c.transcribe).not.toHaveBeenCalled();
    c.voice.stop();
  });

  it("a lost connection holds the turn, says so, and sends the same recording when it is back", async () => {
    const c = call();
    c.voice.start();
    await flush();
    c.goOffline();
    c.transcribe.mockRejectedValueOnce(
      new DictationError("offline", "You are offline. Voice typing needs a connection.")
    );
    await c.utter();
    expect(c.states.at(-1)).toBe("reconnecting");
    expect(c.said).toEqual([voiceFeedbackText.en.connection_lost]);
    expect(c.release).toHaveBeenCalled(); // no microphone held while waiting
    const recordsBefore = c.record.mock.calls.length;
    await c.comeBack();
    expect(c.said.at(-1)).toBe(voiceFeedbackText.en.reconnected);
    // The held recording, not a new one: the person does not repeat themselves.
    expect(c.transcribe).toHaveBeenCalledTimes(2);
    expect(c.transcribe.mock.calls[1]![0]).toBe(c.files[0]);
    expect(c.send).toHaveBeenCalledWith("said 0");
    expect(c.record.mock.calls.length).toBe(recordsBefore);
    expect(c.listening()).toBe(0);
    c.voice.stop();
  });

  it("ends the call, saying why, when the connection stays away", async () => {
    vi.useFakeTimers();
    const c = call({ reconnectTimeoutMs: 30_000 });
    c.voice.start();
    await flush();
    c.goOffline();
    c.transcribe.mockRejectedValueOnce(new DictationError("offline", "Offline."));
    await c.utter();
    await vi.advanceTimersByTimeAsync(30_000);
    await flush();
    expect(c.states.at(-1)).toBe("failed");
    expect(c.listening()).toBe(0);
  });

  it("without echo cancellation the call does not listen while the agent speaks", async () => {
    const c = call({ fullDuplex: () => false });
    c.voice.start();
    await flush();
    await c.utter();
    const opened = c.record.mock.calls.length;
    c.voice.final("Rice is 150 shillings.");
    await flush();
    expect(c.states.at(-1)).toBe("speaking");
    expect(c.record.mock.calls.length).toBe(opened); // half-duplex: microphone closed
    await c.reply("");
    c.voice.bargeIn();
  });

  it("with echo cancellation it listens during the reply, for a spoken interruption", async () => {
    const c = call({ fullDuplex: () => true });
    c.voice.start();
    await flush();
    await c.utter();
    const opened = c.record.mock.calls.length;
    c.voice.final("Rice is 150 shillings.");
    await flush();
    expect(c.record.mock.calls.length).toBe(opened + 1);
    c.activity("speech"); // the person talks over the agent
    expect(c.states.at(-1)).toBe("user_speaking");
    c.voice.stop();
  });

  it("pausing (app hidden) lets the microphone go", async () => {
    const c = call();
    c.voice.start();
    await flush();
    c.voice.pause();
    expect(c.release).toHaveBeenCalledOnce();
    c.voice.stop();
  });
});

describe("the call's warm microphone", () => {
  it("asks for the microphone once per call, reuses it each turn, and releases it", async () => {
    const tracks = [
      {
        readyState: "live",
        stop: vi.fn(function (this: { readyState: string }) {
          this.readyState = "ended";
        }),
        getSettings: () => ({ echoCancellation: true })
      }
    ];
    const stream = {
      getTracks: () => tracks,
      getAudioTracks: () => tracks
    } as unknown as MediaStream;
    const getUserMedia = vi.fn(async () => stream);
    const recorderOptions: unknown[] = [];
    class Recorder {
      static isTypeSupported = () => true;
      constructor(_stream: MediaStream, options: unknown) {
        recorderOptions.push(options);
      }
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["x".repeat(600)]) });
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia }
    });
    try {
      for (let turn = 0; turn < 3; turn += 1) {
        const recording = await startConversationRecording();
        expect(await recording.stop()).toBeInstanceOf(File);
      }
      expect(getUserMedia).toHaveBeenCalledOnce();
      // Speech-sized Opus, not the browser's ~128 kbps default (a fifth of the data).
      expect(recorderOptions[0]).toMatchObject({ audioBitsPerSecond: expect.any(Number) });
      expect(
        (recorderOptions[0] as { audioBitsPerSecond: number }).audioBitsPerSecond
      ).toBeLessThanOrEqual(24_000);
      expect(tracks[0]!.stop).not.toHaveBeenCalled(); // kept between turns
      expect(conversationEchoCancelled()).toBe(true);
      releaseConversationMicrophone();
      expect(tracks[0]!.stop).toHaveBeenCalledOnce(); // indicator off
      expect(conversationEchoCancelled()).toBeNull();
      // A dead or released microphone is asked for again on the next turn.
      await startConversationRecording();
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    } finally {
      releaseConversationMicrophone();
      vi.unstubAllGlobals();
    }
  });
});
