/**
 * Tells an already-open Grogoni tab (or installed web app) that a different build is deployed, and
 * moves it onto that build when the person taps Refresh (apps/web/src/WebUpdateNotice.tsx).
 *
 * Vercel serves index.html and build-meta.json with `max-age=0, must-revalidate`, and the service
 * worker fetches navigations from the network, so a reload is all it takes for a tab to pick up a
 * deployment. What was missing is that nothing told an open tab to reload: a phone that keeps
 * Grogoni open for days kept running the old build. See docs/architecture/frontend-deployment-recovery.md.
 */
import { activateOfflineShell } from "./offline-shell";
import { hasOfflineModeSetting } from "./offline-runtime";
import { fetchDeployedBuildMeta } from "./lazy-module-recovery";
import { reloadWhenSafe, type SafeReload } from "./reload-guard";

const commitShaPattern = /^[a-f0-9]{40}$/u;

/** How often a visible tab asks whether the deployment changed. Cheap: one tiny no-store JSON. */
export const updateCheckIntervalMs = 10 * 60 * 1000;

/**
 * Offered only between two real deployment commits that differ. Local and test builds
 * ("local", "test") and a malformed or missing build-meta.json never prompt. "Different", not
 * "newer": after a rollback the deployed build is the one to run, so it is offered too.
 */
export function isDifferentBuildDeployed(clientBuildId: string, serverBuildId: unknown): boolean {
  return (
    typeof serverBuildId === "string" &&
    commitShaPattern.test(clientBuildId) &&
    commitShaPattern.test(serverBuildId) &&
    clientBuildId !== serverBuildId
  );
}

export type WebUpdateCheck =
  | { status: "update"; buildId: string }
  /** This tab runs the deployed build: any earlier offer is withdrawn (e.g. after a rollback). */
  | { status: "current" }
  /** Not checked or no usable answer (offline, offline mode, failed fetch): change nothing. */
  | { status: "unknown" };

export interface WebUpdateEnvironment {
  clientBuildId: string;
  fetchServerBuildId: () => Promise<string | null>;
  isOnline: () => boolean;
  /** Offline mode deliberately runs its saved build; it is never told to update. */
  offlineModeChosen: () => boolean;
}

export function browserWebUpdateEnvironment(): WebUpdateEnvironment {
  return {
    clientBuildId: __GIT_COMMIT_SHA__,
    fetchServerBuildId: async () => (await fetchDeployedBuildMeta())?.buildId ?? null,
    isOnline: () => navigator.onLine,
    offlineModeChosen: hasOfflineModeSetting
  };
}

/** Asks whether the deployment differs from this tab's build. Never throws. */
export async function checkForWebUpdate(
  environment: WebUpdateEnvironment
): Promise<WebUpdateCheck> {
  if (!environment.isOnline() || environment.offlineModeChosen()) return { status: "unknown" };
  try {
    const serverBuildId = await environment.fetchServerBuildId();
    if (serverBuildId === environment.clientBuildId) return { status: "current" };
    return isDifferentBuildDeployed(environment.clientBuildId, serverBuildId)
      ? { status: "update", buildId: serverBuildId as string }
      : { status: "unknown" };
  } catch {
    // A failed check is retried on the next focus or interval; it never interrupts the app.
    return { status: "unknown" };
  }
}

/** Where the update prompt is pointless: the Android app serves its own signed build, and
 * development builds have no deployment to move to. */
export function webUpdatesApply(): boolean {
  return (
    import.meta.env.PROD && document.querySelector('meta[name="grogoni-native-channel"]') === null
  );
}

export interface ApplyWebUpdateEnvironment {
  isOnline: () => boolean;
  offlineModeChosen: () => boolean;
  /** True when the deployment answers now: navigator.onLine is also true behind a dead link. */
  deploymentReachable: () => Promise<boolean>;
  clearOfflineShell: () => Promise<void>;
  /** Reloads once no voice call holds reloads, saving drafts first (reload-guard.ts). */
  reloadWhenSafe: (reload: SafeReload) => void;
  reload: () => void;
  log: (event: string, fields: Record<string, unknown>) => void;
}

export function browserApplyWebUpdateEnvironment(): ApplyWebUpdateEnvironment {
  return {
    isOnline: () => navigator.onLine,
    offlineModeChosen: hasOfflineModeSetting,
    deploymentReachable: async () => {
      try {
        return (await fetchDeployedBuildMeta()) !== null;
      } catch {
        return false;
      }
    },
    clearOfflineShell: () => activateOfflineShell(false),
    reloadWhenSafe,
    reload: () => window.location.reload(),
    log: (event, fields) => console.info(JSON.stringify({ event, ...fields }))
  };
}

/**
 * Moves this tab onto the deployed build. Refuses ("unavailable") while offline, in offline mode,
 * or when the deployment does not answer, where a reload could not load the deployed build and
 * might lose the running app.
 */
export async function applyWebUpdate(
  fromBuildId: string,
  toBuildId: string,
  environment: ApplyWebUpdateEnvironment = browserApplyWebUpdateEnvironment()
): Promise<"reloading" | "unavailable"> {
  const usable = () => environment.isOnline() && !environment.offlineModeChosen();
  if (!usable() || !(await environment.deploymentReachable())) return "unavailable";
  // Outside offline mode, a leftover offline-shell marker would answer the reload with the saved
  // old build even online, and the notice would come straight back.
  try {
    await environment.clearOfflineShell();
  } catch {
    // Best effort: the reload still runs.
  }
  environment.reloadWhenSafe(() => {
    // A call that started meanwhile may have ended offline or in offline mode: do not reload then.
    // Declining lets a reload queued before this one (a service worker update) run instead.
    if (!usable()) return false;
    // Logged when the reload really happens; the next load's startup check confirms the build.
    environment.log("frontend.update_applied", { buildId: fromBuildId, serverBuildId: toBuildId });
    environment.reload();
  });
  return "reloading";
}
