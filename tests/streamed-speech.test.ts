import { describe, expect, it, vi } from "vitest";
import { StreamedSpeech } from "../apps/web/src/messaging/streamed-speech";
import type { SpeakOptions, SpeechPlayback } from "../apps/web/src/messaging/voice-speech";

describe("streamed speech", () => {
  it("plays complete sentences while streaming and never repeats them on the final reply", async () => {
    const pending: Array<(outcome: "finished") => void> = [];
    const speak = vi.fn<(text: string) => SpeechPlayback>(() => ({
      done: new Promise((resolve) => pending.push(resolve)),
      stop: vi.fn()
    }));
    const stream = new StreamedSpeech(speak);
    stream.preview("The price is 2.5 kg. Next");
    expect(speak.mock.calls.map(([text]) => text)).toEqual(["The price is 2.5 kg."]);
    stream.preview("The price is 2.5 kg. Next item is ready. Still");
    stream.final("The price is 2.5 kg. Next item is ready. Still available.");
    pending.shift()!("finished");
    await Promise.resolve();
    pending.shift()!("finished");
    await Promise.resolve();
    expect(speak.mock.calls.map(([text]) => text)).toEqual([
      "The price is 2.5 kg.",
      "Next item is ready.",
      "Still available."
    ]);
  });

  it("does not speak a replacement final reply over a divergent preview and stops on demand", () => {
    const stop = vi.fn();
    const speak = vi.fn((): SpeechPlayback => ({ done: new Promise(() => {}), stop }));
    const stream = new StreamedSpeech(speak);
    stream.preview("Original sentence. More");
    stream.final("Different final reply.");
    stream.stop();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledOnce();
  });

  it("does not stop a matching final reply just because its trailing space disappeared", async () => {
    let finish!: (outcome: "finished") => void;
    const stop = vi.fn();
    const done = vi.fn();
    const stream = new StreamedSpeech(
      () => ({ done: new Promise((resolve) => (finish = resolve)), stop }),
      done
    );
    stream.preview("Ready. ");
    stream.final("Ready.");
    expect(stop).not.toHaveBeenCalled();
    finish("finished");
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });

  it("clears the playback state when a sentence fails", async () => {
    const done = vi.fn();
    const stream = new StreamedSpeech(
      () => ({ done: Promise.resolve("failed"), stop: vi.fn() }),
      done
    );
    stream.preview("First. Next");
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });

  it("leads only the reply's first text; later sentences and messages are packed", async () => {
    const pending: Array<(outcome: "finished") => void> = [];
    const speak = vi.fn<(text: string, options?: SpeakOptions) => SpeechPlayback>(() => ({
      done: new Promise((resolve) => pending.push(resolve)),
      stop: vi.fn()
    }));
    const stream = new StreamedSpeech(speak);
    stream.final("First sentence of a reply nobody previewed. Second sentence.");
    stream.more("A card's text.");
    pending.shift()!("finished");
    await Promise.resolve();
    // speakReply's default (a short lead) for the first text; { lead: false } after it, so a
    // reply costs at most one speech request more than packing alone.
    expect(speak.mock.calls).toEqual([
      ["First sentence of a reply nobody previewed. Second sentence."],
      ["A card's text.", { lead: false }]
    ]);
  });
});
