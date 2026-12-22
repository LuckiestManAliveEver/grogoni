/**
 * Centralized recovery for lazy/dynamic-imported UI after a frontend deployment replaces the
 * assets an already-open tab is still running against (see docs/architecture/
 * frontend-deployment-recovery.md). Every `lazy()` import in the app - Account and Agent
 * Settings included - is expected to route through `loadLazyModuleWithRecovery` instead of
 * calling `import()` directly, and every lazy `<Suspense>` boundary is wrapped in
 * `LazyModuleErrorBoundary`, so recovery logic lives in exactly one place.
 */

import { hasOfflineModeSetting } from "./offline-runtime";
import {
  isReloadHeld,
  registerPreReloadFlush,
  reloadWhenSafe,
  runPreReloadFlushes,
  type SafeReload
} from "./reload-guard";

const recoveryKeyPrefix = "grogoni.lazy-module-recovery.v1";
const deploymentRecoveryMarkerKey = "grogoni.deployment-recovery.v1";
const deploymentRecoveryMarkerTtlMs = 5 * 60 * 1000;

export const agentProfileModuleKeys = {
  surface: "agent-profile",
  identitySecurityPanel: "identity-security-panel",
  aiProvidersPanel: "ai-providers-panel",
  androidSmsGatewayCard: "android-sms-gateway-card"
} as const;

/** Lazy panels and cards of the owner app (apps/web/src/grogoni-application-shared.ts). */
export const ownerModuleKeys = {
  preparingSendsTake: "preparing-sends-take",
  inventoryTaskCard: "inventory-task-card",
  productCaptureItemsCard: "product-capture-items-card",
  productManagementCard: "product-management-card",
  supplierManagementCard: "supplier-management-card",
  customerManagementCard: "customer-management-card",
  invoiceManagementCard: "invoice-management-card",
  paymentManagementCard: "payment-management-card",
  importManagementCard: "import-management-card",
  logisticsManagementCard: "logistics-management-card",
  statusBroadcastCard: "status-broadcast-card",
  unifiedCartSummary: "unified-cart-summary",
  fulfilmentSplitCard: "fulfilment-split-card",
  accountRestorationPanel: "account-restoration-panel",
  smsHandoffDialog: "sms-handoff-dialog",
  phoneFirstAuthentication: "phone-first-authentication",
  phoneSignup: "phone-signup",
  phoneTools: "phone-tools",
  businessSetupPanel: "business-setup-panel",
  recipientPicker: "recipient-picker",
  productCapturePanel: "product-capture-panel",
  accountBackendControls: "account-backend-controls"
} as const;

/** Lazy panels inside the owner app's workspace drawer. */
export const workspaceModuleKeys = {
  ownerWorkspace: "owner-workspace",
  shopHub: "shop-hub",
  agentJobs: "agent-jobs",
  catalogue: "workspace-catalogue",
  homeMarketplace: "home-marketplace",
  phoneContacts: "phone-contacts",
  connectionRequests: "connection-requests",
  supplierSurface: "workspace-suppliers",
  posTerminal: "workspace-pos",
  importSurface: "workspace-imports",
  logisticsSurface: "workspace-logistics",
  complianceSurface: "workspace-compliance",
  betaSurface: "workspace-beta",
  launchSurface: "workspace-launch",
  buyerPay: "buyer-pay",
  customerOrder: "customer-order-card"
} as const;

/** Other top-level lazy routes (apps/web/src/AppRouter.tsx) that share this same mechanism. */
export const appRouteModuleKeys = {
  ownerApp: "owner-app",
  publicStorefront: "public-storefront",
  termsOfService: "terms-of-service",
  privacyPolicy: "privacy-policy",
  accountDeletion: "account-deletion",
  deviceMessaging: "device-messaging-page",
  publicPay: "public-pay",
  publicShopPage: "public-shop-page",
  liveHostFeed: "live-host-feed",
  market: "market",
  marketEngine: "market-engine"
} as const;

export interface BuildMeta {
  buildId: string;
}

