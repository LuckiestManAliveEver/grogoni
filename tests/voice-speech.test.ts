import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../apps/web/src/lib/api";
import {
  blobToBase64,
  browserSpeechEnvironment,
  createSpeechSession,
  DictationError,
  resetServerVoiceAvailability,
  serverTranscriptionAvailable,
  silentWav,
  speakableText,
  speakReply,
  speechChunkMaxCharacters,
  speechLaterChunkGrowth,
  speechLeadMaxCharacters,
  speechLeadMinCharacters,
  speechSecondChunkGrowth,
  splitForSpeech,
  transcribeRecording,
  type AudioLike,
  type SpeechEnvironment,
  type VoicePost
} from "../apps/web/src/messaging/voice-speech";

// Dictation and read-aloud through the server's speech endpoints, with browser speech as the
// fallback when the server has no speech service (services/api/src/cp2/voice/).

afterEach(() => resetServerVoiceAvailability());

const unavailable = () =>
  new ApiRequestError(503, "Voice is not available on this server.", {
    code: "voice_unavailable"
  });

describe("speakableText", () => {
  it("drops markdown, code and links so only the words are spoken", () => {
    expect(
      speakableText(
        '## Order ready\n- **2 crates** of `soda`\n> note\nSee [the invoice](https://x.test/i/1) or https://grogoni.com/o/9\n```json\n{"a":1}\n```\n| Item | Qty |'
      )
    ).toBe("Order ready 2 crates of soda note See the invoice or Item Qty");
  });

  it("keeps identifiers and in-word marks, and strips stray or unbalanced markup", () => {
    expect(speakableText("Check stock_level and reorder_point today.")).toBe(
      "Check stock_level and reorder_point today."
    );
    expect(speakableText("_stock_level and **bold** and 2*3")).toBe("stock_level and bold and 2*3");
    expect(speakableText("See [the page](http://a.test/b_(c)) now.")).toBe("See the page now.");
    expect(speakableText("Run this:\n```\nunclosed code")).toBe("Run this:");
    expect(speakableText("Salt &amp; sugar &lt;5kg&gt;")).toBe("Salt & sugar <5kg>");
    expect(speakableText("Stray ** marks ~~ and * here")).toBe("Stray marks and here");
    expect(speakableText("**bold**text and ~~old~~new")).toBe("boldtext and oldnew");
    expect(speakableText("| Item | Qty |\n| --- | :---: |\n| Soda | 2 |")).toBe("Item Qty Soda 2");
    expect(speakableText("<b>Hi</b> it&#8217;s &#x2014; ready")).toBe("Hi it’s — ready");
  });

  it("keeps ordinary punctuation, numbers and snake_case words", () => {
    expect(speakableText("Total: KES 1,250.50 for item_code A-12.")).toBe(
      "Total: KES 1,250.50 for item_code A-12."
    );
  });
});

describe("splitForSpeech", () => {
  it("returns nothing for blank text and one chunk for a short reply", () => {
    expect(splitForSpeech("   ")).toEqual([]);
    expect(splitForSpeech("Habari. Your order is ready!")).toEqual([
      "Habari. Your order is ready!"
    ]);
  });

  it("packs sentences into chunks under the limit without losing or repeating words", () => {
    const sentence = (index: number) => `Sentence number ${index} lists some stock levels.`;
    const text = Array.from({ length: 60 }, (_, index) => sentence(index)).join(" ");
    const chunks = splitForSpeech(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(speechChunkMaxCharacters);
    // Every chunk ends at a sentence boundary.
    for (const chunk of chunks) expect(chunk.endsWith(".")).toBe(true);
    expect(chunks.join(" ")).toBe(text);
  });

  it("splits a sentence longer than the limit at commas or spaces, then mid-word", () => {
    const long = Array.from({ length: 50 }, (_, index) => `item ${index}, qty ${index}`).join(" ");
    const chunks = splitForSpeech(long, 120);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(120);
    expect(chunks.join(" ").replace(/\s+/gu, " ")).toBe(long);
    // Never a punctuation-only chunk (a paid request for silence), never a split emoji.
    const commaCut = splitForSpeech(`${"a".repeat(20)}, ${"b".repeat(33)}`, 20);
    for (const chunk of commaCut) expect(chunk).toMatch(/[a-z]/u);
    expect(commaCut.join("").replace(/[ ,]/gu, "")).toBe(`${"a".repeat(20)}${"b".repeat(33)}`);
    const emoji = splitForSpeech(`${"a".repeat(19)}😀${"b".repeat(10)}`, 20);
    for (const chunk of emoji) expect(chunk).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/u);
    expect(emoji.join("")).toBe(`${"a".repeat(19)}😀${"b".repeat(10)}`);
    expect(splitForSpeech("... !!! ???")).toEqual([]);
    // Decimals, prices and domains are not sentence ends.
    expect(
      splitForSpeech(
        speakableText("Your total is KSh 1,250.50 for 2.5 kg. Visit grogoni.com today.")
      )
    ).toEqual(["Your total is KSh 1,250.50 for 2.5 kg. Visit grogoni.com today."]);
    expect(splitForSpeech("Version 3.14 is out. Next.", 20)).toEqual([
      "Version 3.14 is out.",
      "Next."
    ]);
    const word = "x".repeat(250);
    expect(splitForSpeech(word, 100)).toEqual(["x".repeat(100), "x".repeat(100), "x".repeat(50)]);
  });
});

