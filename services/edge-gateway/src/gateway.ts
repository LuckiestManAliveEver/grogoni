import { readConfig, type GatewayConfig, type GatewayEnv } from "./config.js";
import { classifyRoute, mayRetry, type RoutePolicy } from "./routes.js";

/**
 * The Grogoni edge gateway: a thin Cloudflare Worker in front of the existing API origin (the
 * Supabase Edge function beside Neon). See docs/architecture/distributed-edge-architecture.md.
 *
 * It never authenticates, authorizes, reads business data or changes a request's meaning. It:
 * - forwards every request to the origin, streaming both bodies, with the client's address in
 *   x-forwarded-for (overwritten, never appended, so a client cannot choose its rate-limit key);
 * - refuses, at the edge, browser origins and bodies the origin would refuse anyway;
 * - caches only answers the origin itself marks `public` on DB_CACHED_READ routes, keyed without
 *   cookies, re-applying CORS per request, and serves them stale only while the origin is failing;
 * - fails GET/HEAD over to a second origin; never repeats a write;
 * - times out only the wait for response headers, never a stream.
 * With EDGE_GATEWAY_ENABLED=false it only forwards (header normalization, no cache, no limits).
 */

export interface EdgeCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
}

export interface GatewayDependencies {
  fetchOrigin: (request: Request) => Promise<Response>;
  cache: EdgeCache | null;
  waitUntil: (work: Promise<unknown>) => void;
  now?: () => number;
  /** Per-isolate circuit state; shared across requests by the Worker entry. */
  circuits?: Map<string, CircuitState>;
}

export interface CircuitState {
  failures: number;
  openUntil: number;
}

const circuitThreshold = 5;
const circuitOpenMs = 30_000;
const requestIdPattern = /^[A-Za-z0-9._:-]{8,128}$/u;
const hopByHop = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host"
];
/** The same values the origin's handler exposes (supabase/functions/api/handler.ts). */
const exposedHeaders = "mcp-session-id, content-disposition, x-request-id";

class BodyTooLargeError extends Error {
  override name = "BodyTooLargeError";
}

