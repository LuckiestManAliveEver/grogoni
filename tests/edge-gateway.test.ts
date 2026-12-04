import { describe, expect, it, vi } from "vitest";
import {
  createGateway,
  edgeTtlSeconds,
  type EdgeCache,
  type GatewayDependencies
} from "../services/edge-gateway/src/gateway";
import type { GatewayEnv } from "../services/edge-gateway/src/config";
import { classifyRoute, mayRetry } from "../services/edge-gateway/src/routes";
import { createHandler } from "../supabase/functions/api/handler";

const ORIGIN = "https://origin.test/functions/v1/api";
const FALLBACK = "https://fallback.test/functions/v1/api";
const env: GatewayEnv = {
  ORIGIN_URL: ORIGIN,
  ORIGIN_QUERY: "forceFunctionRegion=us-east-1",
  WEB_ORIGINS: "https://grogoni.com,https://www.grogoni.com"
};
const client = { ip: "41.90.1.2", colo: "NBO" };

/** A Cache API stand-in: stores bytes, honours nothing but presence (freshness is ours). */
function memoryCache(): EdgeCache & { size: () => number } {
  const entries = new Map<string, { body: ArrayBuffer; status: number; headers: Headers }>();
  return {
    size: () => entries.size,
    async match(key) {
      const entry = entries.get(key.url);
      return entry
        ? new Response(entry.body.slice(0), { status: entry.status, headers: entry.headers })
        : undefined;
    },
    async put(key, response) {
      entries.set(key.url, {
        body: await response.arrayBuffer(),
        status: response.status,
        headers: new Headers(response.headers)
      });
    }
  };
}

function setup(
  answer: (request: Request) => Promise<Response> | Response,
  overrides: Partial<GatewayEnv> = {},
  deps: Partial<GatewayDependencies> = {}
) {
  const seen: Request[] = [];
  const pending: Promise<unknown>[] = [];
  let clock = 1_700_000_000_000;
  const cache = memoryCache();
  const handle = createGateway(
    { ...env, ...overrides },
    {
      fetchOrigin: async (request) => {
        seen.push(request);
        return answer(request);
      },
      cache,
      waitUntil: (work) => void pending.push(work),
      now: () => clock,
      ...deps
    }
  );
  return {
    seen,
    cache,
    advance: (ms: number) => (clock += ms),
    settle: () => Promise.all(pending),
    call: (path: string, init: RequestInit = {}, from = client) =>
      handle(new Request(`https://api.grogoni.com${path}`, init), from)
  };
}

const publicJson = (body: unknown, cacheControl = "public, max-age=60", extra: HeadersInit = {}) =>
  Response.json(body, {
    headers: {
      "cache-control": cacheControl,
      "access-control-allow-origin": "https://grogoni.com",
      vary: "Origin",
      ...extra
    }
  });

