import { describe, expect, it, vi } from "vitest";

import {
  createGrogoniMarketRuntime,
  marketPurpose,
  marketSample
} from "../apps/web/src/market/grogoni-market";
import { createBrowserMarketRuntime } from "../apps/web/src/market/market-runtime";
import { grogoniSpeech, serverDictation } from "../apps/web/src/market/market-voice";
import { ApiRequestError } from "../apps/web/src/lib/api";
import type { SpeechEnvironment } from "../apps/web/src/messaging/voice-speech";

describe("the market model through Grogoni", () => {
  it("sends each of the engine's jobs with its own purpose", async () => {
    expect(marketPurpose("You are the world model of a small East African 3D marketplace")).toBe(
      "world"
    );
    expect(marketPurpose("You are the shop designer of a 3D virtual marketplace")).toBe("shop");
    expect(marketPurpose("You are the host of a small Kenyan open-air market")).toBe("host");
    expect(marketPurpose("You are Mama Njeri, the keeper of Mboga")).toBe("host");

    const post = vi.fn(async () => ({ json: { name: "Tea hills" } }));
    const sample = marketSample(post as never);
    await expect(sample.json("You are the world model of it")).resolves.toEqual({
      name: "Tea hills"
    });
    expect(post).toHaveBeenCalledWith("/v1/market/generate", {
      purpose: "world",
      prompt: "You are the world model of it"
    });
    await expect(sample.limits()).resolves.toEqual({ images: false, webSearch: false });
  });

  it("reads a signed-out refusal as not granted, so the engine keeps to its rules", async () => {
    const signedOut = marketSample((async () => {
      throw new ApiRequestError(401, "Authentication is required.", { code: "auth_required" });
    }) as never);
    await expect(signedOut.json("x")).rejects.toMatchObject({ code: "not_granted" });
    const limited = marketSample((async () => {
      throw new ApiRequestError(429, "busy", { code: "market_generation_limited" });
    }) as never);
    await expect(limited.json("x")).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("asks a real shop's own agent through one storefront session per shop", async () => {
    const post = vi.fn(async (path: string) =>
      path.endsWith("/sessions")
        ? { capabilityToken: "token-1" }
        : { agentReply: { author: "agent", body: "Fresh this morning." } }
    );
    const runtime = createGrogoniMarketRuntime({
      base: createBrowserMarketRuntime({ dictation: null, speech: null }),
      shops: [],
      me: null,
      askDetails: async () => null,
      sell: () => undefined,
      post: post as never,
      visitorId: () => "visitor-1",
      sample: marketSample(post as never)
    });
    await expect(runtime.askShop("agent-1", "Are they fresh?")).resolves.toBe(
      "Fresh this morning."
    );
    await runtime.askShop("agent-1", "And the price?");
    expect(post.mock.calls.filter(([path]) => String(path).endsWith("/sessions"))).toHaveLength(1);
    expect(post).toHaveBeenCalledWith("/public/storefronts/agent-1/messages", {
      capabilityToken: "token-1",
      body: "Are they fresh?",
      attachmentNames: []
    });
    await expect(runtime.use("sample")).resolves.not.toBeNull();
  });
});

describe("the market's voice through Grogoni", () => {
  it("speaks through Grogoni's speech player and stops it on demand", async () => {
    let ended!: (ok: boolean) => void;
    const environment: SpeechEnvironment = {
      post: (async () => {
        throw new Error("no server voice");
      }) as never,
      createAudio: () => ({
        src: "",
        onended: null,
        onerror: null,
        play: () => Promise.reject(new Error("no audio")),
        pause: () => undefined
      }),
      createObjectUrl: () => "blob:x",
      revokeObjectUrl: () => undefined,
      synthesis: {
        speak: (_text, onEnd) => {
          ended = onEnd;
        },
        cancel: () => ended?.(false),
        prime: () => undefined
      }
    };
    const speech = grogoniSpeech(environment);
    const spoken = speech.speak("Karibu sokoni");
    expect(speech.speaking()).toBe(true);
    speech.stop();
    await spoken;
    expect(speech.speaking()).toBe(false);
  });

  it("without live recognition, records a phrase up to the pause and has it transcribed", async () => {
    const recorders: Array<{ stop: () => void; data: Blob }> = [];
    let activity!: (kind: "speech" | "silence" | "noise") => void;
    const track = { stop: vi.fn() };
    const post = vi.fn(async () => ({ text: "take me to mboga" }));
    const dictation = serverDictation({
      environment: {
        getUserMedia: async () => ({ getTracks: () => [track] }) as unknown as MediaStream,
        createRecorder: () => {
          const recorder = {
            state: "inactive",
            mimeType: "audio/webm",
            ondataavailable: null as ((event: { data: Blob }) => void) | null,
            onstop: null as (() => void) | null,
            onerror: null,
            start() {
              recorder.state = "recording";
            },
            stop() {
              recorder.state = "inactive";
              recorder.ondataavailable?.({ data: new Blob(["x".repeat(800)]) });
              recorder.onstop?.();
            }
          };
          recorders.push({ stop: () => recorder.stop(), data: new Blob() });
          return recorder;
        },
        isTypeSupported: (type) => type.startsWith("audio/webm"),
        now: () => new Date()
      },
      post: post as never,
      watch: (_stream, onActivity) => {
        activity = (kind) => onActivity(kind);
        return () => undefined;
      }
    });
    expect(dictation).not.toBeNull();
    const finals: string[] = [];
    const states: string[] = [];
    dictation!.onFinal(({ text }) => finals.push(text));
    dictation!.onState(({ state, reason }) => states.push(`${state}${reason ? `:${reason}` : ""}`));
    await dictation!.start();
    expect(states).toEqual(["listening"]);

    activity("speech");
    activity("noise");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(post).not.toHaveBeenCalled();

    activity("speech");
    activity("silence");
    await vi.waitFor(() => expect(finals).toEqual(["take me to mboga"]));
    expect(post).toHaveBeenCalledWith(
      "/v1/voice/transcribe",
      expect.objectContaining({ contentType: "audio/webm" }),
      expect.anything()
    );

    await dictation!.stop();
    expect(track.stop).toHaveBeenCalled();
    expect(states.at(-1)).toBe("idle:stopped");
  });

  it("is missing where the browser cannot record", () => {
    expect(serverDictation({ environment: null })).toBeNull();
  });
});
