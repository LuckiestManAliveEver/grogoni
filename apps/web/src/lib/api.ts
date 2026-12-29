import { isSnapshotRequest, queueCloudRequest, requestPriority } from "./cloud-request-queue";
import { isExplicitOfflineMode, routeOfflineRequest } from "../offline-runtime";
import { getResponseErrorMessage } from "../user-facing-error";
import { recordApiRequest } from "../performance";
import { isInstalledAppDisplay } from "./installed-app";

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly recoverable: boolean;

  constructor(
    status: number,
    message: string,
    options: { code?: string | null; recoverable?: boolean } = {}
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = options.code ?? null;
    this.recoverable = options.recoverable ?? false;
  }
}

export type AuthenticationFailureCode =
  | "auth_refresh_required"
  | "auth_refresh_expired"
  | "auth_refresh_revoked"
  | "auth_refresh_reuse_detected"
  | "auth_session_expired"
  | "auth_reauthentication_required";

const refreshPath = "/auth/session/refresh";
const deviceIdStorageKey = "grogoni.device-id.v1";
const defaultRequestTimeoutMs = 20_000;
let refreshInFlight: Promise<boolean> | null = null;
const sessionGenerationStorageKey = "grogoni.session-generation.v1";
let memorySessionGeneration = "initial";

// A session refresh rotates the access session: the server revokes the old one at once
// (supabase/functions/api/auth-routes.ts refreshSession). A request sent before a refresh landed
// carries the old cookie (or none, once the 15 minute cookie lapsed) and gets 401 even though a
// valid session now exists. Treating that 401 as "refresh again" rotated once more, which revoked
// the session other in-flight requests had just been given, and so on: a reload after expiry
// made seven rotations and failed retries of /v1/session/context, so the restore failed. Each
// request records the generation it was sent under; a 401 from an older generation only retries.
// The generation lives in localStorage so a refresh in another tab (same cookie jar) counts too.
function readSessionGeneration(): string {
  try {
    return localStorage.getItem(sessionGenerationStorageKey) ?? memorySessionGeneration;
  } catch {
    return memorySessionGeneration;
  }
}

// Which account the cookie belongs to. A generation only covers a refresh of the same session: a
// 401 from before a sign-in or sign-out was answered for the previous account, so retrying it, or
// refreshing for it, would run that request as the new account. Advanced by a successful sign-in
// or sign-out POST; a request sent under an older epoch keeps its 401.
const accountEpochStorageKey = "grogoni.session-account-epoch.v1";
let memoryAccountEpoch = "initial";

/** The signed-in account generation: changes on every sign-in or sign-out. */
export function readAccountEpoch(): string {
  try {
    return localStorage.getItem(accountEpochStorageKey) ?? memoryAccountEpoch;
  } catch {
    return memoryAccountEpoch;
  }
}

function advanceAccountEpoch(): void {
  memoryAccountEpoch = createRequestId();
  try {
    localStorage.setItem(accountEpochStorageKey, memoryAccountEpoch);
  } catch {
    // Storage blocked: the in-memory epoch still covers this tab.
  }
}

/** A POST that, when it succeeds, signs this browser in as an account or out of one. */
function changesSignedInAccount(pathOrUrl: string, method: string): boolean {
  if (method !== "POST") return false;
  const pathname = requestPathname(pathOrUrl);
  if (pathname === null || pathname === refreshPath) return false;
  return (
    pathname === "/auth/logout" ||
    pathname === "/auth/logout-all" ||
    isAuthenticationEntryPoint(pathOrUrl)
  );
}

function advanceSessionGeneration(): void {
  memorySessionGeneration = createRequestId();
  try {
    localStorage.setItem(sessionGenerationStorageKey, memorySessionGeneration);
  } catch {
    // Storage blocked: the in-memory generation still covers this tab.
  }
}

