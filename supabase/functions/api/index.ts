import pg from "npm:pg@8.22.0";
import {
  parsePhoneNumberWithError,
  isSupportedCountry,
  type CountryCode
} from "npm:libphonenumber-js@1.13.9/max";
import { createHandler } from "./handler.ts";
import { connectDatabase } from "./database-connection.ts";
import { createSessionRoutes } from "./session-routes.ts";
import { createAuthRoutes, readGlobalLoginFailureLimit } from "./auth-routes.ts";
import { tokenMatches } from "./credentials.ts";
import {
  createApplicationRoutes,
  findSessionUser,
  type EdgeJobOutcome
} from "./application-routes.ts";
import { createPublicRoutes } from "./public-routes.ts";
import { createJobTransaction } from "./job-transaction.ts";
import { storeCoordinationSql } from "./store-coordination.ts";
import type { Transaction } from "./session-routes.ts";
import {
  createRateLimiter,
  forwardingHeaders,
  RateLimitExceededError,
  rateLimitedResponse,
  readRateLimitPolicy
} from "./rate-limit.ts";

const connectionString = Deno.env.get("DATABASE_URL")?.trim();
if (!connectionString) throw new Error("DATABASE_URL is required.");
const url = new URL(connectionString);
if (!["postgres:", "postgresql:"].includes(url.protocol))
  throw new Error("DATABASE_URL must use PostgreSQL.");
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  url.searchParams.set("sslmode", "verify-full");
const clientOptions = {
  connectionString: url.toString(),
  connectionTimeoutMillis: 10000,
  query_timeout: 15000,
  statement_timeout: 15000
};
const pool = new pg.Pool({ ...clientOptions, max: 4, idleTimeoutMillis: 30000 });
pool.on("error", () => console.error(JSON.stringify({ event: "edge_idle_connection_failed" })));
const rateLimiter = createRateLimiter(readRateLimitPolicy((name) => Deno.env.get(name)));
// Supabase's own Postgres, injected into every function as SUPABASE_DB_URL. It holds only the
// daemon wake hint that Supabase Cron reads (docs/deployment/daemon-lanes.md); no business data.
const supabaseDatabaseUrl = Deno.env.get("SUPABASE_DB_URL")?.trim();
const hintPool = supabaseDatabaseUrl
  ? new pg.Pool({
      connectionString: supabaseDatabaseUrl,
      // Two connections and a 10s wait: a hint write that cannot get one is retried once, then
      // left to the hourly sweep (services/api/src/daemon/wake-hint.ts).
      connectionTimeoutMillis: 10000,
      query_timeout: 5000,
      statement_timeout: 5000,
      max: 2,
      idleTimeoutMillis: 10000
    })
  : null;
