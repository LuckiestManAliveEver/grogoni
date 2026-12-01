// @vitest-environment jsdom
/**
 * Phase 8 failure injection: every failure the release plan names, injected at the HTTP boundary
 * of the real call path (transcribeForCall -> transcribeRecording -> classification -> spoken
 * feedback), checking what the person hears and whether the call carries on. Recovery must be
 * audible wherever any voice path exists.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../apps/web/src/lib/api";
import type * as VoiceSpeechModule from "../apps/web/src/messaging/voice-speech";
import type { VoicePost, SpeechPlayback } from "../apps/web/src/messaging/voice-speech";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";
import type { VoiceActivity } from "../apps/web/src/messaging/voice-activity";
import { voiceFeedbackText } from "../apps/web/src/messaging/voice-feedback";

const http = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeechModule>()),
  postVoice: ((...args: Parameters<VoicePost>) => http.post(...args)) as VoicePost
}));
const { ConversationVoice, transcribeForCall } =
  await import("../apps/web/src/messaging/conversation-voice");
const { createSpeechSession, resetServerVoiceAvailability } =
  await import("../apps/web/src/messaging/voice-speech");

/** Lets the file read (a macrotask), the upload and the spoken prompt all settle. */
const flush = async () => {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  }
};
const en = voiceFeedbackText.en;

function call(options: { online?: boolean; fileBytes?: number } = {}) {
  const states: string[] = [];
  const said: string[] = [];
  const send = vi.fn(() => true);
  let activity!: (value: VoiceActivity) => void;
  const onlineListeners: Array<() => void> = [];
  const voice = new ConversationVoice({
    record: async (): Promise<VoiceNoteRecording> => ({
      startedAt: new Date(),
      cancel: vi.fn(),
      stop: async () =>
        new File(["x".repeat(options.fileBytes ?? 2048)], "t.webm", { type: "audio/webm" })
    }),
    watch: (_recording, callback) => {
      activity = callback;
      return () => {};
    },
    transcribe: transcribeForCall,
    send,
    speech: {
      speak: (): SpeechPlayback => ({ done: new Promise(() => {}), stop: vi.fn() }),
      close: vi.fn(),
      say: async (text) => {
        said.push(text);
        return true;
      }
    },
    changed: (state) => states.push(state),
    replyTimeoutMs: 50,
    progressAfterMs: 10_000,
    isOnline: () => options.online !== false,
    onOnline: (listener) => {
      onlineListeners.push(listener);
      return () => {};
    }
  });
  return {
    voice,
    states,
    said,
    send,
    turn: async () => {
      activity("speech");
      activity("silence");
      await flush();
    }
  };
}

