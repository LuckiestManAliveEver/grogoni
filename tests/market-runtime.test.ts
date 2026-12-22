import { describe, expect, it, vi } from "vitest";

import {
  browserDictation,
  browserSpeech,
  createBrowserMarketRuntime
} from "../apps/web/src/market/market-runtime";

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  started = false;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.onend?.();
  }
}

function result(transcript: string, isFinal: boolean) {
  return { isFinal, 0: { transcript } };
}

describe("browserDictation", () => {
  it("is missing where the browser has no speech recognition", () => {
    expect(browserDictation({})).toBeNull();
  });

  it("streams guesses while speaking and phrases once settled", async () => {
    const dictation = browserDictation({ webkitSpeechRecognition: FakeRecognition }, () => "sw-KE");
    expect(dictation).not.toBeNull();
    const partial = vi.fn();
    const final = vi.fn();
    const state = vi.fn();
    dictation!.onPartial(partial);
    dictation!.onFinal(final);
    dictation!.onState(state);
    await dictation!.start();
    const recognition = FakeRecognition.last!;
    expect(recognition.lang).toBe("sw-KE");
    expect(recognition.continuous).toBe(true);
    expect(state).toHaveBeenCalledWith({ state: "listening" });

    recognition.onresult?.({ resultIndex: 0, results: [result("take me to", false)] });
    expect(partial).toHaveBeenLastCalledWith({ text: "take me to" });
    recognition.onresult?.({ resultIndex: 0, results: [result(" take me to mboga ", true)] });
    expect(final).toHaveBeenLastCalledWith({ text: "take me to mboga" });

    await dictation!.stop();
    expect(state).toHaveBeenLastCalledWith({ state: "idle", reason: "stopped" });
  });

  it("says when recognition ends by itself", async () => {
    const dictation = browserDictation({ SpeechRecognition: FakeRecognition });
    const state = vi.fn();
    dictation!.onState(state);
    await dictation!.start();
    FakeRecognition.last!.onend?.();
    expect(state).toHaveBeenLastCalledWith({ state: "idle", reason: "ended" });
  });
});

describe("browserSpeech", () => {
  it("is missing without speech synthesis", () => {
    expect(browserSpeech(undefined, undefined)).toBeNull();
  });

  it("resolves when the line has been spoken and can be cut off", async () => {
    const spoken: Array<{ text: string; lang: string; onend: (() => void) | null }> = [];
    class Utterance {
      lang = "";
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(readonly text: string) {}
    }
    const synthesis = {
      speak: (utterance: unknown) => spoken.push(utterance as (typeof spoken)[number]),
      cancel: vi.fn()
    };
    const speech = browserSpeech(
      synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "en-KE"
    );
    const done = speech!.speak("Karibu");
    expect(spoken[0]).toMatchObject({ text: "Karibu", lang: "en-KE" });
    spoken[0]!.onend?.();
    await expect(done).resolves.toBeUndefined();
    speech!.stop();
    expect(synthesis.cancel).toHaveBeenCalled();
  });
});

describe("createBrowserMarketRuntime", () => {
  it("offers speech in and out, and nothing it does not have", async () => {
    const dictation = browserDictation({ SpeechRecognition: FakeRecognition });
    const runtime = createBrowserMarketRuntime({ dictation, speech: null });
    await expect(runtime.use("dictation")).resolves.toBe(dictation);
    await expect(runtime.use("tts")).resolves.toBeNull();
    await expect(runtime.use("db")).resolves.toBeNull();
    await expect(runtime.use("sample")).resolves.toBeNull();
  });
});
