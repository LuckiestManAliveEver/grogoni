// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as VoiceActivity from "../apps/web/src/messaging/voice-activity";

const loud = vi.hoisted(() => ({
  watch: vi.fn(),
  stop: vi.fn(),
  emit: null as null | ((activity: "speech" | "silence") => void)
}));
vi.mock("../apps/web/src/messaging/voice-activity", async (original) => ({
  ...(await original<typeof VoiceActivity>()),
  watchVoiceActivity: loud.watch
}));
const { preloadSilero, resetSilero, sileroReady, voiceVadAssetPath, watchSpeech } =
  await import("../apps/web/src/messaging/silero-activity");
const { VoiceActivityDetector, echoGuardFactor, speechLevel, sileroAllowed } =
  await import("../apps/web/src/messaging/voice-activity");

const flush = async () => {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
};
const ok = vi.fn(async () => new Response("ok"));

// jsdom reports the machine's own cores, and two or fewer mean a phone too small for Silero.
beforeEach(() => {
  Object.defineProperty(navigator, "hardwareConcurrency", { value: 8, configurable: true });
  loud.watch.mockReset().mockImplementation((_stream, emit) => {
    loud.emit = emit;
    return loud.stop;
  });
  loud.stop.mockReset();
});
afterEach(() => {
  resetSilero();
  performance.clearMarks();
  Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
});

describe("downloading the Silero detector", () => {
  it("fetches the engine, model and worklet from our own origin once, then is ready", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    expect(sileroReady()).toBe(false);
    await expect(preloadSilero(fetcher)).resolves.toBe(true);
    await preloadSilero(fetcher);
    expect(sileroReady()).toBe(true);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/voice-vad/ort-wasm-simd-threaded.wasm",
      "/voice-vad/ort-wasm-simd-threaded.mjs",
      "/voice-vad/silero_vad_v5.onnx",
      "/voice-vad/vad.worklet.bundle.min.js"
    ]);
  });

  it("serves exactly the files it fetches (vite.config.ts copies them from node_modules)", () => {
    const config = readFileSync("apps/web/vite.config.ts", "utf8");
    for (const path of [
      '"dist/ort-wasm-simd-threaded.wasm"',
      '"dist/ort-wasm-simd-threaded.mjs"',
      '"dist/silero_vad_v5.onnx"',
      '"dist/vad.worklet.bundle.min.js"'
    ])
      expect(config).toContain(path);
    expect(voiceVadAssetPath).toBe("/voice-vad/");
  });

  it("is not allowed, and never downloads, on data saver", async () => {
    Object.defineProperty(navigator, "connection", {
      value: { saveData: true },
      configurable: true
    });
    expect(sileroAllowed()).toBe(false);
    const fetcher = vi.fn();
    await expect(preloadSilero(fetcher)).resolves.toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("is not ready after a failed download, and a later call tries again", async () => {
    await expect(preloadSilero(vi.fn(async () => new Response("", { status: 404 })))).resolves.toBe(
      false
    );
    expect(sileroReady()).toBe(false);
    await expect(preloadSilero(ok)).resolves.toBe(true);
  });
});

function fakeVad() {
  type Options = Record<string, unknown> & {
    onFrameProcessed(probabilities: unknown, frame: Float32Array): void;
    onSpeechRealStart(): void;
    onSpeechEnd(audio: Float32Array): void;
    onVADMisfire(): void;
    getStream(): Promise<MediaStream>;
    ortConfig(ort: { env: { wasm: { numThreads?: number }; logLevel?: string } }): void;
  };
  let options!: Options;
  const vad = { destroy: vi.fn(async () => {}) };
  let resolve!: (value: typeof vad) => void;
  let reject!: (error: Error) => void;
  const create = vi.fn((given: unknown) => {
    options = given as Options;
    return new Promise((res, rej) => {
      resolve = res as typeof resolve;
      reject = rej;
    });
  });
  const context = { resume: vi.fn(async () => {}), close: vi.fn(async () => {}) };
  return {
    create: create as never,
    newContext: (() => context) as never,
    context,
    vad,
    options: () => options,
    ready: async () => {
      resolve(vad);
      await flush();
    },
    fail: async () => {
      reject(new Error("no wasm"));
      await flush();
    },
    frame: (level: number) => options.onFrameProcessed({}, new Float32Array(512).fill(level))
  };
}

