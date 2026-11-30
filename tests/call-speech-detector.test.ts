// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type * as VoiceActivity from "../apps/web/src/messaging/voice-activity";
import type * as VoiceNote from "../apps/web/src/messaging/voice-note";

const fakes = vi.hoisted(() => ({
  allowed: true,
  moduleLoaded: vi.fn(),
  preload: vi.fn(async () => true),
  watchSpeech: vi.fn(),
  loudness: vi.fn(),
  stop: vi.fn()
}));
vi.mock("../apps/web/src/messaging/silero-activity", () => {
  fakes.moduleLoaded();
  return { preloadSilero: fakes.preload, watchSpeech: fakes.watchSpeech };
});
vi.mock("../apps/web/src/messaging/voice-activity", async (original) => ({
  ...(await original<typeof VoiceActivity>()),
  sileroAllowed: () => fakes.allowed,
  watchVoiceActivity: fakes.loudness
}));
vi.mock("../apps/web/src/messaging/voice-note", async (original) => ({
  ...(await original<typeof VoiceNote>()),
  startConversationRecording: async () => ({
    startedAt: new Date(),
    stream: { id: "mic" } as unknown as MediaStream,
    cancel: vi.fn(),
    stop: vi.fn(async () => null)
  })
}));
const { createCallVoice } = await import("../apps/web/src/messaging/conversation-voice");

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};
function call() {
  fakes.watchSpeech.mockReset().mockImplementation(() => fakes.stop);
  fakes.loudness.mockReset().mockImplementation(() => fakes.stop);
  fakes.preload.mockClear();
  return createCallVoice({
    send: () => true,
    speech: {
      speak: vi.fn(() => ({ done: new Promise<"finished">(() => {}), stop: vi.fn() })),
      close: vi.fn()
    },
    changed: () => {}
  });
}

describe("which speech detector a call turn uses", () => {
  it("on data saver never loads Silero at all, and listens by loudness", async () => {
    fakes.allowed = false;
    fakes.moduleLoaded.mockClear();
    const voice = call();
    voice.start();
    await flush();
    expect(fakes.preload).not.toHaveBeenCalled();
    expect(fakes.watchSpeech).not.toHaveBeenCalled();
    expect(fakes.loudness).toHaveBeenCalledOnce();
    voice.stop();
  });

  it("otherwise loads Silero when the call starts and hands each turn to it on the call's stream", async () => {
    fakes.allowed = true;
    const voice = call();
    await flush(); // the module arrives before the first turn opens
    voice.start();
    await flush();
    expect(fakes.preload).toHaveBeenCalledOnce();
    expect(fakes.watchSpeech).toHaveBeenCalledOnce();
    expect(fakes.watchSpeech.mock.calls[0]![0]).toMatchObject({ id: "mic" });
    voice.stop();
    expect(fakes.stop).toHaveBeenCalled();
  });

  it("tells the detector when the agent is speaking (its echo guard)", async () => {
    fakes.allowed = false;
    const voice = call();
    voice.start();
    await flush();
    const options = fakes.loudness.mock.calls[0]![3] as { playing: () => boolean };
    expect(options.playing()).toBe(false);
    voice.final("The reply."); // a late reply while listening plays
    expect(voice.speaking).toBe(true);
    expect(options.playing()).toBe(true);
    voice.stop();
  });
});
