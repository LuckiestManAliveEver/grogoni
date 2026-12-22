import { lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";

import { NativeLaunchScreen } from "../BuildIdentity";
import type { SessionResponse } from "../grogoni-application-shared";
import {
  navigateToMarketHome,
  navigateToOwnerRoute,
  subscribeToBrowserNavigation
} from "../browser-navigation";
import { appRouteModuleKeys, loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import { LazyModuleErrorBoundary } from "../LazyModuleErrorBoundary";
import { routes } from "../routes";
import { normalizeRestorePath } from "../session-restore-place";
import type { BuyerDetails } from "./grogoni-market";

/*
 * The app's home is the 3D market (docs/frontend/market.md, "The home and its panel"). The shell
 * keeps it mounted for the life of the page and shows it at `/`; every other owner path opens
 * Grogoni's conversation as a panel over it.
 */

const GrogoniMarket = lazy(() =>
  loadLazyModuleWithRecovery(appRouteModuleKeys.market, () => import("./MarketPage")).then(
    (module) => ({ default: module.GrogoniMarket })
  )
);

export function readAtMarket(): boolean {
  return normalizeRestorePath(window.location.pathname) === routes.home;
}

// Opened at the market: fetch it and its 3D engine alongside the app instead of after it, which saves
// seconds on a slow connection. Each import happens once; MarketHome then finds the engine ready.
if (typeof window !== "undefined" && import.meta.env.MODE !== "test" && readAtMarket()) {
  void loadLazyModuleWithRecovery(appRouteModuleKeys.market, () => import("./MarketPage")).catch(
    () => undefined
  );
  void loadLazyModuleWithRecovery(
    appRouteModuleKeys.marketEngine,
    () => import("./engine/market-engine.js")
  ).catch(() => undefined);
}

/** True while the path is the market (`/`); follows back, forward and in-app navigation. */
export function useAtMarket(): boolean {
  return useSyncExternalStore(subscribeToBrowserNavigation, readAtMarket);
}

/** Sell from the market: a newcomer opens a shop (the setup form); a shopkeeper goes to their seller conversation. */
export function marketSell(hasShop: boolean, openShopSetup: () => void): void {
  if (hasShop) navigateToOwnerRoute({ mode: "seller", view: "chat" });
  else openShopSetup();
}

export function goToMarket(): void {
  navigateToMarketHome();
}

/** Who orders in the market: a signed-in person with a name and phone, else nobody (asked once). */
export function marketBuyer(session: SessionResponse | null): BuyerDetails | null {
  if (session === null || session.account.identityLevel === "device") return null;
  const name = session.user.displayName.trim();
  const phone = session.user.phoneNumberE164 ?? "";
  return name !== "" && phone !== "" ? { name, phone } : null;
}

/** The market under the shell: shown at `/`, hidden and inert (its loop paused) under the panel. */
export function MarketLayer({
  atMarket,
  session,
  onSell,
  onPanel
}: {
  atMarket: boolean;
  /** Orders use a signed-in person's name and phone; the market model needs any session. */
  session: SessionResponse | null;
  onSell: () => void;
  onPanel: () => void;
}) {
  return (
    <div className="market-layer" data-covered={atMarket ? undefined : "true"}>
      <LazyModuleErrorBoundary moduleKey={appRouteModuleKeys.market} label="The market">
        <Suspense fallback={atMarket ? <NativeLaunchScreen message="Opening the market…" /> : null}>
          <GrogoniMarket
            me={marketBuyer(session)}
            hidden={!atMarket}
            useModel={session !== null}
            onSell={onSell}
            onPanel={onPanel}
          />
        </Suspense>
      </LazyModuleErrorBoundary>
    </div>
  );
}

/** Grogoni's conversation over the market, with the way back at its top. */
export function MarketPanel({ children }: { children: ReactNode }) {
  return (
    <section className="market-panel" aria-label="Messages, orders and account">
      <button type="button" className="market-panel-back" onClick={goToMarket}>
        <span aria-hidden="true">←</span> Back to the market
      </button>
      {children}
    </section>
  );
}