describe("a call turn's speech detection", () => {
  const stream = { id: "call-mic" } as unknown as MediaStream;
  const watch = (fake: ReturnType<typeof fakeVad>, playing = () => false) => {
    const activity = vi.fn();
    const failure = vi.fn();
    const stop = watchSpeech(stream, activity, failure, { playing }, fake.create, fake.newContext);
    return { activity, failure, stop, heard: () => activity.mock.calls.map(([value]) => value) };
  };

  it("uses only the loudness detector until Silero is downloaded", () => {
    const fake = fakeVad();
    const turn = watch(fake);
    expect(loud.watch).toHaveBeenCalledOnce();
    expect(fake.create).not.toHaveBeenCalled();
    turn.stop();
    expect(loud.stop).toHaveBeenCalledOnce();
  });

  it("listens with loudness from the first instant, then hands over to Silero once it runs", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    expect(loud.watch).toHaveBeenCalledOnce();
    expect(fake.options()).toMatchObject({
      model: "v5",
      baseAssetPath: "/voice-vad/",
      onnxWASMBasePath: "/voice-vad/",
      audioContext: fake.context
    });
    await expect(fake.options().getStream()).resolves.toBe(stream);
    const ort = { env: { wasm: {} as { numThreads?: number } } };
    fake.options().ortConfig(ort);
    expect(ort.env.wasm.numThreads).toBe(1);
    expect(fake.context.resume).toHaveBeenCalled();
    await fake.ready();
    expect(loud.stop).toHaveBeenCalledOnce();
    fake.options().onSpeechStart();
    fake.options().onSpeechRealStart();
    fake.options().onSpeechEnd(new Float32Array());
    // Silero's own 600 ms, then the rest of the adaptive end-of-turn pause.
    expect(turn.heard()).toEqual(["speech"]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(turn.heard()).toEqual(["speech", "silence"]);
    // With how long ago speech ended: Silero's 600 ms plus the rest of the pause.
    const quietMs = turn.activity.mock.calls[1]![1] as number;
    expect(quietMs).toBeGreaterThanOrEqual(600);
    expect(quietMs).toBeLessThan(2_000);
    turn.stop();
    expect(fake.vad.destroy).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalled();
  });

  it("a quick word said while Silero loads is caught by the loudness detector", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    loud.emit!("speech");
    (loud.emit as (activity: "silence", quietMs: number) => void)("silence", 820);
    expect(turn.heard()).toEqual(["speech", "silence"]);
    // The loudness detector's quiet time is passed on as it is.
    expect(turn.activity).toHaveBeenLastCalledWith("silence", 820);
  });

  it("does not take over in the middle of an utterance the loudness detector is following", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    loud.emit!("speech");
    await fake.ready();
    expect(fake.vad.destroy).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalled();
    expect(loud.stop).not.toHaveBeenCalled();
    fake.options().onSpeechRealStart(); // ignored: Silero never took over this turn
    loud.emit!("silence");
    expect(turn.heard()).toEqual(["speech", "silence"]);
  });

  it("interrupting the agent is left to the loudness detector: a turn opened during playback", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    watch(fake, () => true);
    expect(loud.watch).toHaveBeenCalledOnce();
    expect(fake.create).not.toHaveBeenCalled();
  });

  it("goes back to the loudness detector when a reply starts while Silero listens", async () => {
    await preloadSilero(ok);
    let playing = false;
    const fake = fakeVad();
    const turn = watch(fake, () => playing);
    await fake.ready();
    expect(loud.stop).toHaveBeenCalledOnce();
    playing = true;
    fake.frame(0.01);
    expect(fake.vad.destroy).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalled();
    expect(loud.watch).toHaveBeenCalledTimes(2);
    // The reply's echo reaching Silero changes nothing; the loudness detector now decides.
    fake.options().onSpeechRealStart();
    fake.options().onSpeechEnd(new Float32Array());
    expect(turn.heard()).toEqual([]);
    loud.emit!("speech");
    expect(turn.heard()).toEqual(["speech"]);
  });

  it("does not take over when Silero arrives while the agent is speaking", async () => {
    await preloadSilero(ok);
    let playing = false;
    const fake = fakeVad();
    watch(fake, () => playing);
    playing = true;
    await fake.ready();
    expect(fake.vad.destroy).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalled();
    expect(loud.stop).not.toHaveBeenCalled();
  });

  it("a silence Silero reports for speech it never reported is not passed on", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    await fake.ready();
    fake.options().onSpeechEnd(new Float32Array());
    expect(turn.heard()).toEqual([]);
  });

  it("stopped while Silero starts: released when it arrives, never closed under it", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    turn.stop();
    expect(fake.context.close).not.toHaveBeenCalled();
    await fake.ready();
    expect(fake.vad.destroy).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalled();
    fake.options().onSpeechRealStart();
    expect(turn.heard()).toEqual([]);
  });

  it("a start that fails after the turn stopped is not counted as Silero failing", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    turn.stop();
    await fake.fail();
    expect(fake.context.close).toHaveBeenCalled();
    expect(sileroReady()).toBe(true);
    expect(performance.getEntriesByName("voice.vad.fallback")).toHaveLength(0);
  });

  it("if Silero cannot start, the loudness detector keeps the turn, and later turns skip Silero", async () => {
    await preloadSilero(ok);
    const fake = fakeVad();
    const turn = watch(fake);
    await fake.fail();
    expect(loud.stop).not.toHaveBeenCalled();
    expect(fake.context.close).toHaveBeenCalled();
    loud.emit!("speech");
    expect(turn.heard()).toEqual(["speech"]);
    expect(sileroReady()).toBe(false);
    const next = fakeVad();
    watch(next);
    expect(next.create).not.toHaveBeenCalled();
  });

  it("a loudness detector that cannot start fails the turn instead of hanging", () => {
    loud.watch.mockImplementation(() => {
      throw new Error("no AudioContext");
    });
    const turn = watch(fakeVad());
    expect(turn.failure).toHaveBeenCalledOnce();
  });
});

describe("the loudness detector's echo guard", () => {
  const speak = (
    detector: InstanceType<typeof VoiceActivityDetector>,
    level: number,
    playing: boolean
  ) => {
    // Past both onsets: 120 ms for speech, 250 ms for an interruption while the agent speaks.
    detector.sample(level, 0, playing);
    return detector.sample(level, 300, playing);
  };

  it("counts ordinary speech normally, but not the agent's echo while it speaks", () => {
    const level = speechLevel * 1.5;
    expect(speak(new VoiceActivityDetector(), level, false)).toBe("speech");
    expect(speak(new VoiceActivityDetector(), level, true)).toBeNull();
    expect(speak(new VoiceActivityDetector(), speechLevel * echoGuardFactor, true)).toBe("speech");
  });
});
