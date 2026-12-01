// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ConversationVoice,
  type ConversationVoiceState
} from "../apps/web/src/messaging/conversation-voice";
import {
  createSpeechSession,
  resetServerVoiceAvailability,
  type SpeechEnvironment,
  type SpeechPlayback
} from "../apps/web/src/messaging/voice-speech";
import {
  callRecordingBitsPerSecond,
  preferDeviceVoice,
  voiceDeviceProfile
} from "../apps/web/src/messaging/voice-device";
import { sileroAllowed } from "../apps/web/src/messaging/voice-activity";
import { holdReload, reloadWhenSafe } from "../apps/web/src/reload-guard";
import { VoiceCallPanel } from "../apps/web/src/VoiceCallPanel";
import type { useConversationVoice } from "../apps/web/src/hooks/useConversationVoice";
import type { VoiceNoteRecording } from "../apps/web/src/messaging/voice-note";
import type { VoiceActivity } from "../apps/web/src/messaging/voice-activity";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};

function setNavigator(values: {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
}) {
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(navigator, key, { configurable: true, value });
}

afterEach(() => {
  setNavigator({ deviceMemory: 8, hardwareConcurrency: 8, connection: {} });
  vi.unstubAllGlobals();
});

describe("device-aware voice", () => {
  it("a capable phone: Silero, 24 kbps recordings, server speech", () => {
    setNavigator({ deviceMemory: 4, hardwareConcurrency: 8, connection: { effectiveType: "4g" } });
    expect(voiceDeviceProfile()).toEqual({
      constrained: false,
      saveData: false,
      slowNetwork: false
    });
    expect(sileroAllowed()).toBe(true);
    expect(callRecordingBitsPerSecond()).toBe(24_000);
    expect(preferDeviceVoice()).toBe(false);
  });

  it("a 1 GB phone keeps the loudness detector and records at 16 kbps", () => {
    setNavigator({ deviceMemory: 1, hardwareConcurrency: 4, connection: { effectiveType: "4g" } });
    expect(voiceDeviceProfile().constrained).toBe(true);
    expect(sileroAllowed()).toBe(false);
    expect(callRecordingBitsPerSecond()).toBe(16_000);
    expect(preferDeviceVoice()).toBe(false); // data is not short, only memory
  });

  it("data saver or 2G also reads replies with the device's own voice", () => {
    setNavigator({ deviceMemory: 8, hardwareConcurrency: 8, connection: { saveData: true } });
    expect(sileroAllowed()).toBe(false);
    expect(preferDeviceVoice()).toBe(true);
    setNavigator({ connection: { effectiveType: "2g" } });
    expect(preferDeviceVoice()).toBe(true);
  });

  function speechEnvironment(deviceVoiceWorks: boolean) {
    const post = vi.fn(async () => ({ audioBase64: "AAAA", contentType: "audio/mpeg" }));
    const spoken: string[] = [];
    const played: string[] = [];
    const environment: SpeechEnvironment = {
      post: post as never,
      createAudio: vi.fn(() => {
        const audio = {
          src: "",
          onended: null as (() => void) | null,
          onerror: null as (() => void) | null,
          play: async () => {
            played.push(audio.src);
            setTimeout(() => audio.onended?.(), 0);
          },
          pause: () => {}
        };
        return audio;
      }),
      createObjectUrl: () => "blob:1",
      revokeObjectUrl: () => {},
      synthesis: {
        speak: (text, onEnd) => {
          if (deviceVoiceWorks) spoken.push(text);
          onEnd(deviceVoiceWorks);
        },
        cancel: () => {},
        prime: () => {}
      }
    };
    return { environment, post, spoken, played };
  }

  it("with preferDevice, a reply is spoken locally and no speech is downloaded", async () => {
    resetServerVoiceAvailability();
    const { environment, post, spoken } = speechEnvironment(true);
    const session = createSpeechSession(environment, { preferDevice: true });
    await expect(session.speak("Rice is 150 shillings.").done).resolves.toBe("finished");
    expect(spoken).toEqual(["Rice is 150 shillings."]);
    expect(post).not.toHaveBeenCalled();
  });

  it("with preferDevice, a device voice that cannot speak falls back to server speech", async () => {
    // Headless browsers and some phones expose speechSynthesis without a working voice.
    resetServerVoiceAvailability();
    const { environment, post, spoken } = speechEnvironment(false);
    const session = createSpeechSession(environment, { preferDevice: true });
    await expect(session.speak("Rice is 150 shillings.").done).resolves.toBe("finished");
    expect(spoken).toEqual([]);
    expect(post).toHaveBeenCalledWith(
      "/v1/voice/speak",
      expect.objectContaining({ text: "Rice is 150 shillings." }),
      expect.anything()
    );
  });
});

