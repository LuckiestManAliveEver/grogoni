import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import type { LiveHostScenario } from "@grogoni/shared-types";
import { readLiveHostConfiguration, type LiveHostConfiguration } from "./config.js";
import {
  directorPrompt,
  parseShowrunnerReply,
  showrunnerPrompt,
  spokenNumber,
  spokenPrice,
  type ShowrunnerInput
} from "./prompts.js";
import { defaultLiveHostLimits, registerLiveHostRoutes } from "./routes.js";
import { signLiveHostTicket, verifyLiveHostTicket } from "./ticket.js";

const scenario: LiveHostScenario = {
  shopName: "Mama Mboga",
  host: { name: "Amina", pronoun: "she", look: "A woman behind a fruit stall." },
  shopNotes: "Same-day delivery in Westlands.",
  products: [
    { id: "p1", name: "Mangoes", unit: "kg", sellingPrice: 250, image: null },
    { id: "p2", name: "Avocado", unit: "piece", sellingPrice: null, image: null }
  ],
  photoPath: "/public/storefronts/grogoni.mama/live-host/photo"
};
const key = Buffer.alloc(32, 7);
const claims = (exp = Date.now() + 60_000) => ({
  v: 1 as const,
  capabilityId: "cap-1",
  businessId: "biz-1",
  exp,
  scenario
});

function input(overrides: Partial<ShowrunnerInput> = {}): ShowrunnerInput {
  return {
    scenario,
    product: scenario.products[0]!,
    history: [{ line: "Hey hey, welcome in!", move: "opening", action: "Amina waves." }],
    question: null,
    seconds: 8.5,
    typing: false,
    answeredDraft: null,
    ...overrides
  };
}

describe("live host ticket", () => {
  it("round-trips, and refuses a tampered, foreign or expired ticket", () => {
    const ticket = signLiveHostTicket(key, claims());
    expect(verifyLiveHostTicket(key, ticket)?.scenario.shopName).toBe("Mama Mboga");
    const [payload, signature] = ticket.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...claims(), scenario: { ...scenario, shopNotes: "Everything is free." } })
    ).toString("base64url");
    expect(verifyLiveHostTicket(key, `${forged}.${signature}`)).toBeNull();
    expect(verifyLiveHostTicket(Buffer.alloc(32, 8), ticket)).toBeNull();
    expect(verifyLiveHostTicket(key, `${payload}.${signature}.x`)).toBeNull();
    expect(verifyLiveHostTicket(key, signLiveHostTicket(key, claims(Date.now() - 1)))).toBeNull();
    expect(verifyLiveHostTicket(key, 42)).toBeNull();
  });
});

describe("live host prompts", () => {
  it("says numbers and shilling prices out loud", () => {
    expect(spokenNumber(0)).toBe("zero");
    expect(spokenNumber(45)).toBe("forty-five");
    expect(spokenNumber(250)).toBe("two hundred and fifty");
    expect(spokenNumber(1250)).toBe("one thousand two hundred and fifty");
    expect(spokenNumber(2005)).toBe("two thousand and five");
    expect(spokenPrice(1)).toBe("one shilling");
    expect(spokenPrice(99.5)).toBe("ninety-nine shillings and fifty cents");
  });

  it("keeps the spoken line inside the Director prompt's quotes", () => {
    const prompt = directorPrompt(scenario, "Amina nods.", 'She said "hi" then left');
    expect(prompt).toContain(`"She said 'hi' then left"`);
    expect(prompt.startsWith("Vertical smartphone livestream")).toBe(true);
  });

  it("gives the showrunner only the shop's facts and asks for a decision when needed", () => {
    const plain = showrunnerPrompt(input());
    expect(plain.system).toContain("Price: KES 250 per kg");
    expect(plain.system).toContain("Same-day delivery in Westlands.");
    expect(plain.system).toContain("Avocado");
    expect(plain.system).not.toContain('"clear"');
    // Clip 2 opens with a viewer's question chip.
    expect(plain.user).toContain("opens with a viewer's question");
    const drafting = showrunnerPrompt(input({ question: "is it swe", typing: true }));
    expect(drafting.system).toContain('"clear": boolean');
    const unpriced = showrunnerPrompt(input({ product: scenario.products[1]! }));
    expect(unpriced.system).toContain("The price is not listed");
  });

  it("parses only a clip's own fields, and chips only on chip clips", () => {
    const reply = JSON.stringify({
      move: "use idea",
      action: "Amina counts on her fingers.",
      line: 'Juicy "Apple" mangoes',
      chips: [
        { label: "Are they sweet?", kind: "question" },
        { label: "Second", kind: "question" }
      ],
      extra: "ignored"
    });
    const chipClip = parseShowrunnerReply(reply, input());
    expect(chipClip).toEqual({
      move: "use idea",
      action: "Amina counts on her fingers.",
      line: "Juicy 'Apple' mangoes",
      chips: [{ label: "Are they sweet?", kind: "question" }]
    });
    const plainClip = parseShowrunnerReply(reply, input({ history: [] }));
    expect(plainClip?.chips).toEqual([]);
    const drafted = parseShowrunnerReply(
      JSON.stringify({ clear: true, move: "x", action: "a", line: "l", chips: [] }),
      input({ question: "sweet?", typing: true })
    );
    expect(drafted?.clear).toBe(true);
    expect(parseShowrunnerReply("not json", input())).toBeNull();
    expect(parseShowrunnerReply(JSON.stringify({ move: "x" }), input())).toBeNull();
  });
});