// Every request (including login) must eventually settle so a caller's loading state can clear.
// Without this, a request whose response never arrives - a stalled backend, a dropped connection -
// leaves its awaiting promise pending forever and the UI stuck showing its busy state.
//
// Returns a cleanup function the caller MUST invoke once the fetch settles (success or failure),
// e.g. in a `finally` block - otherwise the timer keeps running and fires a pointless abort() on
// an already-finished request once timeoutMs elapses.
function withRequestTimeout(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException("The request took too long and was cancelled.", "TimeoutError")
    );
  }, timeoutMs);

  if (externalSignal !== undefined) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", () => controller.abort(externalSignal.reason), {
        once: true
      });
    }
  }

  return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
}

export function isRetryableApiRequestError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof ApiRequestError &&
      (error.status === 408 || error.status === 425 || error.status === 429 || error.status >= 500))
  );
}

export function readApiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL;

  if (configuredUrl !== undefined && configuredUrl.trim() !== "") {
    return configuredUrl.trim().replace(/\/+$/, "");
  }

  if (import.meta.env.PROD) {
    throw new Error("The API address is missing from this build.");
  }

  return "http://127.0.0.1:4000";
}

export async function apiFetch<T>(
  pathOrUrl: string,
  options?: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    requestId?: string;
    idempotencyKey?: string;
    skipAuthRefresh?: boolean;
    timeoutMs?: number;
    priority?: boolean;
    /** The person opened this and is waiting: ahead of background reads, behind mutations. */
    opened?: boolean;
    /** Skips the one-at-a-time cloud queue. Only for a message the user just sent. */
    urgent?: boolean;
  }
) {
  if (isExplicitOfflineMode()) {
    options?.signal?.throwIfAborted();
    return routeOfflineRequest<T>(
      pathOrUrl,
      (options?.method ?? "GET").toUpperCase(),
      options?.body
    );
  }
  return apiCloudFetch<T>(pathOrUrl, options);
}