export interface LazyModuleRecoveryEnvironment {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  reload: () => void;
  /** Defaults to the client's compiled-in build id (`__GIT_COMMIT_SHA__`). Overridable for tests. */
  buildId?: string;
  /** Defaults to `navigator.onLine`. A chunk fetch failing while offline is not a stale build. */
  isOnline?: () => boolean;
  /** Defaults to `Date.now`. */
  now?: () => number;
  /** Defaults to a console.info structured JSON line. Never receives auth/session data. */
  log?: (event: string, fields: Record<string, unknown>) => void;
  /** Defaults to fetching /build-meta.json with `cache: "no-store"`. */
  fetchBuildMeta?: () => Promise<BuildMeta | null>;
  /**
   * Defaults to the reload guard (apps/web/src/reload-guard.ts): runs `reload` now, or once a
   * voice call that holds reloads has ended. Pre-reload flushes run at that moment either way.
   */
  reloadWhenSafe?: (reload: SafeReload, superseded?: () => void) => void;
  /** Defaults to the reload guard's `isReloadHeld`. True means a reload would wait for a call. */
  isReloadHeld?: () => boolean;
  /**
   * Defaults to `hasOfflineModeSetting`. A reload that waited for a call is dropped if the person
   * chose offline mode meanwhile: it would land on the saved old build, not the deployed one.
   */
  offlineModeChosen?: () => boolean;
}

/** What a recovery reload did: ran now, or is queued until the voice call ends. */
export type RecoveryReloadTiming = "now" | "after_call";

interface ResolvedEnvironment {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  reload: () => void;
  buildId: string;
  isOnline: () => boolean;
  now: () => number;
  log: (event: string, fields: Record<string, unknown>) => void;
  fetchBuildMeta: () => Promise<BuildMeta | null>;
  reloadWhenSafe: (reload: SafeReload, superseded?: () => void) => void;
  isReloadHeld: () => boolean;
  offlineModeChosen: () => boolean;
}

interface DeploymentRecoveryMarker {
  buildId: string;
  attempts: number;
  firstAttemptAt: number;
}

/** One function per page, so `reloadsIssued` can tell this page's recovery reload apart. */
const browserReload = () => window.location.reload();

function browserRecoveryEnvironment(): LazyModuleRecoveryEnvironment {
  return {
    storage: window.sessionStorage,
    reload: browserReload
  };
}

/**
 * When each page (keyed by its `reload`) issued its recovery reload. Navigation is not instant: a
 * chunk that fails in the moments before the page goes (a failed call's panel rendering once
 * more, say) is part of the same recovery, not proof that it failed. Only for those moments: a
 * reload that never happened (the person pressed Stop or Back, or the page came back from the
 * back-forward cache) must not switch automatic recovery off for the rest of the page's life.
 */
const reloadsIssued = new WeakMap<() => void, number>();
const reloadUnderwayMs = 30 * 1000;

function recoveryReloadUnderway(env: ResolvedEnvironment): boolean {
  const issuedAt = reloadsIssued.get(env.reload);
  if (issuedAt === undefined) return false;
  const age = env.now() - issuedAt;
  return age >= 0 && age < reloadUnderwayMs;
}

function resolveEnvironment(environment: LazyModuleRecoveryEnvironment): ResolvedEnvironment {
  return {
    storage: environment.storage,
    reload: environment.reload,
    buildId: environment.buildId ?? __GIT_COMMIT_SHA__,
    isOnline: environment.isOnline ?? defaultIsOnline,
    now: environment.now ?? (() => Date.now()),
    log: environment.log ?? defaultLog,
    fetchBuildMeta: environment.fetchBuildMeta ?? fetchDeployedBuildMeta,
    reloadWhenSafe: environment.reloadWhenSafe ?? reloadWhenSafe,
    isReloadHeld: environment.isReloadHeld ?? isReloadHeld,
    offlineModeChosen: environment.offlineModeChosen ?? hasOfflineModeSetting
  };
}

function defaultIsOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function defaultLog(event: string, fields: Record<string, unknown>): void {
  console.info(JSON.stringify({ event, ...fields }));
}