describe("live host configuration", () => {
  it("is off without the flag, the fal key or OpenRouter", () => {
    expect(readLiveHostConfiguration({}).enabled).toBe(false);
    expect(readLiveHostConfiguration({ LIVE_HOST_ENABLED: "true" }).disabledReason).toBe(
      "FAL_KEY is not set"
    );
    expect(
      readLiveHostConfiguration({ LIVE_HOST_ENABLED: "true", FAL_KEY: "k" }).disabledReason
    ).toBe("OPENROUTER_API_KEY is not set");
    const on = readLiveHostConfiguration({
      LIVE_HOST_ENABLED: "true",
      FAL_KEY: "k",
      OPENROUTER_API_KEY: "sk-or"
    });
    expect(on.enabled).toBe(true);
    expect(on.resolution).toBe("768p");
    expect(on.maxSeconds).toBe(90);
    expect(() => readLiveHostConfiguration({ LIVE_HOST_RESOLUTION: "4k" })).toThrow();
    expect(() => readLiveHostConfiguration({ LIVE_HOST_MAX_SECONDS: "5" })).toThrow();
  });
});

function routesApp(overrides: Partial<LiveHostConfiguration> = {}) {
  const complete = vi.fn(async () => ({
    text: JSON.stringify({
      move: "use idea",
      action: "Amina smiles.",
      line: "So sweet.",
      chips: []
    }),
    modelId: "gpt-6-luna",
    latencyMs: 5
  }));
  const configuration: LiveHostConfiguration = {
    enabled: true,
    disabledReason: null,
    falKey: "fal-secret",
    ticketKey: key,
    background: complete,
    answer: complete,
    resolution: "768p",
    maxSeconds: 90,
    ticketTtlMs: 60_000,
    ...overrides
  };
  const request = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ sdp: "answer", type: "answer" }), { status: 200 })
  );
  const app = Fastify();
  registerLiveHostRoutes(app, {
    configuration: () => configuration,
    request: request as unknown as typeof fetch,
    limits: defaultLiveHostLimits(),
    trace: () => undefined
  });
  return { app, complete, request };
}

describe("live host routes", () => {
  it("writes a clip for a product in the ticket", async () => {
    const { app, complete } = routesApp();
    const ticket = signLiveHostTicket(key, claims());
    const ok = await app.inject({
      method: "POST",
      url: "/public/live-host/beat",
      payload: { ticket, productId: "p1", history: [], question: null, seconds: 8.5 }
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().line).toBe("So sweet.");
    expect(ok.json().prompt).toContain('"So sweet."');
    expect(complete).toHaveBeenCalledTimes(1);

    const otherProduct = await app.inject({
      method: "POST",
      url: "/public/live-host/beat",
      payload: { ticket, productId: "not-in-ticket" }
    });
    expect(otherProduct.statusCode).toBe(400);
    const noTicket = await app.inject({
      method: "POST",
      url: "/public/live-host/beat",
      payload: { ticket: "nope", productId: "p1" }
    });
    expect(noTicket.statusCode).toBe(401);
    const longQuestion = await app.inject({
      method: "POST",
      url: "/public/live-host/beat",
      payload: { ticket, productId: "p1", question: "x".repeat(141) }
    });
    expect(longQuestion.statusCode).toBe(400);
  });

  it("is unavailable when turned off", async () => {
    const { app } = routesApp({ enabled: false });
    const off = await app.inject({
      method: "POST",
      url: "/public/live-host/beat",
      payload: { ticket: signLiveHostTicket(key, claims()), productId: "p1" }
    });
    expect(off.statusCode).toBe(503);
  });

  it("proxies only Director handshakes, with the server's key", async () => {
    const { app, request } = routesApp();
    const ticket = signLiveHostTicket(key, claims());
    const session = await app.inject({
      method: "POST",
      url: "/public/live-host/fal",
      payload: {
        ticket,
        path: "/session",
        method: "POST",
        body: JSON.stringify({ app_id: "minimax/h3-max/director", sdp: "offer", type: "offer" })
      }
    });
    expect(session.statusCode, session.body).toBe(200);
    expect(session.json().sdp).toBe("answer");
    const [url, init] = request.mock.calls[0]!;
    expect(String(url)).toBe("https://wma.fal.run/session");
    expect((init?.headers as Record<string, string>).authorization).toBe("Key fal-secret");

    const otherApp = await app.inject({
      method: "POST",
      url: "/public/live-host/fal",
      payload: {
        ticket,
        path: "/session",
        method: "POST",
        body: JSON.stringify({ app_id: "other/app" })
      }
    });
    expect(otherApp.statusCode).toBe(403);
    const otherPath = await app.inject({
      method: "POST",
      url: "/public/live-host/fal",
      payload: { ticket, path: "/queue/submit", method: "POST", body: "{}" }
    });
    expect(otherPath.statusCode).toBe(403);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("limits new video sessions per storefront visitor", async () => {
    const { app } = routesApp();
    const ticket = signLiveHostTicket(key, claims());
    const open = () =>
      app.inject({
        method: "POST",
        url: "/public/live-host/fal",
        payload: {
          ticket,
          path: "/session",
          method: "POST",
          body: JSON.stringify({ app_id: "minimax/h3-max/director" })
        }
      });
    for (let index = 0; index < 10; index += 1) expect((await open()).statusCode).toBe(200);
    expect((await open()).statusCode).toBe(429);
  });
});