export function createGateway(env: GatewayEnv, dependencies: GatewayDependencies) {
  const config = readConfig(env);
  const now = dependencies.now ?? (() => Date.now());
  const circuits = dependencies.circuits ?? new Map<string, CircuitState>();

  return async function handle(
    request: Request,
    client: { ip: string | null; colo: string | null }
  ): Promise<Response> {
    const started = now();
    const url = new URL(request.url);
    const path = stripPrefix(url.pathname, config.pathPrefix);
    const policy = classifyRoute(request.method, path);
    const requestId = validRequestId(request.headers.get("x-request-id")) ?? crypto.randomUUID();
    const origin = request.headers.get("origin");
    const finish = (response: Response, cacheStatus: string, originMs: number | null) =>
      decorate(response, {
        requestId,
        policy,
        cacheStatus,
        colo: client.colo,
        gatewayMs: now() - started,
        originMs
      });

    if (policy.placement === "EDGE_LOCAL")
      return finish(
        Response.json(
          { service: "edge-gateway", status: "ok", enabled: config.enabled, colo: client.colo },
          { headers: { "cache-control": "no-store" } }
        ),
        "BYPASS",
        null
      );

    if (config.enabled) {
      if (
        origin !== null &&
        config.allowedOrigins !== null &&
        !config.allowedOrigins.includes(origin)
      )
        return finish(
          Response.json(
            { code: "origin_not_allowed" },
            { status: 403, headers: { "cache-control": "no-store", vary: "Origin" } }
          ),
          "BYPASS",
          null
        );
      const declared = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(declared) && declared > config.maxBodyBytes)
        return finish(tooLarge(), "BYPASS", null);
      if (config.rateLimit && env.RATE_LIMITER && client.ip !== null) {
        const outcome = await env.RATE_LIMITER.limit({ key: `ip:${client.ip}` }).catch(() => ({
          success: true // Fail open, like the origin's limiter: the origin still counts.
        }));
        if (!outcome.success)
          return finish(
            Response.json(
              {
                code: "rate_limited",
                message: "Too many requests. Please retry after 60 seconds."
              },
              { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } }
            ),
            "BYPASS",
            null
          );
      }
    }

    const cacheable =
      config.publicCache &&
      dependencies.cache !== null &&
      policy.data === "DB_CACHED_READ" &&
      request.method === "GET" &&
      !request.headers.has("authorization");
    const cacheKey = cacheable
      ? new Request(cacheKeyUrl(path, url.search), { method: "GET" })
      : null;
    let stale: Response | null = null;
    if (cacheKey !== null) {
      const hit = await dependencies.cache!.match(cacheKey).catch(() => undefined);
      if (hit !== undefined) {
        const freshness = cachedFreshness(hit, now(), config.staleIfErrorSeconds);
        if (freshness.fresh)
          return finish(
            withCors(restoreCached(hit, freshness.ageSeconds), origin, config),
            "HIT",
            null
          );
        if (freshness.withinStaleWindow) stale = restoreCached(hit, freshness.ageSeconds);
      }
    }

    let forwarded: { response: Response; originMs: number };
    try {
      forwarded = await forward(request, url, path, policy, requestId, client);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return finish(tooLarge(), "BYPASS", null);
      if (stale !== null) return finish(withCors(stale, origin, config), "STALE", null);
      const timedOut = error instanceof Error && error.name === "OriginTimeoutError";
      return finish(
        Response.json(
          {
            code: timedOut ? "gateway_timeout" : "origin_unreachable",
            message: "The service is temporarily unavailable."
          },
          {
            status: timedOut ? 504 : 502,
            headers: { "cache-control": "no-store", "retry-after": "5" }
          }
        ),
        "BYPASS",
        null
      );
    }
    const { response, originMs } = forwarded;
    if (stale !== null && response.status >= 500)
      return finish(withCors(stale, origin, config), "STALE", originMs);
    if (cacheKey !== null) {
      const ttl = edgeTtlSeconds(response, policy);
      if (ttl > 0) {
        const [forClient, forCache] = teeResponse(response);
        dependencies.waitUntil(
          dependencies
            .cache!.put(cacheKey, toCacheEntry(forCache, ttl, config.staleIfErrorSeconds, now()))
            .catch(() => undefined)
        );
        return finish(forClient, "MISS", originMs);
      }
      return finish(response, "UNCACHEABLE", originMs);
    }
    return finish(response, "BYPASS", originMs);
  };

  async function forward(
    request: Request,
    url: URL,
    path: string,
    policy: RoutePolicy,
    requestId: string,
    client: { ip: string | null }
  ): Promise<{ response: Response; originMs: number }> {
    const headers = forwardHeaders(request, url, requestId, client.ip, config);
    const retryable = mayRetry(request.method, policy);
    const candidates = orderedOrigins(config.origins, retryable);
    let body: ReadableStream<Uint8Array> | null = request.body;
    let exceeded = false;
    if (body !== null && config.enabled && !request.headers.has("content-length")) {
      let total = 0;
      const limit = config.maxBodyBytes;
      body = body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            total += chunk.byteLength;
            if (total > limit) {
              exceeded = true;
              controller.error(new BodyTooLargeError("body too large"));
              return;
            }
            controller.enqueue(chunk);
          }
        })
      );
    }
    let lastError: unknown = null;
    for (const [index, base] of candidates.entries()) {
      // A write goes to one origin, once. Reads may try the next origin after a failure.
      if (index > 0 && !retryable) break;
      const target = originTarget(base, path, url.search, config.originQuery);
      const controller = new AbortController();
      const timer =
        policy.headerTimeoutMs > 0
          ? setTimeout(() => controller.abort(new OriginTimeoutError()), policy.headerTimeoutMs)
          : null;
      const startedAt = now();
      try {
        const response = await dependencies.fetchOrigin(
          new Request(target, {
            method: request.method,
            headers,
            body: retryable ? null : body,
            redirect: "manual",
            signal: controller.signal,
            ...(retryable || body === null ? {} : { duplex: "half" })
          } as RequestInit)
        );
        recordOutcome(base, response.status < 500 || response.status === 546);
        if (response.status >= 500 && retryable && index < candidates.length - 1) {
          lastError = new Error(`origin answered ${response.status}`);
          await response.body?.cancel().catch(() => undefined);
          continue;
        }
        return { response, originMs: now() - startedAt };
      } catch (error) {
        if (exceeded) throw new BodyTooLargeError("body too large");
        recordOutcome(base, false);
        lastError = controller.signal.aborted ? new OriginTimeoutError() : error;
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    throw lastError ?? new Error("no origin");
  }

  function orderedOrigins(origins: string[], retryable: boolean): string[] {
    if (!retryable || origins.length < 2) return origins;
    const open = (base: string) => (circuits.get(base)?.openUntil ?? 0) > now();
    // Skip an origin whose circuit is open, unless every origin's is.
    const closed = origins.filter((base) => !open(base));
    return closed.length === 0 ? origins : [...closed, ...origins.filter(open)];
  }

  function recordOutcome(base: string, ok: boolean) {
    const state = circuits.get(base) ?? { failures: 0, openUntil: 0 };
    if (ok) {
      state.failures = 0;
      state.openUntil = 0;
    } else {
      state.failures++;
      if (state.failures >= circuitThreshold) state.openUntil = now() + circuitOpenMs;
    }
    circuits.set(base, state);
  }
}