describe("mute", () => {
  function call() {
    const states: ConversationVoiceState[] = [];
    let activity!: (value: VoiceActivity) => void;
    let finishSpeech!: (outcome: "finished") => void;
    const record = vi.fn(async (): Promise<VoiceNoteRecording> => ({
      startedAt: new Date(),
      cancel: vi.fn(),
      stop: vi.fn(async () => new File(["x".repeat(1024)], "t.webm", { type: "audio/webm" }))
    }));
    const release = vi.fn();
    const speak = vi.fn((): SpeechPlayback => ({
      done: new Promise((resolve) => (finishSpeech = resolve)),
      stop: vi.fn()
    }));
    const voice = new ConversationVoice({
      record,
      watch: (_recording, callback) => {
        activity = callback;
        return () => {};
      },
      transcribe: async () => "Price of sugar?",
      send: () => true,
      speech: { speak, close: vi.fn() },
      changed: (state) => states.push(state),
      release
    });
    return {
      voice,
      states,
      record,
      release,
      speak,
      utter: async () => {
        activity("speech");
        activity("silence");
        await flush();
      },
      endReply: async () => {
        finishSpeech("finished");
        await flush();
      }
    };
  }

  it("switches the microphone off at once, and back on", async () => {
    const c = call();
    c.voice.start();
    await flush();
    c.voice.setMuted(true);
    expect(c.states.at(-1)).toBe("muted");
    expect(c.release).toHaveBeenCalledOnce();
    expect(c.voice.muted).toBe(true);
    const opened = c.record.mock.calls.length;
    c.voice.setMuted(false);
    await flush();
    expect(c.states.at(-1)).toBe("listening");
    expect(c.record.mock.calls.length).toBe(opened + 1);
    c.voice.stop();
  });

  it("a reply already coming is still spoken; afterwards the call stays muted", async () => {
    const c = call();
    c.voice.start();
    await flush();
    await c.utter();
    expect(c.states.at(-1)).toBe("waiting");
    c.voice.setMuted(true);
    c.voice.final("Sugar is 180 shillings.");
    await flush();
    expect(c.speak).toHaveBeenCalledWith("Sugar is 180 shillings.");
    const opened = c.record.mock.calls.length;
    await c.endReply();
    expect(c.states.at(-1)).toBe("muted");
    expect(c.record.mock.calls.length).toBe(opened); // nothing recorded while muted
    c.voice.stop();
    expect(c.voice.muted).toBe(false);
  });
});

describe("app updates during a call", () => {
  it("a service worker reload waits until the call ends", () => {
    const reload = vi.fn();
    const release = holdReload();
    reloadWhenSafe(reload);
    expect(reload).not.toHaveBeenCalled();
    release();
    release(); // idempotent
    expect(reload).toHaveBeenCalledOnce();
    const now = vi.fn();
    reloadWhenSafe(now);
    expect(now).toHaveBeenCalledOnce();
  });
});

describe("call panel controls", () => {
  let root: Root | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
  });
  const voice = (overrides: Partial<ReturnType<typeof useConversationVoice>>) =>
    ({
      state: "listening",
      error: null,
      enabled: true,
      startedAt: new Date(),
      heard: null,
      toggle: vi.fn(async () => {}),
      bargeIn: vi.fn(),
      finishUtterance: vi.fn(),
      dismissError: vi.fn(),
      muted: false,
      toggleMute: vi.fn(),
      ...overrides
    }) as ReturnType<typeof useConversationVoice>;

  it("offers Mute, Unmute and Type instead, with the muted state said in words", () => {
    const container = document.createElement("div");
    root = createRoot(container);
    const live = voice({});
    act(() => root!.render(<VoiceCallPanel voice={live} agentName="Shopkeeper" />));
    const buttons = () => [...container.querySelectorAll("button")];
    const mute = buttons().find((button) => button.textContent === "Mute")!;
    expect(mute.getAttribute("aria-pressed")).toBe("false");
    act(() => mute.click());
    expect(live.toggleMute).toHaveBeenCalledOnce();
    const typeInstead = buttons().find((button) => button.textContent === "Type instead")!;
    act(() => typeInstead.click());
    expect(live.toggle).toHaveBeenCalledOnce();

    const muted = voice({ state: "muted", muted: true });
    act(() => root!.render(<VoiceCallPanel voice={muted} agentName="Shopkeeper" />));
    expect(container.textContent).toContain("Muted · the agent can still speak");
    expect(
      buttons()
        .find((button) => button.textContent === "Unmute")!
        .getAttribute("aria-pressed")
    ).toBe("true");
  });
});