// jsdom's File lacks arrayBuffer(); browsers have it.
if (!Blob.prototype.arrayBuffer)
  Blob.prototype.arrayBuffer = function (this: Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
// The browser says it is online; each case injects its own failure at the HTTP boundary.
Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

afterEach(() => {
  http.post.mockReset();
  vi.useRealTimers();
});

const failure = (status: number, code: string) => new ApiRequestError(status, code, { code });

describe("failure injection: transcription", () => {
  it.each([
    [
      "provider outage (502), after one silent retry",
      failure(502, "voice_provider_failed"),
      en.voice_service_trouble,
      true,
      2
    ],
    ["provider timeout", new Error("The request timed out."), en.voice_service_trouble, true, 2],
    [
      "usage store (database) down, after one retry",
      failure(503, "voice_usage_unavailable"),
      en.voice_service_trouble,
      true,
      2
    ],
    ["rate limited", failure(429, "voice_rate_limited"), en.slow_down, true, 1],
    [
      "unmeasurable or invalid audio",
      failure(400, "voice_audio_invalid"),
      en.not_understood,
      true,
      1
    ],
    ["unsupported format", failure(400, "voice_audio_unsupported"), en.not_understood, true, 1],
    ["empty transcript", { text: "   " }, en.not_understood, true, 1],
    ["daily quota exhausted", failure(429, "voice_quota_exceeded"), en.quota, false, 1],
    ["signed out (auth expired)", failure(401, "auth_required"), en.signed_out, false, 1],
    [
      "voice not configured on the server",
      failure(503, "voice_unavailable"),
      en.voice_service_trouble,
      false,
      1
    ]
  ])("%s: says why, %s", async (_name, injected, spoken, continues, uploads) => {
    if (injected instanceof Error) http.post.mockRejectedValue(injected);
    else http.post.mockResolvedValue(injected);
    const c = call();
    c.voice.start();
    await flush();
    await c.turn();
    await flush();
    expect(c.said).toEqual([spoken]);
    expect(http.post).toHaveBeenCalledTimes(uploads);
    expect(c.send).not.toHaveBeenCalled(); // never acted on
    if (continues) expect(c.states.at(-1)).toBe("listening");
    else expect(c.states.at(-1)).toBe("failed");
    c.voice.stop();
  });

  it("a recording too small to hold speech is never uploaded", async () => {
    const c = call({ fileBytes: 100 });
    c.voice.start();
    await flush();
    await c.turn();
    expect(http.post).not.toHaveBeenCalled();
    expect(c.said).toEqual([en.not_understood]);
    expect(c.states.at(-1)).toBe("listening");
    c.voice.stop();
  });

  it("network interruption: the call holds the turn and says so", async () => {
    http.post.mockRejectedValue(new TypeError("Failed to fetch"));
    const c = call({ online: false });
    c.voice.start();
    await flush();
    await c.turn();
    expect(c.states.at(-1)).toBe("reconnecting");
    expect(c.said).toEqual([en.connection_lost]);
    c.voice.stop();
  });

  it("three provider failures in a row end the call, saying why", async () => {
    http.post.mockRejectedValue(failure(502, "voice_provider_failed"));
    const c = call();
    c.voice.start();
    await flush();
    for (let turn = 0; turn < 3; turn += 1) await c.turn();
    await flush();
    expect(c.states.at(-1)).toBe("failed");
    expect(c.said.at(-1)).toBe(en.voice_service_trouble);
  });

  it("session cancellation mid-upload: nothing is sent, nothing is said", async () => {
    let resolve!: (value: { text: string }) => void;
    http.post.mockImplementation(() => new Promise((done) => (resolve = done)));
    const c = call();
    c.voice.start();
    await flush();
    await c.turn();
    const signal = (http.post.mock.calls[0]![2] as { signal: AbortSignal }).signal;
    c.voice.stop();
    expect(signal.aborted).toBe(true);
    resolve({ text: "Sell everything" });
    await flush();
    expect(c.send).not.toHaveBeenCalled();
    expect(c.said).toEqual([]);
  });
});

describe("failure injection: the agent and speech", () => {
  it("agent inference timeout: says no reply arrived and listens again", async () => {
    http.post.mockResolvedValue({ text: "Price of rice?" });
    const c = call();
    c.voice.start();
    await flush();
    await c.turn();
    expect(c.send).toHaveBeenCalledWith("Price of rice?");
    await new Promise((done) => setTimeout(done, 80));
    await flush();
    expect(c.said).toEqual([en.no_reply]);
    expect(c.states.at(-1)).toBe("listening");
    c.voice.stop();
  });

  function environment(synthesisWorks: boolean | null, playRefused = false) {
    const spoken: string[] = [];
    let urls = 0;
    return {
      spoken,
      env: {
        post: http.post as unknown as VoicePost,
        createAudio: () => {
          const audio = {
            src: "",
            onended: null as (() => void) | null,
            onerror: null as (() => void) | null,
            play: async () => {
              // The silent unlock clip plays (it ran inside the tap); the reply is refused.
              if (playRefused && audio.src !== "blob:1")
                throw new DOMException("no", "NotAllowedError");
              setTimeout(() => audio.onended?.(), 0);
            },
            pause: () => {}
          };
          return audio;
        },
        createObjectUrl: () => `blob:${(urls += 1)}`,
        revokeObjectUrl: () => {},
        synthesis:
          synthesisWorks === null
            ? null
            : {
                speak: (text: string, onEnd: (ok: boolean) => void) => {
                  if (synthesisWorks) spoken.push(text);
                  onEnd(synthesisWorks);
                },
                cancel: () => {},
                prime: () => {}
              }
      }
    };
  }

  it("speech provider outage: the device's voice reads the reply", async () => {
    resetServerVoiceAvailability();
    http.post.mockRejectedValue(failure(502, "voice_provider_failed"));
    const { env, spoken } = environment(true);
    const session = createSpeechSession(env);
    await expect(session.speak("Rice is 150 shillings.").done).resolves.toBe("finished");
    expect(spoken).toEqual(["Rice is 150 shillings."]);
  });

  it("playback refused by the browser: the device's voice reads the reply", async () => {
    resetServerVoiceAvailability();
    http.post.mockResolvedValue({ audioBase64: "AAAA", contentType: "audio/mpeg" });
    const { env, spoken } = environment(true, true);
    const session = createSpeechSession(env);
    await expect(session.speak("Rice is 150 shillings.").done).resolves.toBe("finished");
    expect(spoken).toEqual(["Rice is 150 shillings."]);
  });

  it("no browser speech and no speech service: reported as failed (the call shows it on screen)", async () => {
    resetServerVoiceAvailability();
    http.post.mockRejectedValue(failure(502, "voice_provider_failed"));
    const { env } = environment(null);
    const session = createSpeechSession(env);
    await expect(session.speak("Rice is 150 shillings.").done).resolves.toBe("failed");
  });
});
