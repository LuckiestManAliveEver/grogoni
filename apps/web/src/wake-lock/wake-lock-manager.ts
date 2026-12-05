/**
 * One screen wake lock for the whole app (docs/frontend/screen-wake-lock.md).
 *
 * Features hold a claim (`hold("voice-call")`) instead of requesting locks themselves, so there is
 * never more than one request in flight, one sentinel, or one set of lifecycle listeners. The
 * lock is wanted only while every condition holds:
 *
 *   preference on  &&  signed in  &&  page visible  &&  at least one claim
 *
 * The backend is chosen once per page: the installed Android app keeps the screen on with
 * FLAG_KEEP_SCREEN_ON through the native channel (Android WebView has no Screen Wake Lock API);
 * every browser and installed PWA uses `navigator.wakeLock.request("screen")`. Neither can stop
 * someone locking their phone with the power button, and both end the moment Grogoni leaves the
 * foreground.
 *
 * No retry timers. A refused request (battery saver, OS policy, a browser without support) is
 * tried again only on a lifecycle signal - the page shown again, focus, resume, or a genuine
 * user interaction - and never more often than the backoff allows.
 */

export type WakeLockFeature =
  | "app-foreground"
  | "messaging"
  | "agent-conversation"
  | "voice-call"
  | "agent-task"
  | "camera-ocr"
  | "inventory"
  | "financial-transaction"
  | "marketplace"
  | "business-dashboard"
  | "onboarding";

export type WakeLockStatus =
  /** The preference is off. */
  | "disabled"
  /** Not wanted right now: hidden, signed out, or nothing holds a claim. */
  | "idle"
  | "acquiring"
  | "active"
  /** The browser or OS refused (battery saver, policy). Retried on the next lifecycle signal. */
  | "blocked"
  /** No way to keep the screen on here. Never retried. */
  | "unsupported";

export type WakeLockBackend = "native" | "web" | "none";

export interface WakeLockSnapshot {
  status: WakeLockStatus;
  backend: WakeLockBackend;
  enabled: boolean;
  authenticated: boolean;
  visible: boolean;
  holders: readonly WakeLockFeature[];
}

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
  removeEventListener(type: "release", listener: () => void): void;
}

export interface NativeScreenWake {
  setKeepScreenOn(keepOn: boolean): Promise<void>;
}

type EventHost = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export interface WakeLockEnvironment {
  document: EventHost & { readonly visibilityState: DocumentVisibilityState };
  window: EventHost;
  /** `navigator.wakeLock.request("screen")`, or undefined where the API does not exist. */
  requestScreenLock?: (() => Promise<WakeLockSentinelLike>) | undefined;
  /** The Android host's FLAG_KEEP_SCREEN_ON channel, or null outside the installed app. */
  native?: NativeScreenWake | null | undefined;
  now?: (() => number) | undefined;
}

/** First retry after a refusal waits this long; each further refusal doubles it. */
export const retryBaseMs = 5_000;
export const retryMaxMs = 5 * 60_000;
/** A lock the system drops this many times in one foreground stretch is left until next time. */
export const maxSystemReleasesPerForeground = 3;

const lifecycleRetryEvents = ["focus", "pageshow", "resume"] as const;
const interactionEvents = ["pointerdown", "keydown"] as const;

export class WakeLockManager {
  private readonly env: WakeLockEnvironment;
  private readonly now: () => number;
  private readonly holders = new Map<symbol, WakeLockFeature>();
  private readonly listeners = new Set<() => void>();
  private enabled = true;
  private authenticated = false;
  private pageHidden = false;
  private started = false;
  private disposed = false;

  private backend: WakeLockBackend;
  private sentinel: WakeLockSentinelLike | null = null;
  private pending: Promise<void> | null = null;
  private refused = false;
  private unsupported = false;
  private failures = 0;
  private lastFailureAt = Number.NEGATIVE_INFINITY;
  private systemReleases = 0;

  // The Android host starts with the flag cleared, and clears it again on every page load.
  private nativeApplied = false;
  private nativeInFlight = false;
  private interactionListening = false;
  private snapshot: WakeLockSnapshot;