describe("edge gateway: transparent forwarding", () => {
  it("forwards to the origin path, keeps the body and cookies, and sets the client address", async () => {
    const gateway = setup(async (request) =>
      Response.json({ echoed: await request.text() }, { status: 201 })
    );
    const response = await gateway.call("/api/v1/messages?draft=1", {
      method: "POST",
      body: JSON.stringify({ text: "habari" }),
      headers: {
        "content-type": "application/json",
        cookie: "grogoni_session=abc",
        // A client trying to choose its rate-limit key.
        "x-forwarded-for": "1.1.1.1",
        "x-real-ip": "1.1.1.1",
        "x-request-id": "0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11"
      }
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ echoed: JSON.stringify({ text: "habari" }) });
    const forwarded = gateway.seen[0]!;
    expect(forwarded.url).toBe(`${ORIGIN}/v1/messages?draft=1&forceFunctionRegion=us-east-1`);
    expect(forwarded.method).toBe("POST");
    expect(forwarded.headers.get("cookie")).toBe("grogoni_session=abc");
    expect(forwarded.headers.get("x-forwarded-for")).toBe("41.90.1.2");
    expect(forwarded.headers.has("x-real-ip")).toBe(false);
    expect(forwarded.headers.get("x-request-id")).toBe("0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11");
    expect(response.headers.get("x-request-id")).toBe("0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11");
    expect(response.headers.get("x-grogoni-edge")).toBe("NBO");
    expect(response.headers.get("x-grogoni-route-class")).toBe("EXISTING_ORIGIN/DB_TRANSACTIONAL");
    expect(response.headers.get("server-timing")).toMatch(/gateway;dur=[\d.]+, origin;dur=[\d.]+/u);
  });

  it("keeps an upstream proxy's x-forwarded-for when configured to sit behind one", async () => {
    const gateway = setup(() => new Response("{}"), { CLIENT_IP_SOURCE: "x-forwarded-for" });
    await gateway.call("/api/v1/conversations", {
      headers: { "x-forwarded-for": "102.0.0.9, 76.76.21.21" }
    });
    expect(gateway.seen[0]!.headers.get("x-forwarded-for")).toBe("102.0.0.9, 76.76.21.21");
  });

  it("streams a response without waiting for its end", async () => {
    let finish: () => void = () => {};
    const gateway = setup(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(": connected\n\n"));
              finish = () => controller.close();
            }
          }),
          { headers: { "content-type": "text/event-stream" } }
        )
    );
    const response = await gateway.call("/api/v1/ai/turn-stream/turn-1");
    expect(response.headers.get("x-grogoni-route-class")).toBe(
      "STREAMING_RUNTIME/DB_AUTHORITATIVE"
    );
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe(": connected\n\n");
    finish();
    expect((await reader.read()).done).toBe(true);
  });

  it("serves the canary path on the same host to the same origin paths", async () => {
    const gateway = setup(() => new Response("{}"), { PATH_PREFIX: "/api-edge" });
    await gateway.call("/api-edge/v1/conversations?limit=5", {
      headers: { cookie: "grogoni_session=abc" }
    });
    expect(gateway.seen[0]!.url).toBe(
      `${ORIGIN}/v1/conversations?limit=5&forceFunctionRegion=us-east-1`
    );
    expect(gateway.seen[0]!.headers.get("cookie")).toBe("grogoni_session=abc");
    expect(gateway.seen[0]!.headers.get("x-forwarded-host")).toBe("api.grogoni.com");
  });

  it("answers its own health locally", async () => {
    const gateway = setup(() => {
      throw new Error("origin must not be called");
    });
    const response = await gateway.call("/api/edge/health");
    expect(await response.json()).toMatchObject({ status: "ok", colo: "NBO", enabled: true });
    expect(gateway.seen).toHaveLength(0);
  });
});

describe("edge gateway: refusals made before crossing the ocean", () => {
  it("refuses a browser origin the API does not allow", async () => {
    const gateway = setup(() => new Response("{}"));
    const response = await gateway.call("/api/v1/conversations", {
      headers: { origin: "https://evil.example" }
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "origin_not_allowed" });
    expect(gateway.seen).toHaveLength(0);
  });

  it("refuses a declared or streamed body larger than the origin accepts", async () => {
    const gateway = setup(
      async (request) => {
        await request.arrayBuffer();
        return new Response("{}");
      },
      { MAX_BODY_BYTES: "1000" }
    );
    const declared = await gateway.call("/api/v1/documents", {
      method: "POST",
      body: "x".repeat(2_000),
      headers: { "content-length": "2000" }
    });
    expect(declared.status).toBe(413);
    expect(gateway.seen).toHaveLength(0);
    const streamed = await gateway.call("/api/v1/documents", {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(800));
          controller.enqueue(new Uint8Array(800));
          controller.close();
        }
      }),
      duplex: "half"
    } as RequestInit);
    expect(streamed.status).toBe(413);
  });

  it("applies the edge rate limit only when enabled, keyed by the client address", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const off = setup(() => new Response("{}"), { RATE_LIMITER: { limit } });
    expect((await off.call("/api/v1/conversations")).status).toBe(200);
    expect(limit).not.toHaveBeenCalled();
    const on = setup(() => new Response("{}"), {
      RATE_LIMITER: { limit },
      EDGE_RATE_LIMIT_ENABLED: "true"
    });
    const limited = await on.call("/api/v1/conversations");
    expect(limited.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "ip:41.90.1.2" });
    expect(on.seen).toHaveLength(0);
  });
});