export async function apiCloudFetch<T>(
  pathOrUrl: string,
  options?: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    requestId?: string;
    idempotencyKey?: string;
    skipAuthRefresh?: boolean;
    timeoutMs?: number;
    priority?: boolean;
    /** The person opened this and is waiting: ahead of background reads, behind mutations. */
    opened?: boolean;
    /** Skips the one-at-a-time cloud queue. Only for a message the user just sent. */
    urgent?: boolean;
    /**
     * Accepts a server-sent-event answer (readEventStream): each frame but the last goes here,
     * and the final `result` frame's body is what this resolves to. A JSON answer still works.
     */
    onEvent?: (event: ApiStreamEvent) => void;
  }
) {
  const base = readApiBaseUrl();
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${base}${pathOrUrl}`;
  const method = options?.method ?? "GET";
  if (
    changesSignedInAccount(pathOrUrl, method.toUpperCase()) &&
    typeof document !== "undefined" &&
    document.querySelector('meta[name="grogoni-native-channel"]')
  ) {
    // Best effort: a stale or missing chunk must not block signing in or out.
    await import("../device-messaging")
      .then(({ deviceMessagingAdapter }) => deviceMessagingAdapter.call("disconnect"))
      .catch(() => undefined);
  }
  const requestId = options?.requestId ?? createRequestId();
  const headers = {
    ...deviceSessionHeaders(),
    "x-request-id": requestId,
    ...(options?.idempotencyKey === undefined ? {} : { "idempotency-key": options.idempotencyKey }),
    ...(options?.body === undefined ? {} : { "content-type": "application/json" }),
    ...(options?.onEvent === undefined ? {} : { accept: "text/event-stream, application/json" }),
    ...options?.headers
  };
  const parse = (answer: Response) => parseApiResponse<T>(answer, options?.onEvent);

  const generationAtSend = readSessionGeneration();
  const accountEpochAtSend = readAccountEpoch();
  const response = await performFetch(url, method, headers, options);
  if (response.ok && changesSignedInAccount(pathOrUrl, method.toUpperCase())) advanceAccountEpoch();
  // Sent for an account this browser has since signed out of or switched away from: the 401 is
  // that account's answer, never a reason to refresh or retry as the account signed in now.
  if (response.status === 401 && readAccountEpoch() !== accountEpochAtSend) {
    return parse(response);
  }
  // Only a successful refresh advances the generation. Not sign-in or other entry points: their
  // list includes public reads such as /auth/oauth/providers, and a 200 from one of those would
  // make a real 401 skip its refresh (the app then fell through to Continue, a new account).
  if (
    response.status === 401 &&
    options?.skipAuthRefresh !== true &&
    !isAuthenticationEntryPoint(pathOrUrl)
  ) {
    const refreshed =
      readSessionGeneration() !== generationAtSend ||
      (await refreshAccountSession(base, options?.signal));
    if (refreshed && readAccountEpoch() === accountEpochAtSend) {
      const retried = await performFetch(url, method, headers, options);
      return parse(retried);
    }
  }
  return parse(response);
}

export async function refreshAccountSession(
  baseUrl = readApiBaseUrl(),
  signal?: AbortSignal
): Promise<boolean> {
  if (refreshInFlight !== null) return refreshInFlight;
  refreshInFlight = (async () => {
    const startedAt = performance.now();
    const { signal: timedSignal, cleanup } = withRequestTimeout(signal, defaultRequestTimeoutMs);
    try {
      const response = await fetch(`${baseUrl}${refreshPath}`, {
        method: "POST",
        credentials: "include",
        headers: { ...deviceSessionHeaders(), "x-request-id": createRequestId() },
        signal: timedSignal
      });
      recordApiRequest("POST", `${baseUrl}${refreshPath}`, startedAt, response.status);
      if (response.ok) advanceSessionGeneration();
      return response.ok;
    } catch {
      recordApiRequest("POST", `${baseUrl}${refreshPath}`, startedAt, "failed");
      return false;
    } finally {
      cleanup();
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export function isDefinitiveAuthenticationError(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status === 401 &&
    (error.code === "auth_required" ||
      error.code === "auth_session_expired" ||
      error.code === "auth_refresh_expired" ||
      error.code === "auth_refresh_revoked" ||
      error.code === "auth_refresh_reuse_detected" ||
      error.code === "auth_reauthentication_required")
  );
}

async function performFetch(
  url: string,
  method: string,
  headers: Record<string, string>,
  options?: {
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
    priority?: boolean;
    /** The person opened this and is waiting: ahead of background reads, behind mutations. */
    opened?: boolean;
    urgent?: boolean;
  }
): Promise<Response> {
  const run = () => performNetworkFetch(url, method, headers, options);
  // A message the user just sent must not wait behind the startup/refresh reads queued ahead of it
  // (measured live: ~11 s of a 15 s acknowledgement). At most one queued request is in flight, and
  // sends are serialized per conversation, so this adds one concurrent request, not a burst.
  return isSnapshotRequest(url) && !options?.urgent
    ? queueCloudRequest(
        run,
        method !== "GET" && method !== "HEAD"
          ? requestPriority.action
          : options?.opened
            ? requestPriority.opened
            : options?.priority
              ? requestPriority.fresh
              : requestPriority.background,
        options?.signal
      )
    : run();
}

async function performNetworkFetch(
  url: string,
  method: string,
  headers: Record<string, string>,
  options?: { body?: unknown; signal?: AbortSignal; timeoutMs?: number; priority?: boolean }
): Promise<Response> {
  const startedAt = performance.now();
  const { signal: timedSignal, cleanup } = withRequestTimeout(
    options?.signal,
    options?.timeoutMs ?? defaultRequestTimeoutMs
  );

  try {
    const response = await fetch(url, {
      method,
      credentials: "include",
      signal: timedSignal,
      headers,
      ...(options?.body === undefined ? {} : { body: JSON.stringify(options.body) })
    });
    recordApiRequest(method, url, startedAt, response.status);
    return response;
  } catch (error) {
    recordApiRequest(method, url, startedAt, "failed");
    throw error;
  } finally {
    cleanup();
  }
}

/** A frame of a streamed answer: `type` names it; `result` frames carry the answer's `body`. */
export interface ApiStreamEvent {
  type: string;
  [field: string]: unknown;
}

/** How long a streamed answer may stay silent (the server sends a heartbeat every 10 s). */
export const apiStreamIdleMs = 30_000;

/**
 * Reads a server-sent-event answer: `data:` frames are JSON events. Every frame goes to `onEvent`
 * until the `result` frame, whose `body` is returned. A stream that ends or goes silent without
 * one fails like a dropped connection (a plain Error, not an ApiRequestError), so callers retry it
 * the way they retry a lost answer.
 */
export async function readEventStream<T>(
  response: Response,
  onEvent: (event: ApiStreamEvent) => void,
  idleMs = apiStreamIdleMs
): Promise<T> {
  if (!response.body) throw new Error("The answer ended before it was complete.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  for (;;) {
    let idle: ReturnType<typeof setTimeout> | undefined;
    const chunk = await Promise.race([
      reader.read(),
      new Promise<"idle">((resolve) => (idle = setTimeout(() => resolve("idle"), idleMs)))
    ]).finally(() => clearTimeout(idle));
    if (chunk === "idle") {
      void reader.cancel().catch(() => {});
      throw new Error("The answer stopped arriving.");
    }
    if (chunk.done) throw new Error("The answer ended before it was complete.");
    buffered += decoder.decode(chunk.value, { stream: true });
    let end: number;
    while ((end = buffered.indexOf("\n\n")) !== -1) {
      const frame = buffered.slice(0, end);
      buffered = buffered.slice(end + 2);
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        let event: ApiStreamEvent;
        try {
          event = JSON.parse(line.slice(6)) as ApiStreamEvent;
        } catch {
          continue;
        }
        if (event.type === "result") {
          void reader.cancel().catch(() => {});
          return event.body as T;
        }
        onEvent(event);
      }
    }
  }
}

async function parseApiResponse<T>(
  response: Response,
  onEvent?: (event: ApiStreamEvent) => void
): Promise<T> {
  if (!response.ok) {
    const payload = (await response
      .clone()
      .json()
      .catch(() => null)) as { code?: unknown; recoverable?: unknown } | null;
    throw new ApiRequestError(response.status, await getResponseErrorMessage(response), {
      code: typeof payload?.code === "string" ? payload.code : null,
      recoverable: payload?.recoverable === true
    });
  }
  if (onEvent && (response.headers.get("content-type") ?? "").startsWith("text/event-stream"))
    return readEventStream<T>(response, onEvent);
  return (await response.json()) as T;
}

function requestPathname(pathOrUrl: string): string | null {
  try {
    return pathOrUrl.startsWith("http") ? new URL(pathOrUrl).pathname : pathOrUrl.split("?")[0]!;
  } catch {
    return null;
  }
}

function isAuthenticationEntryPoint(pathOrUrl: string): boolean {
  try {
    const pathname = pathOrUrl.startsWith("http") ? new URL(pathOrUrl).pathname : pathOrUrl;
    return (
      pathname === refreshPath ||
      pathname === "/auth/continue" ||
      pathname === "/auth/device/recover" ||
      pathname.startsWith("/auth/signup/") ||
      pathname.startsWith("/auth/login/") ||
      pathname.startsWith("/auth/recovery/") ||
      pathname === "/auth/mfa/challenge" ||
      pathname === "/auth/mfa/verify" ||
      pathname.startsWith("/auth/pin/") ||
      pathname === "/auth/password/verify" ||
      pathname.startsWith("/auth/otp/") ||
      pathname.startsWith("/auth/passkeys/login/") ||
      pathname.startsWith("/auth/oauth/")
    );
  } catch {
    return false;
  }
}

function deviceSessionHeaders(): Record<string, string> {
  const browserNavigator = typeof navigator === "undefined" ? undefined : navigator;
  const platform =
    (browserNavigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined)
      ?.userAgentData?.platform ||
    browserNavigator?.platform ||
    "unknown";
  return {
    "x-grogoni-device-id": readStableDeviceId(),
    "x-grogoni-device-name": `${platform} device`,
    "x-grogoni-platform": platform,
    "x-grogoni-client": isInstalledAppDisplay() ? "pwa" : "web"
  };
}

export function readStableDeviceId(): string {
  try {
    const stored = localStorage.getItem(deviceIdStorageKey)?.trim();
    if (stored) return stored;
    const created = createRequestId();
    localStorage.setItem(deviceIdStorageKey, created);
    return created;
  } catch {
    return "ephemeral-device";
  }
}

function createRequestId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `request-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