/** Production repro (2026-12-02): this reply was one request, voice.spoken ms=7720 before any sound. */
const productionReply =
  "I have added 2 bags of sugar to your order, KES 1,250.50 in total. Delivery from grogoni.com is tomorrow at 9 am, and you can pay with cash when it arrives.";

/** Deterministic pseudo-random replies (mulberry32), so a failure always reproduces. */
function randomReplies(count: number, seed = 20261203): string[] {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const words = ["sugar", "maize", "flour", "order", "delivery", "today", "shop", "stock_level"];
  const tokens = ["KES 1,250.50", "2.5 kg", "grogoni.com", "3.14", "Ok", "Habari"];
  const ends = [".", "!", "?", "…", '."', ".)"];
  const replies: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const sentences: string[] = [];
    const sentenceCount = 1 + Math.floor(random() * 12);
    for (let sentence = 0; sentence < sentenceCount; sentence += 1) {
      const length = 1 + Math.floor(random() * (random() < 0.15 ? 60 : 18));
      const parts = Array.from({ length }, () =>
        random() < 0.2 ? pick(tokens) : `${pick(words)}${random() < 0.15 ? "," : ""}`
      );
      sentences.push(`${parts.join(" ")}${random() < 0.9 ? pick(ends) : ""}`);
    }
    replies.push(sentences.join(" "));
  }
  return replies;
}

/**
 * The pause before each part after the first under the production model (synthesis 49 ms per
 * character, speech 15 characters a second), with speakReply's schedule: parts 1 and 2 requested
 * at once, part k+2 when part k starts playing. Positive is silence the listener hears.
 */
function speechGaps(lengths: number[]): number[] {
  const synthesisMs = 49;
  const speechMs = 1000 / 15;
  const ready = lengths.map((length, index) => (index < 2 ? synthesisMs * length : 0));
  const gaps: number[] = [];
  let end = 0;
  for (let index = 0; index < lengths.length; index += 1) {
    const start = index === 0 ? ready[0]! : Math.max(end, ready[index]!);
    if (index > 0) gaps.push(ready[index]! - end);
    if (index + 2 < lengths.length) ready[index + 2] = start + synthesisMs * lengths[index + 2]!;
    end = start + speechMs * lengths[index]!;
  }
  return gaps;
}

