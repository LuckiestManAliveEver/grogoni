import { readCachedAuthSession } from "../auth-bootstrap";
import { appRouteModuleKeys, loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import { readApiBaseUrl } from "../lib/api";
import { routes } from "../routes";
import { normalizeRestorePath } from "../session-restore-place";

/*
 * Opening the app at the market (docs/frontend/market.md, "Starting"). Everything the first screen
 * needs is asked for at once, from the entry bundle: the 3D engine, the market's code and the public
 * list of shops. They used to follow one another, after sign-in, which a phone in Nairobi waits for
 * request by request.
 */

/** The list of shops, asked for before the app itself has loaded; public, so without a session. */
let directory: Promise<unknown> | null = null;

export function startMarketEarly(): void {
  if (normalizeRestorePath(window.location.pathname) !== routes.home) return;
  directory = fetch(`${readApiBaseUrl()}/public/storefronts?limit=50`, {
    credentials: "omit",
    headers: { accept: "application/json" }
  }).then((response) => {
    if (!response.ok) throw new Error(`The shops did not load (${response.status}).`);
    return response.json() as Promise<unknown>;
  });
  // Whoever takes it sees a failure; until then it is not an unhandled one.
  directory.catch(() => undefined);
  void loadLazyModuleWithRecovery(appRouteModuleKeys.market, () => import("./MarketPage")).catch(
    () => undefined
  );
  void loadLazyModuleWithRecovery(
    appRouteModuleKeys.marketEngine,
    () => import("./engine/market-engine.js")
  ).catch(() => undefined);
}

/** The early list, once: a market opened later reads it again. Falls back to `read` if it failed. */
export function earlyDirectory<T>(read: () => Promise<T>): Promise<T> {
  const early = directory as Promise<T> | null;
  directory = null;
  return early === null ? read() : early.catch(read);
}

/**
 * Nobody has signed in on this device, so nobody here keeps a shop: the market need not wait for
 * sign-in to know which side of the counter to open. Read once, when the page starts.
 */
export function isNewHere(): boolean {
  return readCachedAuthSession() === null;
}