/** The deployed build's identity, read past every HTTP and service-worker cache. */
export async function fetchDeployedBuildMeta(): Promise<BuildMeta | null> {
  const response = await fetch("/build-meta.json", { cache: "no-store" });
  if (!response.ok) return null;
  const data: unknown = await response.json();
  const buildId =
    typeof data === "object" && data !== null && "buildId" in data
      ? (data as { buildId: unknown }).buildId
      : undefined;
  return typeof buildId === "string" ? { buildId } : null;
}

function safeRoute(): string {
  try {
    return typeof window === "undefined" ? "unknown" : window.location.pathname;
  } catch {
    return "unknown";
  }
}

function recoveryKey(moduleKey: string): string {
  return `${recoveryKeyPrefix}.${moduleKey}`;
}

/**
 * Recognizes the chunk-load failure signatures thrown by supported browsers/bundlers when a
 * dynamically-imported module (or its own CSS) 404s - the signature a stale, already-open tab
 * hits after a new deployment has replaced its hashed asset filenames.
 */
export function isLazyModuleLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "ChunkLoadError" ||
    /(?:failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w.-]+ failed|loading css chunk [\w.-]+ failed|networkerror when attempting to fetch resource)/iu.test(
      error.message
    )
  );
}

export function hasPendingLazyModuleRecovery(
  moduleKey: string,
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): boolean {
  return environment.storage.getItem(recoveryKey(moduleKey)) !== null;
}

function readMarker(environment: ResolvedEnvironment): DeploymentRecoveryMarker | null {
  const raw = environment.storage.getItem(deploymentRecoveryMarkerKey);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DeploymentRecoveryMarker>;
    if (
      typeof parsed.buildId !== "string" ||
      typeof parsed.attempts !== "number" ||
      typeof parsed.firstAttemptAt !== "number"
    ) {
      return null;
    }
    return {
      buildId: parsed.buildId,
      attempts: parsed.attempts,
      firstAttemptAt: parsed.firstAttemptAt
    };
  } catch {
    return null;
  }
}

function writeMarker(environment: ResolvedEnvironment, marker: DeploymentRecoveryMarker): void {
  environment.storage.setItem(deploymentRecoveryMarkerKey, JSON.stringify(marker));
}

function clearMarker(environment: ResolvedEnvironment): void {
  environment.storage.removeItem(deploymentRecoveryMarkerKey);
}

type RecoveryDecision =
  | { action: "reload" }
  | { action: "give_up"; category: "offline" | "loop_guard" | "component_exception" };

/** The marker for this build that is still inside its loop-guard window, if any. */
function liveMarkerForThisBuild(environment: ResolvedEnvironment): DeploymentRecoveryMarker | null {
  const marker = readMarker(environment);
  if (marker === null || marker.buildId !== environment.buildId) return null;
  const age = environment.now() - marker.firstAttemptAt;
  // A clock set back makes the age negative: treat that as expired, not as a window that would
  // block recovery until the clock caught up.
  const expired = age < 0 || age > deploymentRecoveryMarkerTtlMs;
  return expired ? null : marker;
}

function decideRecovery(error: unknown, environment: ResolvedEnvironment): RecoveryDecision {
  if (!isLazyModuleLoadError(error)) return { action: "give_up", category: "component_exception" };
  if (!environment.isOnline()) return { action: "give_up", category: "offline" };
  const marker = liveMarkerForThisBuild(environment);
  return marker !== null && marker.attempts >= 1
    ? { action: "give_up", category: "loop_guard" }
    : { action: "reload" };
}

/**
 * Runs the automatic recovery reload through the reload guard, so a voice call is never cut off:
 * mid-call, the reload waits until the call ends. The loop-guard marker and the reopen-this-panel
 * key are written when the reload actually happens, not when the chunk failed. Written early, a
 * long call would age the marker past its window and the reloaded page could loop; and a reload
 * that never happens (the device went offline during the call) would leave a reopen key behind.
 */
