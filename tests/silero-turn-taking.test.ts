// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  preloadSilero,
  resetSilero,
  sileroRedemptionMs,
  watchSpeech
} from "../apps/web/src/messaging/silero-activity";
import { endOfTurnSilenceMs } from "../apps/web/src/messaging/voice-turn-taking";

type Options = Record<string, (...args: unknown[]) => void> & {
  redemptionMs: number;
  minSpeechMs: number;
};

class FakeAudioContext {
  createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} });
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: () => {} });
  resume = async () => {};
  close = async () => {};
}

async function startSilero() {
  let options!: Options;
  const create = vi.fn(async (value: unknown) => {
    options = value as Options;
    return { destroy: async () => {} } as never;
  });
  const events: Array<[number, string]> = [];
  const stop = watchSpeech(
    {} as MediaStream,
    (activity) => events.push([Date.now(), activity]),
    () => events.push([Date.now(), "failure"]),
    { playing: () => false },
    create,
    () => new FakeAudioContext() as unknown as AudioContext
  );
  await vi.advanceTimersByTimeAsync(0);
  return { options, events, stop };
}

beforeEach(async () => {
  // jsdom reports the machine's own cores, and two or fewer mean a phone too small for Silero.
  Object.defineProperty(navigator, "hardwareConcurrency", { value: 8, configurable: true });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  resetSilero();
  await preloadSilero(async () => new Response(new ArrayBuffer(1)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Silero turn-taking", () => {
  it("waits the adaptive pause after Silero's own, so a long request is not cut off", async () => {
    const { options, events, stop } = await startSilero();
    expect(options.redemptionMs).toBe(sileroRedemptionMs);
    expect(options.minSpeechMs).toBe(200);
    options.onSpeechStart!();
    options.onSpeechRealStart!();
    expect(events.map(([, event]) => event)).toEqual(["speech"]);
    await vi.advanceTimersByTimeAsync(5_000); // speaking
    await vi.advanceTimersByTimeAsync(sileroRedemptionMs);
    options.onSpeechEnd!();
    const rest = endOfTurnSilenceMs(5_000) - sileroRedemptionMs;
    await vi.advanceTimersByTimeAsync(rest - 1);
    expect(events.map(([, event]) => event)).toEqual(["speech"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events.map(([, event]) => event)).toEqual(["speech", "silence"]);
    stop();
  });

  it("speech resuming within the pause continues the same utterance", async () => {
    const { options, events, stop } = await startSilero();
    options.onSpeechStart!();
    options.onSpeechRealStart!();
    await vi.advanceTimersByTimeAsync(4_000);
    options.onSpeechEnd!(); // a thinking pause...
    await vi.advanceTimersByTimeAsync(200);
    options.onSpeechStart!(); // ...and more words
    options.onSpeechRealStart!();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(events.map(([, event]) => event)).toEqual(["speech"]);
    options.onSpeechEnd!();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(events.map(([, event]) => event)).toEqual(["speech", "silence"]);
    stop();
  });

  it("stopping the turn cancels a pending end", async () => {
    const { options, events, stop } = await startSilero();
    options.onSpeechStart!();
    options.onSpeechRealStart!();
    options.onSpeechEnd!();
    stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(events.map(([, event]) => event)).toEqual(["speech"]);
  });
});