describe("edge gateway: public cache", () => {
  it("caches a public answer once, without cookies in the key, and re-applies CORS per caller", async () => {
    const gateway = setup(() => publicJson({ ads: [] }));
    const first = await gateway.call("/api/public/marketplace-ads", {
      headers: { cookie: "grogoni_session=a", origin: "https://grogoni.com" }
    });
    expect(first.headers.get("x-grogoni-edge-cache")).toBe("MISS");
    expect(await first.json()).toEqual({ ads: [] });
    await gateway.settle();
    gateway.advance(10_000);
    const second = await gateway.call("/api/public/marketplace-ads", {
      headers: { cookie: "grogoni_session=b", origin: "https://www.grogoni.com" }
    });
    expect(second.headers.get("x-grogoni-edge-cache")).toBe("HIT");
    expect(await second.json()).toEqual({ ads: [] });
    expect(second.headers.get("access-control-allow-origin")).toBe("https://www.grogoni.com");
    expect(second.headers.get("cache-control")).toBe("public, max-age=60");
    expect(second.headers.get("age")).toBe("10");
    expect(second.headers.has("x-grogoni-edge-stored-at")).toBe(false);
    expect(gateway.seen).toHaveLength(1);
  });

  it("never caches what the origin did not mark public, or what sets a cookie", async () => {
    for (const answer of [
      () => Response.json({}, { headers: { "cache-control": "no-store" } }),
      () => publicJson({}, "public, max-age=60", { "set-cookie": "a=b" }),
      () => publicJson({}, "private, max-age=60"),
      () => new Response("{}", { status: 500, headers: { "cache-control": "public, max-age=60" } })
    ]) {
      const gateway = setup(answer);
      await gateway.call("/api/public/marketplace-ads");
      await gateway.settle();
      await gateway.call("/api/public/marketplace-ads");
      expect(gateway.seen).toHaveLength(2);
      expect(gateway.cache.size()).toBe(0);
    }
  });

  it("never caches private or authoritative routes even when an answer claims public", async () => {
    for (const path of [
      "/api/v1/conversations",
      "/api/public/storefronts?limit=12",
      "/api/v1/businesses/b1/inventory"
    ]) {
      const gateway = setup(() => publicJson({}));
      await gateway.call(path);
      await gateway.settle();
      await gateway.call(path);
      expect(gateway.seen).toHaveLength(2);
      expect(gateway.cache.size()).toBe(0);
    }
    const bearer = setup(() => publicJson({}));
    await bearer.call("/api/public/marketplace-ads", { headers: { authorization: "Bearer t" } });
    await bearer.settle();
    expect(bearer.cache.size()).toBe(0);
  });

  it("caps the edge TTL at the route's ceiling and the origin's own max-age", () => {
    const policy = classifyRoute("GET", "/public/marketplace-ads");
    expect(edgeTtlSeconds(publicJson({}, "public, max-age=30"), policy)).toBe(30);
    expect(edgeTtlSeconds(publicJson({}, "public, max-age=3600"), policy)).toBe(60);
    expect(edgeTtlSeconds(publicJson({}, "public, s-maxage=20, max-age=60"), policy)).toBe(20);
  });

  it("refetches after the TTL and serves the stale copy only while the origin fails", async () => {
    let failing = false;
    let version = 1;
    const gateway = setup(() => {
      if (failing) return new Response("down", { status: 503 });
      return publicJson({ version: version++ });
    });
    await gateway.call("/api/public/marketplace-ads");
    await gateway.settle();
    gateway.advance(61_000);
    const refreshed = await gateway.call("/api/public/marketplace-ads");
    expect(await refreshed.json()).toEqual({ version: 2 });
    await gateway.settle();
    gateway.advance(61_000);
    failing = true;
    const stale = await gateway.call("/api/public/marketplace-ads");
    expect(stale.status).toBe(200);
    expect(stale.headers.get("x-grogoni-edge-cache")).toBe("STALE");
    expect(await stale.json()).toEqual({ version: 2 });
    // Past the stale window the failure is reported as it is.
    gateway.advance(400_000);
    expect((await gateway.call("/api/public/marketplace-ads")).status).toBe(503);
  });

  it("is switched off by PUBLIC_EDGE_CACHE_ENABLED=false or EDGE_GATEWAY_ENABLED=false", async () => {
    for (const overrides of [
      { PUBLIC_EDGE_CACHE_ENABLED: "false" },
      { EDGE_GATEWAY_ENABLED: "false" }
    ]) {
      const gateway = setup(() => publicJson({}), overrides);
      await gateway.call("/api/public/marketplace-ads");
      await gateway.settle();
      await gateway.call("/api/public/marketplace-ads");
      expect(gateway.seen).toHaveLength(2);
    }
  });

  it("matches the origin's own CORS answer on a cached copy", async () => {
    const origin = createHandler({
      checkDatabase: vi.fn(),
      allowedOrigins: ["https://grogoni.com"],
      applicationRoutes: async () =>
        Response.json({}, { headers: { "cache-control": "public, max-age=60" } })
    });
    const direct = await origin(
      new Request("https://origin.test/api/public/marketplace-ads", {
        headers: { origin: "https://grogoni.com" }
      })
    );
    const gateway = setup((request) => origin(request), { WEB_ORIGINS: "https://grogoni.com" });
    await gateway.call("/api/public/marketplace-ads");
    await gateway.settle();
    const cached = await gateway.call("/api/public/marketplace-ads", {
      headers: { origin: "https://grogoni.com" }
    });
    expect(cached.headers.get("x-grogoni-edge-cache")).toBe("HIT");
    const cors = (response: Response) =>
      Object.fromEntries(
        [...response.headers].filter(
          ([name]) => name.startsWith("access-control-") || name === "vary"
        )
      );
    expect(cors(cached)).toEqual(cors(direct));
  });
});