function scheduleRecoveryReload(
  env: ResolvedEnvironment,
  moduleKey: string,
  route: string
): RecoveryReloadTiming {
  const timing: RecoveryReloadTiming = env.isReloadHeld() ? "after_call" : "now";
  if (timing === "after_call") {
    env.log("frontend.recovery_deferred", {
      component: moduleKey,
      route,
      buildId: env.buildId,
      reason: "voice_call"
    });
  }
  env.reloadWhenSafe(
    () => {
      if (!env.isOnline() || env.offlineModeChosen()) {
        // Reloading offline (or into offline mode's saved build) would not reach the new build.
        // Declining lets a reload queued earlier run instead; the panel's boundary offers its
        // button again, and the next chunk failure online starts recovery afresh.
        env.log("frontend.recovery_failed", {
          component: moduleKey,
          route,
          buildId: env.buildId,
          reason: "offline_when_due"
        });
        return false;
      }
      // A live marker means this page already reloaded once for this build; count this attempt.
      // An expired one starts a fresh window, or a genuinely broken build would reload forever.
      const marker = liveMarkerForThisBuild(env);
      const attempts = marker === null ? 1 : marker.attempts + 1;
      const firstAttemptAt = marker === null ? env.now() : marker.firstAttemptAt;
      try {
        writeMarker(env, { buildId: env.buildId, attempts, firstAttemptAt });
        env.storage.setItem(recoveryKey(moduleKey), "pending");
      } catch {
        // Storage full or blocked: without the marker the loop guard cannot work, so an automatic
        // reload could repeat. Decline; the boundary's manual reload still works.
        env.log("frontend.recovery_failed", {
          component: moduleKey,
          route,
          buildId: env.buildId,
          reason: "storage"
        });
        return false;
      }
      env.log("frontend.recovery_started", {
        component: moduleKey,
        route,
        buildId: env.buildId,
        attempt: attempts,
        ...(timing === "after_call" ? { deferredFor: "voice_call" } : {})
      });
      reloadsIssued.set(env.reload, env.now());
      env.reload();
    },
    () => {
      // A newer reload (a service worker update, Refresh, a tap) went ahead instead. It loads the
      // deployed build just the same, so this recovery's work is done; only the panel to reopen
      // still has to be noted. No loop-guard marker: this page made no automatic recovery reload.
      try {
        env.storage.setItem(recoveryKey(moduleKey), "pending");
      } catch {
        // Best effort: the panel just does not reopen by itself.
      }
      env.log("frontend.recovery_superseded", {
        component: moduleKey,
        route,
        buildId: env.buildId
      });
    }
  );
  return timing;
}

// The pre-reload flush hooks live with the reload guard, which runs them at the moment of every
// app-initiated reload. Re-exported so existing callers keep one import for recovery concerns.
export { registerPreReloadFlush, runPreReloadFlushes };

export function logDeploymentRecoveryEvent(
  event: string,
  fields: Record<string, unknown>,
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): void {
  resolveEnvironment(environment).log(event, fields);
}

export function currentDeploymentBuildId(
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): string {
  return resolveEnvironment(environment).buildId;
}

/**
 * Wraps a lazy `import()` (or a module-warming promise, e.g. `initialIdentitySecurityPanelModule`) with
 * deployment-safe recovery. On a confirmed stale-build chunk failure, while online, and only once
 * per build transition, this flushes recoverable state, marks the panel to reopen after reload,
 * and performs exactly one `reload()`, after the voice call if one is in progress - see
 * docs/architecture/frontend-deployment-recovery.md.
 */
