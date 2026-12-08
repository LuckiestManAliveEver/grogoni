import { useEffect, useRef, useState } from "react";
import { offlineModeEvent } from "./offline-runtime";
import { isReloadHeld, onReloadHoldChange } from "./reload-guard";
import {
  applyWebUpdate,
  browserWebUpdateEnvironment,
  checkForWebUpdate,
  updateCheckIntervalMs,
  webUpdatesApply,
  type WebUpdateEnvironment
} from "./web-update";
import "./web-update-notice.css";

const laterKey = "grogoni.web-update-later.v1";
const message = "An updated version of Grogoni is ready.";
/** If the page is still here this long after Refresh, the reload did not happen: offer it again. */
const refreshRetryMs = 15_000;
/** The device's connectivity and offline-mode setting can change here or in another tab. */
const reachabilityEvents = ["online", "offline", "storage", offlineModeEvent];

function postponedInSession(buildId: string): boolean {
  try {
    return window.sessionStorage.getItem(laterKey) === buildId;
  } catch {
    return false;
  }
}

/**
 * "An updated version of Grogoni is ready" with a Refresh button, for anyone whose open tab or
 * installed web app runs a different build from the deployed one (apps/web/src/web-update.ts).
 * Hidden during a voice call, so it never covers call controls, and while offline or in offline
 * mode, where Refresh could not load the deployed build; it comes back when that ends.
 */
export function WebUpdateNotice(props: { environment?: WebUpdateEnvironment; enabled?: boolean }) {
  // Fixed for the life of the notice, so checks are not restarted by re-renders.
  const [environment] = useState(() => props.environment ?? browserWebUpdateEnvironment());
  const [enabled] = useState(() => props.enabled ?? webUpdatesApply());
  const [serverBuildId, setServerBuildId] = useState<string | null>(null);
  const [inCall, setInCall] = useState(isReloadHeld);
  const [reachable, setReachable] = useState(
    () => environment.isOnline() && !environment.offlineModeChosen()
  );
  const [refreshing, setRefreshing] = useState(false);
  // Later's choice for this page, kept even when sessionStorage cannot hold it.
  const postponedHere = useRef<string | null>(null);
  const reachableNow = () => environment.isOnline() && !environment.offlineModeChosen();

  useEffect(() => {
    // Re-read on subscribe: a call may have started between the first render and this effect.
    setInCall(isReloadHeld());
    return onReloadHoldChange(setInCall);
  }, []);

  useEffect(() => {
    // offlineModeEvent fires only in the tab that changed the setting; "storage" covers the others.
    const update = () => setReachable(environment.isOnline() && !environment.offlineModeChosen());
    update();
    for (const event of reachabilityEvents) window.addEventListener(event, update);
    return () => {
      for (const event of reachabilityEvents) window.removeEventListener(event, update);
    };
  }, [environment]);

  useEffect(() => {
    if (!refreshing) return;
    const timer = window.setTimeout(() => setRefreshing(false), refreshRetryMs);
    return () => window.clearTimeout(timer);
  }, [refreshing]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    async function check() {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const result = await checkForWebUpdate(environment);
        if (!active) return;
        // "unknown" (offline, failed check) keeps whatever is shown; only a real answer changes it.
        if (result.status === "current") setServerBuildId(null);
        else if (result.status === "update")
          setServerBuildId(
            postponedHere.current === result.buildId || postponedInSession(result.buildId)
              ? null
              : result.buildId
          );
      } finally {
        pending = false;
      }
    }
    void check();
    const recheck = () => void check();
    window.addEventListener("focus", recheck);
    window.addEventListener("online", recheck);
    document.addEventListener("visibilitychange", recheck);
    const interval = window.setInterval(recheck, updateCheckIntervalMs);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("online", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [enabled, environment]);

  const visible = serverBuildId !== null && !inCall && reachable;

  async function refresh() {
    if (serverBuildId === null || refreshing) return;
    setRefreshing(true);
    const outcome = await applyWebUpdate(environment.clientBuildId, serverBuildId);
    if (outcome === "unavailable") {
      // Went offline (or into offline mode) since the notice appeared: it hides until that ends.
      setRefreshing(false);
      setReachable(reachableNow());
    }
  }

  function later() {
    postponedHere.current = serverBuildId;
    try {
      if (serverBuildId !== null) window.sessionStorage.setItem(laterKey, serverBuildId);
    } catch {
      // postponedHere still hides it for as long as this page is open.
    }
    setServerBuildId(null);
  }

  return (
    <>
      {/* Mounted from the start, so screen readers announce the text when it appears. */}
      <div className="visually-hidden web-update-announcer" role="status" aria-live="polite">
        {enabled && visible ? message : ""}
      </div>
      {enabled && visible ? (
        <aside className="web-update-notice" aria-label="App update">
          <p>{message}</p>
          <div className="web-update-actions">
            <button
              type="button"
              className="install-primary-action"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            {refreshing ? null : (
              <button type="button" className="secondary" onClick={later}>
                Later
              </button>
            )}
          </div>
        </aside>
      ) : null}
    </>
  );
}