describe("splitForSpeech with a lead (the first request of a reply)", () => {
  it("avoids a premature lead when the following indivisible word exceeds the safe growth cap", () => {
    const reply = `Your order is ready and waiting for collection. ${"x".repeat(200)}.`;
    const chunks = splitForSpeech(reply, speechChunkMaxCharacters, { lead: true });
    expect(chunks).toEqual([reply]);
    expect(speechGaps(chunks.map((chunk) => chunk.length))).toEqual([]);
  });

  it("shows the gap the round-1 split left: a lead with the whole rest after it", () => {
    // Lead 66 characters (ends at 3,234 + 4,400 ms), rest of 400 in one request (ready at
    // 19,600 ms): 12 s of silence after the lead. The grown split leaves none.
    expect(Math.round(speechGaps([66, 400])[0]!)).toBe(11_966);
    const grown = splitForSpeech(
      `${productionReply} ${"More about the stock today. ".repeat(15)}`,
      speechChunkMaxCharacters,
      { lead: true }
    );
    expect(grown.length).toBeGreaterThan(2);
    expect(Math.max(...speechGaps(grown.map((chunk) => chunk.length)))).toBeLessThanOrEqual(0);
  });

  it("makes the first sentence its own request for the production repro, one request more", () => {
    expect(productionReply).toHaveLength(156);
    // Before 2026-12-03 the whole reply was the first request.
    expect(splitForSpeech(productionReply)).toEqual([productionReply]);
    expect(splitForSpeech(productionReply, speechChunkMaxCharacters, { lead: true })).toEqual([
      "I have added 2 bags of sugar to your order, KES 1,250.50 in total.",
      "Delivery from grogoni.com is tomorrow at 9 am, and you can pay with cash when it arrives."
    ]);
  });

  it("adds no request to a reply that is one short sentence, or short sentences that fit the lead", () => {
    const lead = (text: string) => splitForSpeech(text, speechChunkMaxCharacters, { lead: true });
    expect(lead("Habari. Your order is ready!")).toEqual(["Habari. Your order is ready!"]);
    expect(lead("Your order of 2.5 kg rice is ready.")).toEqual([
      "Your order of 2.5 kg rice is ready."
    ]);
    expect(lead("   ")).toEqual([]);
    expect(lead("... !!! ???")).toEqual([]);
  });

  it("joins a very short first sentence to the next, so the lead is not over before part two arrives", () => {
    const text =
      "Sure. Done. I have added 2.5 kg of rice to your basket. It comes to KES 1,250.50 with delivery to your shop tomorrow morning.";
    const [first, ...rest] = splitForSpeech(text, speechChunkMaxCharacters, { lead: true });
    expect(first).toBe("Sure. Done. I have added 2.5 kg of rice to your basket.");
    expect(first!.length).toBeGreaterThanOrEqual(speechLeadMinCharacters);
    expect(rest).toEqual(["It comes to KES 1,250.50 with delivery to your shop tomorrow morning."]);
  });

  it("cuts a long first sentence at a comma, or a space away from any number, within the cap", () => {
    const commas =
      "Your order has 4 items, sugar and flour and maize and cooking oil from the Kisumu depot, and the driver will call when he is close to the shop with everything you asked for. Thanks.";
    const [lead, ...rest] = splitForSpeech(commas, speechChunkMaxCharacters, { lead: true });
    expect(lead).toBe(
      "Your order has 4 items, sugar and flour and maize and cooking oil from the Kisumu depot,"
    );
    expect([lead, ...rest].join(" ")).toBe(commas);

    // No comma in reach: the last space in reach that has no digit on either side.
    const amounts =
      "The total for the rice and the beans and the flour that you asked about this morning is KES 1,250.50 for 2.5 kg of each one of them delivered.";
    const chunks = splitForSpeech(amounts, speechChunkMaxCharacters, { lead: true });
    expect(chunks[0]!.length).toBeLessThanOrEqual(speechLeadMaxCharacters);
    expect(chunks.join(" ")).toBe(amounts);
    expect(chunks.some((chunk) => chunk.includes("KES 1,250.50 for 2.5 kg"))).toBe(true);

    // One long run with nowhere to cut: no lead rather than a cut inside it.
    const run = `${"x".repeat(300)}. Next sentence here.`;
    expect(splitForSpeech(run, speechChunkMaxCharacters, { lead: true })).toEqual([run]);
  });

  it("does not cut before an amount that starts just past the lead's reach", () => {
    // The space at the cap is followed by a digit outside the 121-character window: before
    // round 2 that digit was not seen and "KES" was cut from "1,250.50".
    // 116 characters, no digits and no comma: "KES" then sits at 117-119 and the space at 120.
    const prefix =
      "the order for the shop is ready and the driver will bring it over to you this afternoon with all the bags you wanted";
    const text = `${prefix} KES 1,250.50 is the total for today and nothing else is owed.`;
    expect(prefix).toHaveLength(119 - 3);
    expect(text[120]).toBe(" ");
    expect(text[121]).toBe("1");
    const chunks = splitForSpeech(text, speechChunkMaxCharacters, { lead: true });
    expect(chunks.join(" ")).toBe(text);
    expect(chunks.some((chunk) => chunk.includes("KES 1,250.50"))).toBe(true);
  });

  it("gives a lone short first sentence the start of the next one, so the lead is not over at once", () => {
    const tail =
      "Your order of maize flour and sugar is packed at the depot and the driver is on his way to the shop with all of it right now, so please be there to receive it.";
    const chunks = splitForSpeech(`Sure. ${tail}`, speechChunkMaxCharacters, { lead: true });
    expect(chunks[0]!.startsWith("Sure. Your order")).toBe(true);
    expect(chunks[0]!.length).toBeGreaterThanOrEqual(speechLeadMinCharacters);
    expect(chunks[0]!.length).toBeLessThanOrEqual(speechLeadMaxCharacters);
    expect(chunks.join(" ")).toBe(`Sure. ${tail}`);
  });

  it("never drops, repeats or reorders words, keeps amounts whole, and grows each request from the one before", () => {
    const replies = randomReplies(2000);
    const extras: number[] = [];
    const shortExtras: number[] = [];
    for (const reply of replies) {
      const clean = reply.replace(/\s+/gu, " ").trim();
      const packed = splitForSpeech(reply);
      const led = splitForSpeech(reply, speechChunkMaxCharacters, { lead: true });
      expect(led.join(" ")).toBe(packed.join(" "));
      expect(led.join(" ")).toBe(clean);
      for (const chunk of led) expect(chunk.length).toBeLessThanOrEqual(speechChunkMaxCharacters);
      if (led.length > packed.length) {
        expect(led[0]!.length).toBeLessThanOrEqual(speechLeadMaxCharacters);
        // Each request at most 2.3x the lead, then 1.9x the one before (timing model below).
        for (let index = 1; index < led.length; index += 1) {
          const growth = index === 1 ? speechSecondChunkGrowth : speechLaterChunkGrowth;
          expect(led[index]!.length).toBeLessThanOrEqual(
            Math.floor(led[index - 1]!.length * growth)
          );
        }
        // A reply up to 3.3 times its lead costs exactly one request more.
        if (clean.length <= led[0]!.length * (1 + speechSecondChunkGrowth))
          expect(led).toHaveLength(packed.length + 1);
      }
      extras.push(led.length - packed.length);
      if (clean.length <= 200) shortExtras.push(led.length - packed.length);
      // An amount or domain is never split between two requests.
      const seams = led.slice(1).map((_, index) => `${led[index]} | ${led[index + 1]}`);
      for (const seam of seams)
        expect(seam).not.toMatch(/KES \| 1,250\.50|KES 1,250\.50 \| |2\.5 \| kg|grogoni \| \.com/u);
    }
    // The cost of growing, stated in docs/integrations/voice.md from these numbers: a reply up to
    // 200 characters (a typical spoken answer) almost always costs at most one request more;
    // longer ones cost more, never over 5 in this corpus (replies up to 2,064 characters).
    expect(Math.max(...extras)).toBeLessThanOrEqual(5);
    expect(shortExtras.filter((extra) => extra <= 1).length).toBeGreaterThan(
      shortExtras.length * 0.9
    );
  });

  it("never leaves the listener waiting between parts under the production timing model", () => {
    // 49 ms of synthesis per character (7,720 ms for 156), 15 characters a second of speech.
    for (const reply of [...randomReplies(2000, 7), productionReply, `Sure. ${"x ".repeat(450)}`]) {
      const chunks = splitForSpeech(reply, speechChunkMaxCharacters, { lead: true });
      const gaps = speechGaps(chunks.map((chunk) => chunk.length));
      expect(Math.max(0, ...gaps)).toBe(0);
    }
  });
});