export async function loadLazyModuleWithRecovery<T>(
  moduleKey: string,
  load: () => Promise<T>,
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): Promise<T> {
  const env = resolveEnvironment(environment);
  try {
    const module = await load();
    env.storage.removeItem(recoveryKey(moduleKey));
    return module;
  } catch (error) {
    const route = safeRoute();
    if (recoveryReloadUnderway(env) && isLazyModuleLoadError(error)) {
      env.log("frontend.chunk_load_failed", {
        component: moduleKey,
        route,
        buildId: env.buildId,
        category: "reload_in_progress"
      });
      throw error;
    }
    const decision = decideRecovery(error, env);

    if (decision.action === "reload") {
      env.log("frontend.chunk_load_failed", {
        component: moduleKey,
        route,
        buildId: env.buildId,
        category: "stale_build_suspected"
      });
      env.log("frontend.stale_build_detected", {
        component: moduleKey,
        route,
        buildId: env.buildId
      });
      scheduleRecoveryReload(env, moduleKey, route);
    } else {
      env.log("frontend.chunk_load_failed", {
        component: moduleKey,
        route,
        buildId: env.buildId,
        category: decision.category
      });
      if (decision.category === "loop_guard") {
        const issuedAt = reloadsIssued.get(env.reload);
        env.log("frontend.recovery_failed", {
          component: moduleKey,
          route,
          buildId: env.buildId,
          reason: "loop_guard",
          // Set when this page issued a recovery reload that has not (yet) navigated away: a
          // reading from a slow navigation, or a reload the person cancelled, not a broken build.
          ...(issuedAt === undefined ? {} : { msSinceRecoveryReload: env.now() - issuedAt })
        });
      }
    }

    throw error;
  }
}

/** A user-initiated retry (the boundary's "Reload and try again" button). Always performs one
 * more reload, resetting the automatic loop guard, since an explicit click is not a loop. During a
 * voice call it waits until the call ends, like every other app-initiated reload; the returned
 * timing lets the button say so. */
export function retryLazyModuleLoad(
  moduleKey: string,
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): RecoveryReloadTiming {
  const env = resolveEnvironment(environment);
  const route = safeRoute();
  const timing: RecoveryReloadTiming = env.isReloadHeld() ? "after_call" : "now";
  if (timing === "after_call") {
    env.log("frontend.recovery_deferred", {
      component: moduleKey,
      route,
      buildId: env.buildId,
      reason: "voice_call",
      trigger: "manual"
    });
  }
  env.reloadWhenSafe(() => {
    // An explicit tap always reloads, even if storage refuses (a manual reload is never a loop).
    try {
      env.storage.removeItem(recoveryKey(moduleKey));
      clearMarker(env);
    } catch {
      // Best effort.
    }
    env.log("frontend.recovery_started", {
      component: moduleKey,
      route,
      buildId: env.buildId,
      attempt: 1,
      trigger: "manual",
      ...(timing === "after_call" ? { deferredFor: "voice_call" } : {})
    });
    env.reload();
  });
  return timing;
}

/** Call once at app boot (see apps/web/src/main.tsx). If a prior automatic recovery reload landed
 * on a different build than the one that failed, recovery worked - log it and clear the marker.
 * If it's still the same build, leave the marker so a repeat failure trips the loop guard. */
export function consumeDeploymentRecoveryOutcome(
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): void {
  const env = resolveEnvironment(environment);
  const marker = readMarker(env);
  if (marker === null) return;
  if (marker.buildId !== env.buildId) {
    env.log("frontend.recovery_completed", {
      buildId: env.buildId,
      previousBuildId: marker.buildId,
      attempts: marker.attempts
    });
    clearMarker(env);
  }
}

/** Call once at app boot. Best-effort, no polling: compares the compiled-in build id against the
 * server's current build-meta.json (fetched with `cache: "no-store"` to bypass HTTP/SW caching).
 * Only used for observability - it never forces a reload on its own. */
export async function checkForStaleBuildAtStartup(
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): Promise<void> {
  const env = resolveEnvironment(environment);
  if (!env.isOnline()) return;
  try {
    const meta = await env.fetchBuildMeta();
    if (meta !== null && meta.buildId !== env.buildId) {
      env.log("frontend.stale_build_detected", {
        buildId: env.buildId,
        serverBuildId: meta.buildId,
        route: safeRoute(),
        trigger: "startup"
      });
    }
  } catch {
    // Best-effort only; a startup connectivity hiccup must never block app boot.
  }
}

/** Convenience for apps/web/src/main.tsx: runs the outcome check then the startup staleness check. */
export function runDeploymentRecoveryStartupChecks(
  environment: LazyModuleRecoveryEnvironment = browserRecoveryEnvironment()
): void {
  consumeDeploymentRecoveryOutcome(environment);
  void checkForStaleBuildAtStartup(environment);
}