hintPool?.on("error", () =>
  console.error(JSON.stringify({ event: "edge_hint_connection_failed" }))
);
let lastTransactionFailure: {
  at: string;
  stage: string;
  category: string;
  code: string | null;
  table: string | null;
} | null = null;
const transaction: Transaction = async (action) => {
  let client: pg.PoolClient | undefined;
  let discardConnection = false;
  let stage = "connect";
  try {
    client = await pool.connect();
    stage = "rate_limit";
    await rateLimiter.check(client);
    // One round trip, in this order: begin, the lock timeout, then the shared store lock. The
    // function and Neon are ~11 ms apart, so each separate statement cost a round trip.
    stage = "begin";
    await client.query(`begin; set local lock_timeout = '10s'; ${storeCoordinationSql}`);
    stage = "action";
    const result = await action(client);
    stage = "commit";
    await client.query("commit");
    return result;
  } catch (error) {
    if (error instanceof RateLimitExceededError) throw error;
    // An attempt rolled back on purpose to make a model call outside it (edge-model-deferral.ts).
    if (!(error instanceof Error && error.name === "AttemptNeedsModelCall"))
      recordTransactionFailure(stage, error);
    await client?.query("rollback").catch(() => {
      discardConnection = true;
    });
    throw error;
  } finally {
    client?.release(discardConnection);
  }
};
function recordTransactionFailure(stage: string, error: unknown) {
  lastTransactionFailure = {
    at: new Date().toISOString(),
    stage,
    category:
      error instanceof Error && /timeout|timed out/i.test(error.message)
        ? "timeout"
        : "database_failure",
    code:
      typeof error === "object" && error !== null && "code" in error ? String(error.code) : null,
    // Which normalized table a concurrent-update conflict (40001) hit; null otherwise.
    table:
      typeof error === "object" && error !== null && "table" in error ? String(error.table) : null
  };
  console.error(JSON.stringify({ event: "edge_transaction_failed", ...lastTransactionFailure }));
}
// Job records live outside the store snapshot; writing one takes no store lock.
const recordTransaction: Transaction = async (action) => {
  const client = await connectDatabase(() => new pg.Client(clientOptions));
  try {
    await client.query("begin");
    const result = await action(client);
    await client.query("commit");
    return result;
  } catch (error) {
    recordTransactionFailure("job_record", error);
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
};
const jobTransaction = createJobTransaction({
  connect: () => connectDatabase(() => new pg.Client(clientOptions)),
  onFailure: recordTransactionFailure
});
const sessions = createSessionRoutes(transaction);
const auth = createAuthRoutes({
  transaction,
  secrets: {
    pin: Deno.env.get("PIN_HASH_SECRET") ?? "",
    password: Deno.env.get("PASSWORD_HASH_SECRET") ?? "",
    audit: Deno.env.get("AUTH_AUDIT_HMAC_SECRET") ?? "",
    encryption: Deno.env.get("AUTH_TOKEN_ENCRYPTION_KEY") ?? ""
  },
  globalLoginFailureLimit: readGlobalLoginFailureLimit(
    Deno.env.get("AUTH_GLOBAL_LOGIN_FAILURE_LIMIT")
  ),
  passwordEnabled: Deno.env.get("AUTH_PASSWORD_FALLBACK_ENABLED") !== "false",
  passkeysEnabled: () => Deno.env.get("AUTH_PASSKEYS_ENABLED") !== "false",
  deviceAttestationRequired: () => Deno.env.get("ANDROID_KEY_ATTESTATION_REQUIRED") === "true",
  prepareDeviceAttestation: async () => {
    const {
      androidAttestationProblem,
      fetchAndroidRevokedSerials,
      grogoniAndroidPackage,
      grogoniAndroidSigners
    } = await import("./domain-bundle.mjs");
    const revokedSerials = await fetchAndroidRevokedSerials();
    return (input) =>
      // Unreadable means unproven: a leaked key is only stopped by this list.
      revokedSerials === null
        ? "revocation_unavailable"
        : androidAttestationProblem({
            ...input,
            revokedSerials,
            packageName: grogoniAndroidPackage,
            signerDigests: grogoniAndroidSigners(Deno.env.get("ANDROID_ATTESTATION_SIGNERS"))
          });
  },
  normalizePhone: (value, country) => {
    const normalizedCountry = country?.toUpperCase();
    if (normalizedCountry && !isSupportedCountry(normalizedCountry))
      throw new Error("Invalid country.");
    if (!normalizedCountry && !value.trim().startsWith("+"))
      throw new Error("International phone required.");
    const phone = parsePhoneNumberWithError(value, {
      defaultCountry: normalizedCountry as CountryCode | undefined,
      extract: false
    });
    if (
      !phone.isValid() ||
      !phone.country ||
      (normalizedCountry && phone.country !== normalizedCountry)
    )
      throw new Error("Invalid phone.");
    return { e164: phone.number, country: phone.country, nationalNumber: phone.nationalNumber };
  }
});
const application = createApplicationRoutes({
  transaction,
  jobToken: Deno.env.get("BACKGROUND_JOB_TOKEN") ?? "",
  recordTransaction,
  runJob: async (jobName) => {
    const runtime = await getDomain();
    if (runtime === null) throw new Error("The domain runtime failed to start.");
    return runtime.runJob(jobName);
  }
});
const publicRoutes = createPublicRoutes(transaction, {
  ensureSystemShop: async () => {
    // Never hold the landing-page list on a cold domain start: once Jane's Shop exists (every
    // request after the first-ever provisioning) the SQL list already shows it. A cold isolate
    // starts the domain and provisioning in the background instead.
    if (domain === null) {
      const background = getDomain().then((runtime) => runtime?.ensureSystemShop());
      (
        globalThis as { EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void } }
      ).EdgeRuntime?.waitUntil(background.catch(() => undefined));
      return;
    }
    return domain.ensureSystemShopWithin(1500);
  }
});
let domain: {
  routes: (request: Request, path: string) => Promise<Response | null>;
  daemonRoutes: (request: Request, path: string) => Promise<Response | null>;
  guestIntentRoutes: (request: Request, path: string) => Promise<Response | null>;
  runJob: (jobName: string) => Promise<EdgeJobOutcome>;
  ensureSystemShop: () => Promise<unknown>;
  ensureSystemShopWithin: (ms: number) => Promise<unknown>;
} | null = null;
let domainStartupError: string | null = null;
/** Cold-start split for this isolate, reported on its first domain request. */
const domainStartup: { importMs?: number; createMs?: number; reported?: boolean } = {};
let domainInitialization: Promise<typeof domain> | undefined;
function getDomain() {
  return (domainInitialization ??= (async () => {
    try {
      const importStartedAt = performance.now();
      const { createEdgeDomainRoutes } = await import("./domain-bundle.mjs");
      domainStartup.importMs = performance.now() - importStartedAt;
      const createStartedAt = performance.now();
      domain = await createEdgeDomainRoutes(
        {
          transaction,
          jobTransaction,
          approvalTransaction: recordTransaction,
          daemon: {
            // Queue statements commit one by one on the shared pool: no store lock, no snapshot.
            queue: pool,
            hint: hintPool,
            // A short transaction (rate limit + session lookup) that commits before any model call.
            findUser: (request) => transaction((client) => findSessionUser(client, request))
          },
          guestIntent: {
            findSession: (request) => transaction((client) => findSessionUser(client, request)),
            counter: pool
          }
        },
        {
          // Agent replies run after their request answers (docs/deployment/supabase-edge-api.md,
          // "Agent turns"). Supabase keeps the isolate alive for them; the local Deno stand-in has
          // no EdgeRuntime and simply keeps running.
          waitUntil: (work) =>
            (
              globalThis as { EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void } }
            ).EdgeRuntime?.waitUntil(work)
        }
      );
      domainStartup.createMs = performance.now() - createStartedAt;
      domainStartupError = null;
      return domain;
    } catch (error) {
      domainStartupError = error instanceof Error ? error.name : "Domain initialization failed";
      console.error(
        JSON.stringify({ event: "edge_domain_startup_failed", errorType: domainStartupError })
      );
      domainInitialization = undefined;
      return null;
    }
  })());
}
async function routeRequest(request: Request, path: string): Promise<Response | null> {
  if (path === "/internal/edge/domain-startup") {
    // A token of its own: the audit secret signs and correlates, and is never sent by a client.
    const token = Deno.env.get("EDGE_DIAGNOSTIC_TOKEN")?.trim();
    if (!tokenMatches(request.headers.get("x-edge-diagnostic-token"), token))
      return Response.json({ code: "auth_required" }, { status: 401 });
    return Response.json({
      ready: domain !== null,
      error: domainStartupError,
      lastTransactionFailure,
      forwardingHeaders: forwardingHeaders(request)
    });
  }
  const routingStartedAt = performance.now();
  const early =
    (await auth(request, path)) ??
    (await sessions(request, path)) ??
    (await publicRoutes(request, path));
  const routingMs = performance.now() - routingStartedAt;
  const routed = await routeAfterEarlyMatchers(early, request, path);
  appendServerTiming(routed, `preRoutes;dur=${routingMs.toFixed(1)}`);
  const domainWait = domainWaits.get(request);
  if (domainWait !== undefined)
    appendServerTiming(routed, `domainInit;dur=${domainWait.toFixed(1)}`);
  if (domainWait !== undefined && !domainStartup.reported && domainStartup.createMs !== undefined) {
    domainStartup.reported = true;
    appendServerTiming(
      routed,
      `domainImport;dur=${(domainStartup.importMs ?? 0).toFixed(1)}, domainCreate;dur=${domainStartup.createMs.toFixed(1)}`
    );
  }
  return routed;
}
const domainWaits = new WeakMap<Request, number>();
/** getDomain, recording how long this request waited for the domain runtime (cold start). */
async function timedDomain(request: Request) {
  const startedAt = performance.now();
  const runtime = await getDomain();
  domainWaits.set(request, performance.now() - startedAt);
  return runtime;
}
/** Adds stages measured here to whatever Server-Timing the route already set. */
function appendServerTiming(response: Response | null, entry: string) {
  try {
    response?.headers.append("Server-Timing", entry);
  } catch {
    // Immutable headers: leave them.
  }
}
async function routeAfterEarlyMatchers(
  early: Response | null,
  request: Request,
  path: string
): Promise<Response | null> {
  return (
    early ??
    (path === "/realtime" || path.startsWith("/v1/realtime/") || path.startsWith("/internal/jobs/")
      ? application(request, path)
      : path === "/v1/guest/intent"
        ? ((await (await getDomain())?.guestIntentRoutes(request, path)) ??
          Response.json({ code: "guest_intent_unavailable" }, { status: 503 }))
        : path.startsWith("/v1/daemon/") || path.startsWith("/internal/daemon/")
          ? ((await (await getDomain())?.daemonRoutes(request, path)) ??
            (domain === null
              ? Response.json({ code: "service_unavailable" }, { status: 503 })
              : null))
          : ((await auth.guardCredentialAttempt(
              request,
              path,
              async () => (await (await timedDomain(request))?.routes(request, path)) ?? null
            )) ??
            (domain === null
              ? Response.json({ code: "service_unavailable" }, { status: 503 })
              : null)))
  );
}
const handler = createHandler({
  complete: async () => (await getDomain()) !== null,
  databaseProvider:
    url.hostname.endsWith(".neon.tech") || url.hostname.endsWith(".neon.database")
      ? "neon"
      : "postgres",
  applicationRoutes: (request, path) => {
    const rateLimitStartedAt = performance.now();
    return rateLimiter
      .run(request, path, async () => {
        const rateLimitMs = performance.now() - rateLimitStartedAt;
        const routed = await routeRequest(request, path);
        appendServerTiming(routed, `rateLimit;dur=${rateLimitMs.toFixed(1)}`);
        return routed;
      })
      .catch((error: unknown) => {
        if (error instanceof RateLimitExceededError) return rateLimitedResponse(error);
        throw error;
      });
  },
  allowedOrigins: (Deno.env.get("WEB_ORIGINS") ?? "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  checkDatabase: async () => {
    await pool.query("select 1");
  }
});
Deno.serve(handler);
