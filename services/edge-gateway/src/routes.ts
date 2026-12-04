/**
 * Route classification for the edge gateway (docs/architecture/edge-routing-policy.md).
 *
 * Every API request is still executed by the existing origin (the Supabase Edge function next to
 * Neon). The class decides only what the gateway may do on the way: answer locally, cache, fail
 * over, and how long it waits for the origin's headers. Nothing here moves business logic, data
 * or authorization out of the origin.
 */

/** Where the work runs. Only EDGE_LOCAL routes are answered by the gateway itself. */
export type Placement =
  "EDGE_LOCAL" | "DATABASE_ADJACENT" | "EXISTING_ORIGIN" | "AGENT_RUNTIME" | "STREAMING_RUNTIME";

/**
 * How the route touches data. DB_CACHED_READ is the only class the gateway may cache, and only
 * when the origin's own answer says `public`. DB_AUTHORITATIVE and DB_TRANSACTIONAL are never
 * cached, and DB_TRANSACTIONAL is never retried or failed over by the gateway.
 */
export type DataPath = "NONE" | "DB_CACHED_READ" | "DB_AUTHORITATIVE" | "DB_TRANSACTIONAL";

export interface RoutePolicy {
  name: string;
  placement: Placement;
  data: DataPath;
  /** Longest wait for the origin's response headers. The body (a stream) is never timed. */
  headerTimeoutMs: number;
  /** Cache ceiling at the edge in seconds; the origin's max-age applies when it is lower. */
  edgeTtlSeconds?: number;
}

interface Rule {
  methods: readonly string[] | null;
  pattern: RegExp;
  policy: RoutePolicy;
}

const read = ["GET", "HEAD"] as const;
const seconds = (value: number) => value * 1000;

/** Ordered: the first match wins. Paths are the API's own (no /api prefix). */
const rules: readonly Rule[] = [
  {
    methods: read,
    pattern: /^\/edge\/health$/u,
    policy: { name: "gateway-health", placement: "EDGE_LOCAL", data: "NONE", headerTimeoutMs: 0 }
  },
  {
    methods: read,
    pattern: /^\/health(?:\/live)?$/u,
    policy: {
      name: "origin-liveness",
      placement: "EXISTING_ORIGIN",
      data: "NONE",
      headerTimeoutMs: seconds(15)
    }
  },
  // Public marketplace data. Cached only when the origin marks its answer public, at most this
  // long. The origin keeps these short on purpose (ads 60 s: a withdrawn offer must not linger).
  {
    methods: read,
    pattern: /^\/public\/marketplace-agent$/u,
    policy: {
      name: "public-marketplace-agent",
      placement: "DATABASE_ADJACENT",
      data: "DB_CACHED_READ",
      headerTimeoutMs: seconds(20),
      edgeTtlSeconds: 300
    }
  },
  {
    methods: read,
    pattern: /^\/public\/marketplace-ads$/u,
    policy: {
      name: "public-marketplace-ads",
      placement: "DATABASE_ADJACENT",
      data: "DB_CACHED_READ",
      headerTimeoutMs: seconds(20),
      edgeTtlSeconds: 60
    }
  },
  {
    methods: read,
    pattern: /^\/public\/product-media\/[A-Za-z0-9._:-]{1,200}$/u,
    policy: {
      name: "public-product-media",
      placement: "DATABASE_ADJACENT",
      data: "DB_CACHED_READ",
      headerTimeoutMs: seconds(20),
      edgeTtlSeconds: 86_400
    }
  },
  // The shop directory reports live stock ("available"), which the commerce rules keep
  // authoritative. The origin does not mark it cacheable, so neither does the gateway.
  {
    methods: read,
    pattern: /^\/public\/storefronts$/u,
    policy: {
      name: "public-storefronts",
      placement: "DATABASE_ADJACENT",
      data: "DB_AUTHORITATIVE",
      headerTimeoutMs: seconds(30)
    }
  },
  // Long-lived streams: headers come quickly, then the body stays open (55 s at most upstream).
  {
    methods: read,
    pattern: /^\/v1\/ai\/turn-stream\/[^/]+$|^\/v1\/realtime\/messages$/u,
    policy: {
      name: "stream",
      placement: "STREAMING_RUNTIME",
      data: "DB_AUTHORITATIVE",
      headerTimeoutMs: seconds(30)
    }
  },
  // Requests that run an agent or model inside the request (Supabase allows 150 s of wall time).
  {
    methods: ["POST"],
    pattern:
      /^\/v1\/daemon\/claims\/[^/]+\/execute$|^\/businesses\/[^/]+\/runtime\/turns$|^\/v1\/voice\//u,
    policy: {
      name: "agent-runtime",
      placement: "AGENT_RUNTIME",
      data: "DB_TRANSACTIONAL",
      headerTimeoutMs: seconds(150)
    }
  },
  {
    methods: null,
    pattern: /^\/mcp(?:\/|$)/u,
    policy: {
      name: "mcp",
      placement: "AGENT_RUNTIME",
      data: "DB_TRANSACTIONAL",
      headerTimeoutMs: seconds(150)
    }
  },
  // The long poll for a reply of record (waitMs up to 10 s server-side).
  {
    methods: read,
    pattern: /^\/v1\/agent-turns\/[^/]+$/u,
    policy: {
      name: "agent-turn-poll",
      placement: "AGENT_RUNTIME",
      data: "DB_AUTHORITATIVE",
      headerTimeoutMs: seconds(45)
    }
  },
  {
    methods: null,
    pattern: /^\/(?:auth|session|logout)(?:\/|$)|^\/api\/auth\//u,
    policy: {
      name: "auth",
      placement: "DATABASE_ADJACENT",
      data: "DB_TRANSACTIONAL",
      headerTimeoutMs: seconds(60)
    }
  }
];

const defaultRead: RoutePolicy = {
  name: "origin-read",
  placement: "EXISTING_ORIGIN",
  data: "DB_AUTHORITATIVE",
  headerTimeoutMs: seconds(120)
};
const defaultWrite: RoutePolicy = {
  name: "origin-write",
  placement: "EXISTING_ORIGIN",
  data: "DB_TRANSACTIONAL",
  headerTimeoutMs: seconds(120)
};

export function classifyRoute(method: string, path: string): RoutePolicy {
  const upper = method.toUpperCase();
  for (const rule of rules)
    if ((rule.methods === null || rule.methods.includes(upper)) && rule.pattern.test(path))
      return rule.policy;
  return upper === "GET" || upper === "HEAD" || upper === "OPTIONS" ? defaultRead : defaultWrite;
}

/** GET/HEAD only: the gateway never repeats a request that may have changed something. */
export function mayRetry(method: string, policy: RoutePolicy): boolean {
  const upper = method.toUpperCase();
  return (upper === "GET" || upper === "HEAD") && policy.data !== "DB_TRANSACTIONAL";
}