  constructor(env: WakeLockEnvironment) {
    this.env = env;
    this.now = env.now ?? Date.now;
    this.backend = env.native ? "native" : env.requestScreenLock ? "web" : "none";
    this.snapshot = this.buildSnapshot();
  }

  /** Claims the lock for a feature. The returned release is idempotent. */
  hold(feature: WakeLockFeature): () => void {
    const token = Symbol(feature);
    this.holders.set(token, feature);
    this.start();
    this.reconcile();
    return () => {
      if (!this.holders.delete(token)) return;
      this.reconcile();
    };
  }

  setAuthenticated(authenticated: boolean): void {
    if (this.authenticated === authenticated) return;
    this.authenticated = authenticated;
    this.start();
    this.reconcile();
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) this.resetRetry();
    this.reconcile();
  }

  getSnapshot = (): WakeLockSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Releases everything and removes every listener (tests, hot reload). */
  dispose(): void {
    if (this.disposed) return;
    this.holders.clear();
    this.reconcile();
    this.disposed = true;
    this.stopListening();
    this.listeners.clear();
  }

  private get visible(): boolean {
    return !this.pageHidden && this.env.document.visibilityState === "visible";
  }

  private get wanted(): boolean {
    return (
      !this.disposed && this.enabled && this.authenticated && this.visible && this.holders.size > 0
    );
  }

  private start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.env.document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.env.document.addEventListener("freeze", this.onHide);
    this.env.window.addEventListener("pagehide", this.onHide);
    for (const type of lifecycleRetryEvents) {
      const target = type === "resume" ? this.env.document : this.env.window;
      target.addEventListener(type, this.onShow);
    }
  }

  private stopListening(): void {
    if (!this.started) return;
    this.started = false;
    this.env.document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.env.document.removeEventListener("freeze", this.onHide);
    this.env.window.removeEventListener("pagehide", this.onHide);
    for (const type of lifecycleRetryEvents) {
      const target = type === "resume" ? this.env.document : this.env.window;
      target.removeEventListener(type, this.onShow);
    }
    this.listenForInteraction(false);
  }

  private readonly onVisibilityChange = () => {
    if (this.env.document.visibilityState === "visible") this.beginForeground();
    this.reconcile();
  };

  private readonly onHide = () => {
    this.pageHidden = true;
    this.reconcile();
  };

  private readonly onShow = () => {
    if (this.pageHidden) this.beginForeground();
    this.reconcile();
  };

  /** A new foreground stretch: battery saver may have been lifted while Grogoni was away. */
  private beginForeground(): void {
    this.pageHidden = false;
    this.systemReleases = 0;
    this.resetRetry();
  }

  private readonly onInteraction = () => {
    this.reconcile();
  };

  private resetRetry(): void {
    this.failures = 0;
    this.lastFailureAt = Number.NEGATIVE_INFINITY;
    this.refused = false;
  }

  private retryAllowed(): boolean {
    if (this.failures === 0) return true;
    const wait = Math.min(retryBaseMs * 2 ** (this.failures - 1), retryMaxMs);
    return this.now() - this.lastFailureAt >= wait;
  }

  private reconcile(): void {
    if (this.backend === "native") this.reconcileNative();
    else if (this.backend === "web") this.reconcileWeb();
    this.listenForInteraction(this.wanted && this.refused && this.backend === "web");
    this.publish();
  }

  private reconcileNative(): void {
    const native = this.env.native;
    if (!native || this.nativeInFlight) return;
    const target = this.wanted;
    if (this.nativeApplied === target) return;
    this.nativeInFlight = true;
    native.setKeepScreenOn(target).then(
      () => {
        this.nativeInFlight = false;
        this.nativeApplied = target;
        this.reconcile();
      },
      () => {
        // An older Android build without the channel method: fall back to the web API, if any.
        this.nativeInFlight = false;
        this.nativeApplied = false;
        this.backend = this.env.requestScreenLock ? "web" : "none";
        this.reconcile();
      }
    );
  }

  private reconcileWeb(): void {
    if (!this.wanted) {
      this.releaseSentinel();
      return;
    }
    if (this.sentinel !== null || this.pending !== null || this.unsupported) return;
    if (this.systemReleases >= maxSystemReleasesPerForeground) return;
    if (!this.retryAllowed()) return;
    const request = this.env.requestScreenLock;
    if (!request) return;

    this.pending = (async () => {
      try {
        // Deferred so a synchronous throw still lands after `pending` is assigned.
        const sentinel = await Promise.resolve().then(request);
        this.pending = null;
        this.resetRetry();
        if (!this.wanted || this.disposed) {
          // Wanted no longer (hidden, signed out, setting off) while the request was in flight.
          void sentinel.release().catch(() => undefined);
          return;
        }
        this.sentinel = sentinel;
        sentinel.addEventListener("release", this.onSentinelReleased);
      } catch (error) {
        this.pending = null;
        if (isPermanentFailure(error)) this.unsupported = true;
        else {
          this.refused = true;
          this.failures += 1;
          this.lastFailureAt = this.now();
        }
      }
      this.reconcile();
    })();
  }

  private readonly onSentinelReleased = () => {
    const sentinel = this.sentinel;
    if (sentinel === null) return;
    sentinel.removeEventListener("release", this.onSentinelReleased);
    this.sentinel = null;
    // Browsers drop the lock themselves when the page is hidden; that is expected. A drop while
    // still visible (battery saver switched on, OS policy) counts against this foreground stretch.
    if (this.visible) this.systemReleases += 1;
    this.reconcile();
  };

  private releaseSentinel(): void {
    const sentinel = this.sentinel;
    if (sentinel === null) return;
    this.sentinel = null;
    sentinel.removeEventListener("release", this.onSentinelReleased);
    if (!sentinel.released) void sentinel.release().catch(() => undefined);
  }

  private listenForInteraction(listen: boolean): void {
    if (listen === this.interactionListening) return;
    this.interactionListening = listen;
    for (const type of interactionEvents) {
      if (listen)
        this.env.window.addEventListener(type, this.onInteraction, {
          passive: true,
          capture: true
        });
      else this.env.window.removeEventListener(type, this.onInteraction, { capture: true });
    }
  }

  private status(): WakeLockStatus {
    if (!this.enabled) return "disabled";
    if (this.backend === "none" || (this.backend === "web" && this.unsupported))
      return "unsupported";
    if (!this.wanted) return "idle";
    if (this.backend === "native")
      return this.nativeApplied === true && !this.nativeInFlight ? "active" : "acquiring";
    if (this.sentinel !== null) return "active";
    if (this.pending !== null) return "acquiring";
    return this.refused || this.systemReleases >= maxSystemReleasesPerForeground
      ? "blocked"
      : "acquiring";
  }

  private buildSnapshot(): WakeLockSnapshot {
    return {
      status: this.status(),
      backend: this.backend,
      enabled: this.enabled,
      authenticated: this.authenticated,
      visible: this.visible,
      holders: [...new Set(this.holders.values())].sort()
    };
  }

  private publish(): void {
    const next = this.buildSnapshot();
    const previous = this.snapshot;
    if (
      previous.status === next.status &&
      previous.backend === next.backend &&
      previous.enabled === next.enabled &&
      previous.authenticated === next.authenticated &&
      previous.visible === next.visible &&
      previous.holders.join() === next.holders.join()
    )
      return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}

/** Errors that mean the API can never work on this page, so retrying would only waste battery. */
function isPermanentFailure(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "NotSupportedError" || name === "SecurityError" || name === "TypeError";
}

/** The real browser environment, choosing the native channel inside the Android app. */
export function browserWakeLockEnvironment(native: NativeScreenWake | null): WakeLockEnvironment {
  const wakeLock = (
    navigator as Navigator & {
      wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> };
    }
  ).wakeLock;
  return {
    document,
    window,
    native,
    requestScreenLock:
      wakeLock && typeof wakeLock.request === "function"
        ? () => wakeLock.request("screen")
        : undefined
  };
}