describe("transcribeRecording", () => {
  const recording = new Blob([new Uint8Array([1, 2, 3, 250])], { type: "audio/webm" });

  it("posts base64 audio and its type, and returns the trimmed transcript", async () => {
    const post = vi.fn(async () => ({ text: "  sold three loaves  " })) as unknown as VoicePost;
    await expect(transcribeRecording(post, recording, { language: "sw" })).resolves.toBe(
      "sold three loaves"
    );
    expect(post).toHaveBeenCalledWith(
      "/v1/voice/transcribe",
      { audioBase64: await blobToBase64(recording), contentType: "audio/webm", language: "sw" },
      { timeoutMs: 45_000 }
    );
    expect(await blobToBase64(recording)).toBe(Buffer.from([1, 2, 3, 250]).toString("base64"));
  });

  it("does not call the server offline", async () => {
    const post = vi.fn() as unknown as VoicePost;
    await expect(transcribeRecording(post, recording, { online: false })).rejects.toMatchObject({
      reason: "offline"
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("remembers voice_unavailable so the next tap uses browser recognition", async () => {
    const post = vi.fn(async () => {
      throw unavailable();
    }) as unknown as VoicePost;
    expect(serverTranscriptionAvailable()).toBe(true);
    await expect(transcribeRecording(post, recording)).rejects.toMatchObject({
      reason: "unavailable"
    });
    expect(serverTranscriptionAvailable()).toBe(false);
  });

  it.each([
    [
      new ApiRequestError(400, "Recordings over 2 minutes cannot be transcribed.", {
        code: "voice_audio_too_long"
      }),
      "too_long"
    ],
    [new ApiRequestError(502, "Voice could not…", { code: "voice_provider_failed" }), "failed"],
    [new TypeError("network"), "failed"]
  ])("maps %s to %s and keeps server voice on", async (error, reason) => {
    const post = vi.fn(async () => {
      throw error;
    }) as unknown as VoicePost;
    const caught = await transcribeRecording(post, recording).catch((value: unknown) => value);
    expect(caught).toBeInstanceOf(DictationError);
    expect((caught as DictationError).reason).toBe(reason);
    expect(serverTranscriptionAvailable()).toBe(true);
  });

  it("reports silence as empty", async () => {
    const post = vi.fn(async () => ({ text: "  " })) as unknown as VoicePost;
    await expect(transcribeRecording(post, recording)).rejects.toMatchObject({ reason: "empty" });
  });

  it.each([
    [
      new TypeError("Failed to fetch"),
      "Could not connect to transcribe your speech. Check your connection and try again."
    ],
    [
      new Error("request timed out"),
      "Transcription timed out. Check your connection and try again."
    ],
    [
      new Error("sensitive provider detail"),
      "Your recording could not be turned into text. Please try again."
    ]
  ])("gives a safe and useful message for transcription failures", async (failure, message) => {
    const post = vi.fn(async () => {
      throw failure;
    }) as unknown as VoicePost;
    await expect(transcribeRecording(post, recording)).rejects.toMatchObject({
      reason: "failed",
      message
    });
  });
});

/** A fake browser: audio plays when the test calls end(); every step is recorded. */
function fakeEnvironment(
  options: {
    post?: VoicePost;
    synthesis?: boolean;
    refuseAfterUnlock?: boolean;
    synthesisFails?: boolean;
    synthesisSilent?: boolean;
  } = {}
) {
  const events: string[] = [];
  const players: (AudioLike & { end: () => void })[] = [];
  let urlCount = 0;
  const environment: SpeechEnvironment = {
    post:
      options.post ??
      (vi.fn(async (_path: string, body: Record<string, unknown>) => {
        events.push(`fetch:${String(body.text).slice(0, 12)}`);
        return {
          audioBase64: Buffer.from("ID3audio").toString("base64"),
          contentType: "audio/mpeg"
        };
      }) as unknown as VoicePost),
    createAudio: () => {
      let plays = 0;
      const player = {
        src: "",
        onended: null as (() => void) | null,
        onerror: null as (() => void) | null,
        play: async () => {
          plays += 1;
          events.push(`play:${player.src}`);
          if (options.refuseAfterUnlock && plays > 1) throw new Error("NotAllowedError");
        },
        pause: () => events.push("pause"),
        end: () => player.onended?.()
      };
      players.push(player);
      return player;
    },
    createObjectUrl: () => `blob:${++urlCount}`,
    revokeObjectUrl: (url) => events.push(`revoke:${url}`),
    synthesis: options.synthesis
      ? {
          speak: (text, onEnd) => {
            events.push(`say:${text.slice(0, 12)}`);
            if (options.synthesisSilent) return;
            queueMicrotask(() => onEnd(!options.synthesisFails));
          },
          cancel: () => events.push("cancel"),
          prime: () => events.push("prime")
        }
      : null
  };
  return { environment, events, players };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const twoChunks = `${"First part of the reply. ".repeat(30)}${"Second part here. ".repeat(10)}`;
const revoked = (events: string[]) => events.filter((event) => event.startsWith("revoke:")).sort();

describe("browserSpeechEnvironment", () => {
  it("reports every synthesis error as a failure, and primes with an empty utterance", () => {
    const spoken: { text: string; onerror?: () => void; onend?: () => void }[] = [];
    class FakeUtterance {
      lang = "";
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(readonly text: string) {}
    }
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("speechSynthesis", {
      speak: (utterance: FakeUtterance) =>
        spoken.push(utterance as unknown as (typeof spoken)[number]),
      cancel: () => {},
      getVoices: () => []
    });
    try {
      const synthesis = browserSpeechEnvironment(vi.fn() as unknown as VoicePost).synthesis!;
      // No voices listed yet (Chrome before voiceschanged) still counts as available.
      expect(synthesis).not.toBeNull();
      synthesis.prime();
      expect(spoken[0]!.text).toBe("");
      const outcomes: boolean[] = [];
      synthesis.speak("Hello.", (ok) => outcomes.push(ok));
      spoken[1]!.onerror!();
      synthesis.speak("Again.", (ok) => outcomes.push(ok));
      spoken[2]!.onend!();
      expect(outcomes).toEqual([false, true]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("speakReply", () => {
  it("unlocks one audio element inside the tap, before any network call", () => {
    const { environment, events, players } = fakeEnvironment();
    speakReply(environment, "Hello there.");
    // Synchronous: still inside the click handler that called speakReply.
    expect(players).toHaveLength(1);
    expect(events[0]).toBe("play:blob:1");
    expect(silentWav().type).toBe("audio/wav");
    expect(silentWav().size).toBe(444);
  });

  it("prefetches the next chunk while the current one plays, on the same element, then frees every URL", async () => {
    const { environment, events, players } = fakeEnvironment();
    const text = `Habari, here is your order summary. ${"Second part here. ".repeat(5)}`;
    expect(splitForSpeech(text)).toHaveLength(1);
    expect(splitForSpeech(text, speechChunkMaxCharacters, { lead: true })).toHaveLength(2);
    const playback = speakReply(environment, text);
    await flush();
    expect(events).toEqual([
      "play:blob:1",
      "fetch:Habari, here",
      "fetch:Second part ",
      "play:blob:2"
    ]);
    players[0]!.end();
    await flush();
    expect(events.at(-1)).toBe("play:blob:3");
    // Each part is let go as soon as it has played, not at the end of the reply.
    expect(events.indexOf("revoke:blob:2")).toBeLessThan(events.indexOf("play:blob:3"));
    players[0]!.end();
    await expect(playback.done).resolves.toBe("finished");
    expect(players).toHaveLength(1);
    expect(revoked(events)).toEqual(["revoke:blob:1", "revoke:blob:2", "revoke:blob:3"]);
  });

  it("unlocks one player in the gesture and reuses it for streamed sentences", async () => {
    const { environment, events, players } = fakeEnvironment();
    const session = createSpeechSession(environment);
    expect(events).toEqual(["play:blob:1"]);
    const first = session.speak("First sentence.");
    await flush();
    players[0]!.end();
    await first.done;
    const second = session.speak("Second sentence.");
    await flush();
    players[0]!.end();
    await second.done;
    session.close();
    expect(players).toHaveLength(1);
    expect(revoked(events)).toEqual(["revoke:blob:1", "revoke:blob:2", "revoke:blob:3"]);
  });

  it("stops mid-reply: pauses audio, plays nothing more, aborts the prefetch", async () => {
    let signal: AbortSignal | undefined;
    const { environment, events } = fakeEnvironment();
    const post = environment.post;
    environment.post = ((
      path: string,
      body: Record<string, unknown>,
      options: { signal?: AbortSignal }
    ) => {
      signal = options.signal;
      return post(path, body, options as never);
    }) as VoicePost;
    const playback = speakReply(environment, twoChunks);
    await flush();
    playback.stop();
    await expect(playback.done).resolves.toBe("stopped");
    expect(events).toContain("pause");
    expect(events.filter((event) => event.startsWith("play:"))).toEqual([
      "play:blob:1",
      "play:blob:2"
    ]);
    expect(signal?.aborted).toBe(true);
  });

  it("aborts the prefetch and revokes a late URL when playback fails", async () => {
    let resolveSecond: ((value: unknown) => void) | undefined;
    let secondSignal: AbortSignal | undefined;
    let call = 0;
    const post = vi.fn(async (_path: string, _body: unknown, options: { signal?: AbortSignal }) => {
      call += 1;
      if (call === 1) return { audioBase64: Buffer.from("a").toString("base64") };
      secondSignal = options.signal;
      return new Promise((resolve) => (resolveSecond = resolve));
    }) as unknown as VoicePost;
    const { environment, events, players } = fakeEnvironment({ post });
    const playback = speakReply(environment, twoChunks);
    await flush();
    players[0]!.onerror?.();
    await expect(playback.done).resolves.toBe("failed");
    expect(secondSignal?.aborted).toBe(true);
    // The prefetch answers after the end anyway: no URL is created for it, none leaks.
    resolveSecond!({ audioBase64: Buffer.from("b").toString("base64") });
    await flush();
    expect(revoked(events)).toEqual(["revoke:blob:1", "revoke:blob:2"]);
    expect(events.filter((event) => event.startsWith("play:"))).toHaveLength(2);
  });

  it("speaks the rest with browser speech when the browser refuses to play", async () => {
    const { environment, events } = fakeEnvironment({ refuseAfterUnlock: true, synthesis: true });
    await expect(speakReply(environment, twoChunks).done).resolves.toBe("finished");
    const said = events.filter((event) => event.startsWith("say:"));
    // In short parts (Chrome drops onend on long utterances), from the very first chunk.
    expect(said.length).toBe(splitForSpeech(twoChunks.trim(), 200).length);
    expect(said[0]).toBe("say:First part o");
  });

  it("falls back to browser speech from the failed chunk when the server has no voice", async () => {
    const post = vi.fn(async () => {
      throw unavailable();
    }) as unknown as VoicePost;
    const { environment, events } = fakeEnvironment({ post, synthesis: true });
    await expect(speakReply(environment, twoChunks).done).resolves.toBe("finished");
    expect(events.filter((event) => event.startsWith("say:"))).toHaveLength(
      splitForSpeech(twoChunks.trim(), 200).length
    );
    // The next reply goes straight to browser speech: no server call, no audio element.
    // The lead and the part after it were asked for together; both answered 503 at no cost.
    expect(post).toHaveBeenCalledTimes(2);
    const again = fakeEnvironment({ post, synthesis: true });
    await expect(speakReply(again.environment, "Short reply.").done).resolves.toBe("finished");
    expect(post).toHaveBeenCalledTimes(2);
    expect(again.players).toHaveLength(0);
  });

  it("falls back to browser speech on a provider error, and fails only with no voice at all", async () => {
    // 2026-12-01: a provider error (not voice_unavailable) used to end playback silently.
    const down = fakeEnvironment({
      post: vi.fn(async () => {
        throw new ApiRequestError(502, "x", { code: "voice_provider_failed" });
      }) as unknown as VoicePost,
      synthesis: true
    });
    await expect(speakReply(down.environment, "Hello.").done).resolves.toBe("finished");
    expect(down.events).toContain("say:Hello.");

    const downNoSynthesis = fakeEnvironment({
      post: vi.fn(async () => {
        throw new ApiRequestError(502, "x", { code: "voice_provider_failed" });
      }) as unknown as VoicePost
    });
    await expect(speakReply(downNoSynthesis.environment, "Hello.").done).resolves.toBe("failed");

    const refused = fakeEnvironment({ refuseAfterUnlock: true });
    await expect(speakReply(refused.environment, "Hello.").done).resolves.toBe("failed");

    resetServerVoiceAvailability();
    const none = fakeEnvironment({
      post: vi.fn(async () => {
        throw unavailable();
      }) as unknown as VoicePost
    });
    await expect(speakReply(none.environment, "Hello.").done).resolves.toBe("failed");
  });

  it("primes browser speech inside the tap, before anything is awaited", () => {
    const { environment, events } = fakeEnvironment({ synthesis: true });
    speakReply(environment, "Hello there.");
    expect(events.slice(0, 2)).toEqual(["prime", "play:blob:1"]);
  });

  it("reports a browser speech error as failed, not finished", async () => {
    const post = vi.fn(async () => {
      throw unavailable();
    }) as unknown as VoicePost;
    const { environment, events } = fakeEnvironment({
      post,
      synthesis: true,
      synthesisFails: true
    });
    await expect(speakReply(environment, twoChunks).done).resolves.toBe("failed");
    expect(events.filter((event) => event.startsWith("say:"))).toHaveLength(1);
    expect(events).toContain("cancel");
  });

  it("settles through the watchdog when browser speech never reports back", async () => {
    vi.useFakeTimers();
    try {
      const post = vi.fn(async () => {
        throw unavailable();
      }) as unknown as VoicePost;
      const { environment } = fakeEnvironment({ post, synthesis: true, synthesisSilent: true });
      const playback = speakReply(environment, "Short reply.");
      let outcome: string | undefined;
      void playback.done.then((value) => (outcome = value));
      await vi.advanceTimersByTimeAsync(7_999);
      expect(outcome).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("finishes at once for a reply with nothing speakable", async () => {
    const { environment, events } = fakeEnvironment();
    await expect(speakReply(environment, "```\ncode only\n```").done).resolves.toBe("finished");
    expect(events).toEqual([]);
  });
});

/** A speech endpoint whose answers the test releases one by one, recording every request. */
function heldPost() {
  const requests: { text: string; answer: () => Promise<void> }[] = [];
  const post = vi.fn(
    (_path: string, body: Record<string, unknown>, options: { signal?: AbortSignal }) =>
      new Promise((resolve, reject) => {
        // Like the real client: an aborted request rejects.
        options.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        requests.push({
          text: String(body.text),
          answer: async () => {
            resolve({ audioBase64: Buffer.from("ID3").toString("base64") });
            await flush();
          }
        });
      })
  ) as unknown as VoicePost;
  return { post, requests };
}

describe("speakReply: time to the first spoken word", () => {
  const longTail = (label: string) =>
    Array.from({ length: 40 }, (_, index) => `${label} sentence ${index} about stock.`).join(" ");

  it("asks for the lead and the next part together, then each part when the one two before it plays", async () => {
    const { post, requests } = heldPost();
    const { environment, events, players } = fakeEnvironment({ post });
    const text = `${productionReply} ${longTail("More")}`;
    const chunks = splitForSpeech(speakableText(text), speechChunkMaxCharacters, { lead: true });
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    const playback = speakReply(environment, text);
    let heard = false;
    void playback.started!.then(() => (heard = true));
    await flush();
    // Two requests in flight: the short lead and the part after it.
    expect(requests.map((request) => request.text)).toEqual([chunks[0], chunks[1]]);
    expect(requests[0]!.text).toBe(
      "I have added 2 bags of sugar to your order, KES 1,250.50 in total."
    );
    // The tap's 50 ms of silence is not the reply being heard.
    expect(heard).toBe(false);
    await requests[0]!.answer();
    expect(events.at(-1)).toBe("play:blob:2");
    expect(heard).toBe(true);
    // The lead plays: part three is asked for, so two parts are being synthesized.
    expect(requests.map((request) => request.text)).toEqual(chunks.slice(0, 3));
    for (let index = 1; index < chunks.length; index += 1) {
      await requests[index]!.answer();
      // Arrived early, it waits for the part before it: nothing more is asked for meanwhile.
      expect(requests).toHaveLength(Math.min(chunks.length, index + 2));
      players[0]!.end();
      await flush();
      // Part index starts playing: part index+2 is asked for.
      expect(requests).toHaveLength(Math.min(chunks.length, index + 3));
    }
    expect(requests.map((request) => request.text)).toEqual(chunks);
    players[0]!.end();
    await expect(playback.done).resolves.toBe("finished");
    expect(post).toHaveBeenCalledTimes(chunks.length);
  });

  it("plays every part without a pause when synthesis takes 49 ms a character (fake clock)", async () => {
    vi.useFakeTimers();
    try {
      const replies = [
        productionReply,
        `${productionReply} ${longTail("More")}`,
        `Sure. ${longTail("Then")}`,
        ...randomReplies(40, 99)
      ];
      for (const reply of replies) {
        const starts: { at: number; size: number }[] = [];
        const ends: number[] = [];
        const post = vi.fn(
          (_path: string, body: Record<string, unknown>, options: { signal?: AbortSignal }) =>
            new Promise((resolve, reject) => {
              const text = String(body.text);
              const timer = setTimeout(
                // The audio's byte size stands for its text length, to time its playback.
                () =>
                  resolve({ audioBase64: Buffer.from("a".repeat(text.length)).toString("base64") }),
                49 * text.length
              );
              options.signal?.addEventListener("abort", () => {
                clearTimeout(timer);
                reject(new Error("aborted"));
              });
            })
        ) as unknown as VoicePost;
        const sizes = new Map<string, number>();
        let urls = 0;
        const environment: SpeechEnvironment = {
          post,
          createAudio: () => {
            const player: AudioLike = {
              src: "",
              onended: null,
              onerror: null,
              play: async () => {
                const size = sizes.get(player.src) ?? 0;
                if (size === 0) return; // the tap's moment of silence
                starts.push({ at: Date.now(), size });
                setTimeout(
                  () => {
                    ends.push(Date.now());
                    player.onended?.();
                  },
                  (size * 1000) / 15
                );
              },
              pause: () => {}
            };
            return player;
          },
          createObjectUrl: (blob) => {
            const url = `blob:${++urls}`;
            sizes.set(url, blob.type === "audio/wav" ? 0 : blob.size);
            return url;
          },
          revokeObjectUrl: () => {},
          synthesis: null
        };
        const playback = speakReply(environment, reply);
        await vi.runAllTimersAsync();
        await expect(playback.done).resolves.toBe("finished");
        const chunks = splitForSpeech(speakableText(reply), speechChunkMaxCharacters, {
          lead: true
        });
        expect(starts.map((start) => start.size)).toEqual(chunks.map((chunk) => chunk.length));
        // Each part starts the moment the one before it ends: it was ready in time.
        for (let index = 1; index < starts.length; index += 1)
          expect(starts[index]!.at).toBe(ends[index - 1]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts the part already requested when the lead fails and the device's voice takes over", async () => {
    const signals: AbortSignal[] = [];
    let calls = 0;
    const post = vi.fn(
      (_path: string, _body: Record<string, unknown>, options: { signal?: AbortSignal }) => {
        signals.push(options.signal!);
        calls += 1;
        // The lead fails (provider error); part two is still being synthesized.
        if (calls === 1) return Promise.reject(new ApiRequestError(502, "Speech failed."));
        return new Promise((_resolve, reject) =>
          options.signal!.addEventListener("abort", () => reject(new Error("aborted")))
        );
      }
    ) as unknown as VoicePost;
    const { environment, events } = fakeEnvironment({ post, synthesis: true });
    // The device's voice is still speaking when the test looks: its parts end when released.
    const ends: ((ok: boolean) => void)[] = [];
    environment.synthesis!.speak = (text, onEnd) => {
      events.push(`say:${text.slice(0, 12)}`);
      ends.push(onEnd);
    };
    const playback = speakReply(environment, productionReply);
    await flush();
    expect(post).toHaveBeenCalledTimes(2);
    // The device's voice is speaking from the lead, and part two's paid request is cancelled.
    expect(events.some((event) => event.startsWith("say:I have added"))).toBe(true);
    expect(signals[1]!.aborted).toBe(true);
    while (ends.length > 0) {
      ends.shift()!(true);
      await flush();
    }
    await expect(playback.done).resolves.toBe("finished");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("plays the parts in order when the second answers before the lead", async () => {
    const { post, requests } = heldPost();
    const { environment, events, players } = fakeEnvironment({ post });
    const playback = speakReply(environment, productionReply);
    await flush();
    await requests[1]!.answer();
    expect(events.filter((event) => event.startsWith("play:"))).toEqual(["play:blob:1"]);
    await requests[0]!.answer();
    // blob:2 is part two's audio (created first), blob:3 the lead's: the lead plays first.
    expect(events.at(-1)).toBe("play:blob:3");
    players[0]!.end();
    await flush();
    expect(events.at(-1)).toBe("play:blob:2");
    players[0]!.end();
    await expect(playback.done).resolves.toBe("finished");
  });

  it("packs instead with lead: false (a streamed reply's later text)", async () => {
    const { post, requests } = heldPost();
    const { environment } = fakeEnvironment({ post });
    const session = createSpeechSession(environment);
    const playback = session.speak(productionReply, { lead: false });
    await flush();
    expect(requests.map((request) => request.text)).toEqual([productionReply]);
    playback.stop();
    await expect(playback.done).resolves.toBe("stopped");
    session.close();
  });

  it("speaks the same words with the device's voice whether or not there was a lead", async () => {
    const said = async (lead: boolean) => {
      resetServerVoiceAvailability();
      const spoken: string[] = [];
      const { environment } = fakeEnvironment({ refuseAfterUnlock: true, synthesis: true });
      const speak = environment.synthesis!.speak;
      environment.synthesis!.speak = (text, onEnd) => {
        spoken.push(text);
        speak(text, onEnd);
      };
      const session = createSpeechSession(environment);
      await expect(session.speak(productionReply, { lead }).done).resolves.toBe("finished");
      session.close();
      return spoken;
    };
    const withLead = await said(true);
    expect(withLead).toEqual(await said(false));
    expect(withLead.join(" ")).toBe(productionReply);
  });

  it("is heard when the device's voice starts, on the browser speech path", async () => {
    const post = vi.fn(async () => {
      throw unavailable();
    }) as unknown as VoicePost;
    const { environment } = fakeEnvironment({ post, synthesis: true });
    const playback = speakReply(environment, productionReply);
    await expect(playback.started).resolves.toBeUndefined();
    await expect(playback.done).resolves.toBe("finished");
  });
});