class OriginTimeoutError extends Error {
  override name = "OriginTimeoutError";
}

function tooLarge(): Response {
  return Response.json(
    { code: "request_too_large", message: "The request is too large." },
    { status: 413, headers: { "cache-control": "no-store" } }
  );
}

export function stripPrefix(pathname: string, prefix: string): string {
  if (prefix !== "" && (pathname === prefix || pathname.startsWith(`${prefix}/`)))
    return pathname.slice(prefix.length) || "/";
  return pathname || "/";
}

function validRequestId(value: string | null): string | null {
  return value !== null && requestIdPattern.test(value) ? value : null;
}

export function originTarget(base: string, path: string, search: string, originQuery: string) {
  const target = new URL(base + path);
  target.search = search;
  if (originQuery !== "")
    for (const [name, value] of new URLSearchParams(originQuery))
      target.searchParams.set(name, value);
  return target.toString();
}

export function forwardHeaders(
  request: Request,
  url: URL,
  requestId: string,
  clientIp: string | null,
  config: GatewayConfig
): Headers {
  const headers = new Headers(request.headers);
  const websocket = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  for (const name of hopByHop)
    if (!(websocket && (name === "upgrade" || name === "connection"))) headers.delete(name);
  // Cloudflare's own request metadata is not the origin's business.
  for (const name of [...headers.keys()])
    if (name.startsWith("cf-") && name !== "cf-connecting-ip") headers.delete(name);
  if (config.clientIpSource === "cf-connecting-ip") {
    headers.delete("x-real-ip");
    headers.delete("forwarded");
    headers.delete("x-vercel-forwarded-for");
    if (clientIp !== null) headers.set("x-forwarded-for", clientIp);
    else headers.delete("x-forwarded-for");
    headers.set("x-forwarded-host", url.host);
    headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  }
  headers.set("x-request-id", requestId);
  headers.set("x-grogoni-gateway", "1");
  return headers;
}

function cacheKeyUrl(path: string, search: string): string {
  const params = new URLSearchParams(search);
  params.sort();
  const query = params.toString();
  return `https://edge-cache.grogoni.invalid/v1${path}${query === "" ? "" : `?${query}`}`;
}