describe("edge gateway: failures", () => {
  it("fails a read over to the second origin, never a write", async () => {
    const gateway = setup(
      (request) =>
        request.url.startsWith(FALLBACK)
          ? Response.json({ from: "fallback" })
          : new Response("busy", { status: 503 }),
      { FALLBACK_ORIGIN_URL: FALLBACK }
    );
    const read = await gateway.call("/api/v1/conversations");
    expect(await read.json()).toEqual({ from: "fallback" });
    const write = await gateway.call("/api/v1/sales", { method: "POST", body: "{}" });
    expect(write.status).toBe(503);
    expect(gateway.seen.map((request) => new URL(request.url).host)).toEqual([
      "origin.test",
      "fallback.test",
      "origin.test"
    ]);
  });

  it("reports an unreachable origin as 502 and a silent one as 504, without retrying writes", async () => {
    const down = setup(
      () => {
        throw new TypeError("connect failed");
      },
      { FALLBACK_ORIGIN_URL: FALLBACK }
    );
    const write = await down.call("/api/v1/payments", { method: "POST", body: "{}" });
    expect(write.status).toBe(502);
    expect(await write.json()).toMatchObject({ code: "origin_unreachable" });
    expect(down.seen).toHaveLength(1);

    vi.useFakeTimers();
    try {
      const silent = setup(
        (request) =>
          new Promise<Response>((_, reject) =>
            request.signal.addEventListener("abort", () => reject(request.signal.reason))
          )
      );
      const pending = silent.call("/health");
      await vi.advanceTimersByTimeAsync(15_001);
      const response = await pending;
      expect(response.status).toBe(504);
      expect(await response.json()).toMatchObject({ code: "gateway_timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a read circuit after repeated failures and prefers the healthy origin", async () => {
    let primaryCalls = 0;
    const gateway = setup(
      (request) => {
        if (request.url.startsWith(FALLBACK)) return Response.json({ ok: true });
        primaryCalls++;
        throw new TypeError("connect failed");
      },
      { FALLBACK_ORIGIN_URL: FALLBACK }
    );
    for (let index = 0; index < 5; index++) await gateway.call("/api/v1/conversations");
    expect(primaryCalls).toBe(5);
    await gateway.call("/api/v1/conversations");
    expect(primaryCalls).toBe(5);
    gateway.advance(31_000);
    await gateway.call("/api/v1/conversations");
    expect(primaryCalls).toBe(6);
  });
});

describe("edge routing policy", () => {
  it.each([
    ["GET", "/public/marketplace-ads", "DATABASE_ADJACENT", "DB_CACHED_READ"],
    ["GET", "/public/product-media/m-1", "DATABASE_ADJACENT", "DB_CACHED_READ"],
    ["GET", "/public/storefronts", "DATABASE_ADJACENT", "DB_AUTHORITATIVE"],
    ["GET", "/v1/ai/turn-stream/t1", "STREAMING_RUNTIME", "DB_AUTHORITATIVE"],
    ["GET", "/v1/realtime/messages", "STREAMING_RUNTIME", "DB_AUTHORITATIVE"],
    ["POST", "/v1/daemon/claims/t1/execute", "AGENT_RUNTIME", "DB_TRANSACTIONAL"],
    ["GET", "/v1/agent-turns/t1", "AGENT_RUNTIME", "DB_AUTHORITATIVE"],
    ["POST", "/auth/pin/login", "DATABASE_ADJACENT", "DB_TRANSACTIONAL"],
    ["POST", "/v1/messages", "EXISTING_ORIGIN", "DB_TRANSACTIONAL"],
    ["GET", "/v1/businesses/b1/inventory", "EXISTING_ORIGIN", "DB_AUTHORITATIVE"],
    ["GET", "/edge/health", "EDGE_LOCAL", "NONE"]
  ])("%s %s is %s/%s", (method, path, placement, data) => {
    expect(classifyRoute(method, path)).toMatchObject({ placement, data });
  });

  it("allows retries only for reads", () => {
    expect(mayRetry("GET", classifyRoute("GET", "/v1/conversations"))).toBe(true);
    expect(mayRetry("POST", classifyRoute("POST", "/v1/messages"))).toBe(false);
    expect(mayRetry("PUT", classifyRoute("PUT", "/v1/x"))).toBe(false);
    expect(mayRetry("DELETE", classifyRoute("DELETE", "/v1/x"))).toBe(false);
  });
});
