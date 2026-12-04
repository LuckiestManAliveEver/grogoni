/** Worker bindings and variables (wrangler.toml [vars], secrets, bindings). */
export interface GatewayEnv {
  /** Origin API base, e.g. https://<project>.supabase.co/functions/v1/api. Required. */
  ORIGIN_URL?: string;
  /** Query added to every origin call, e.g. forceFunctionRegion=us-east-1 (as Vercel's rewrite). */
  ORIGIN_QUERY?: string;
  /** Optional second origin for GET/HEAD failover (e.g. the api-candidate function). */
  FALLBACK_ORIGIN_URL?: string;
  /** Prefix stripped from incoming paths before routing. Default "/api". */
  PATH_PREFIX?: string;
  /** Comma-separated browser origins allowed to call the API (same as the origin's WEB_ORIGINS). */
  WEB_ORIGINS?: string;
  /** "false": a transparent proxy only (no cache, no edge limits, no edge preflights). */
  EDGE_GATEWAY_ENABLED?: string;
  PUBLIC_EDGE_CACHE_ENABLED?: string;
  EDGE_RATE_LIMIT_ENABLED?: string;
  /**
   * Where the client address comes from. "cf-connecting-ip" (default) when browsers reach the
   * Worker directly; "x-forwarded-for" when another proxy (Vercel's /api rewrite) sits in front.
   */
  CLIENT_IP_SOURCE?: string;
  MAX_BODY_BYTES?: string;
  /** Seconds a public answer may still be served after its TTL when the origin is failing. */
  STALE_IF_ERROR_SECONDS?: string;
  /** Cloudflare Workers rate limiting binding ([[unsafe.bindings]] type "ratelimit"). */
  RATE_LIMITER?: RateLimitBinding;
}

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface GatewayConfig {
  origins: string[];
  originQuery: string;
  pathPrefix: string;
  allowedOrigins: string[] | null;
  enabled: boolean;
  publicCache: boolean;
  rateLimit: boolean;
  clientIpSource: "cf-connecting-ip" | "x-forwarded-for";
  maxBodyBytes: number;
  staleIfErrorSeconds: number;
}

const flag = (value: string | undefined, fallback: boolean) =>
  value === undefined || value.trim() === "" ? fallback : value.trim().toLowerCase() !== "false";

function originUrl(value: string | undefined, name: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname))
    throw new Error(`${name} must use https.`);
  return url.toString().replace(/\/+$/u, "");
}

function boundedInteger(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function readConfig(env: GatewayEnv): GatewayConfig {
  const primary = originUrl(env.ORIGIN_URL, "ORIGIN_URL");
  if (primary === null) throw new Error("ORIGIN_URL is required.");
  const fallback = originUrl(env.FALLBACK_ORIGIN_URL, "FALLBACK_ORIGIN_URL");
  const allowed = (env.WEB_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const enabled = flag(env.EDGE_GATEWAY_ENABLED, true);
  return {
    origins: fallback === null ? [primary] : [primary, fallback],
    originQuery: (env.ORIGIN_QUERY ?? "").replace(/^\?/u, ""),
    pathPrefix: (env.PATH_PREFIX ?? "/api").replace(/\/+$/u, ""),
    allowedOrigins: allowed.length === 0 ? null : allowed,
    enabled,
    publicCache: enabled && flag(env.PUBLIC_EDGE_CACHE_ENABLED, true),
    rateLimit: enabled && flag(env.EDGE_RATE_LIMIT_ENABLED, false),
    clientIpSource:
      env.CLIENT_IP_SOURCE?.trim().toLowerCase() === "x-forwarded-for"
        ? "x-forwarded-for"
        : "cf-connecting-ip",
    // The origin's own limit is 15 MB (Fastify bodyLimit); refuse larger bodies before they
    // cross an ocean.
    maxBodyBytes: boundedInteger(env.MAX_BODY_BYTES, 15_000_000, 1_000, 100_000_000),
    staleIfErrorSeconds: boundedInteger(env.STALE_IF_ERROR_SECONDS, 300, 0, 86_400)
  };
}