/** How long the edge may keep an answer: 0 unless the origin marked it public. */
export function edgeTtlSeconds(response: Response, policy: RoutePolicy): number {
  if (response.status !== 200 || response.headers.has("set-cookie")) return 0;
  const directives = (response.headers.get("cache-control") ?? "")
    .toLowerCase()
    .split(",")
    .map((part) => part.trim());
  if (!directives.includes("public")) return 0;
  if (directives.some((part) => ["private", "no-store", "no-cache"].includes(part))) return 0;
  const value = (name: string) => {
    const entry = directives.find((part) => part.startsWith(`${name}=`));
    const parsed = entry === undefined ? NaN : Number(entry.slice(name.length + 1));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const originTtl = value("s-maxage") ?? value("max-age") ?? 0;
  return Math.max(0, Math.min(originTtl, policy.edgeTtlSeconds ?? 0));
}

function teeResponse(response: Response): [Response, Response] {
  if (response.body === null) return [response, response.clone()];
  const [a, b] = response.body.tee();
  const init = {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  };
  return [new Response(a, init), new Response(b, init)];
}

/** What is stored: CORS stripped (re-applied per request), freshness kept in our own headers. */
function toCacheEntry(
  response: Response,
  ttl: number,
  staleSeconds: number,
  nowMs: number
): Response {
  const headers = new Headers(response.headers);
  for (const name of [...headers.keys()])
    if (
      name.startsWith("access-control-") ||
      name === "vary" ||
      name === "server-timing" ||
      name === "x-request-id"
    )
      headers.delete(name);
  headers.set("x-grogoni-origin-cache-control", response.headers.get("cache-control") ?? "");
  headers.set("x-grogoni-edge-stored-at", String(nowMs));
  headers.set("x-grogoni-edge-ttl", String(ttl));
  headers.set("cache-control", `public, max-age=${ttl + staleSeconds}`);
  return new Response(response.body, { status: response.status, headers });
}

function cachedFreshness(response: Response, nowMs: number, staleSeconds: number) {
  const storedAt = Number(response.headers.get("x-grogoni-edge-stored-at"));
  const ttl = Number(response.headers.get("x-grogoni-edge-ttl"));
  if (!Number.isFinite(storedAt) || !Number.isFinite(ttl))
    return { fresh: false, withinStaleWindow: false, ageSeconds: 0 };
  const ageSeconds = Math.max(0, Math.floor((nowMs - storedAt) / 1000));
  return {
    fresh: ageSeconds < ttl,
    withinStaleWindow: ageSeconds < ttl + staleSeconds,
    ageSeconds
  };
}

function restoreCached(response: Response, ageSeconds: number): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", headers.get("x-grogoni-origin-cache-control") || "no-store");
  for (const name of [
    "x-grogoni-origin-cache-control",
    "x-grogoni-edge-stored-at",
    "x-grogoni-edge-ttl"
  ])
    headers.delete(name);
  headers.set("age", String(ageSeconds));
  return new Response(response.body, { status: response.status, headers });
}

/** The origin's CORS answer for an allowed browser origin (handler.ts), applied to a cached copy. */
function withCors(response: Response, origin: string | null, config: GatewayConfig): Response {
  const headers = new Headers(response.headers);
  // Only for a listed origin: without WEB_ORIGINS the gateway cannot know what the origin allows.
  if (origin !== null && config.allowedOrigins?.includes(origin)) {
    headers.set("vary", "Origin");
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
    headers.set("access-control-expose-headers", exposedHeaders);
  }
  return new Response(response.body, { status: response.status, headers });
}

function decorate(
  response: Response,
  details: {
    requestId: string;
    policy: RoutePolicy;
    cacheStatus: string;
    colo: string | null;
    gatewayMs: number;
    originMs: number | null;
  }
): Response {
  // A WebSocket upgrade answer must be returned as is.
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  headers.set("x-request-id", headers.get("x-request-id") ?? details.requestId);
  headers.set("x-grogoni-edge", details.colo ?? "unknown");
  headers.set("x-grogoni-edge-cache", details.cacheStatus);
  headers.set("x-grogoni-route-class", `${details.policy.placement}/${details.policy.data}`);
  const timing = [`gateway;dur=${details.gatewayMs.toFixed(1)}`];
  if (details.originMs !== null) timing.push(`origin;dur=${details.originMs.toFixed(1)}`);
  headers.append("server-timing", timing.join(", "));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
