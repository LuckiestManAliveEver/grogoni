import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from "react";

import { NativeLaunchScreen } from "../BuildIdentity";
import type { SessionResponse } from "../grogoni-application-shared";
import { navigateToMarketHome, subscribeToBrowserNavigation } from "../browser-navigation";
import { appRouteModuleKeys, loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import { LazyModuleErrorBoundary } from "../LazyModuleErrorBoundary";
import { routes } from "../routes";
import { normalizeRestorePath } from "../session-restore-place";
import type { BuyerDetails } from "./grogoni-market";
import { isNewHere } from "./market-start";
import type { MarketShop } from "./MarketPage";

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

/** True while the path is the market (`/`); follows back, forward and in-app navigation. */
export function useAtMarket(): boolean {
  return useSyncExternalStore(subscribeToBrowserNavigation, readAtMarket);
}

/** Starts the market again, which puts a shopkeeper behind their own counter. */
export function reloadMarketHome(): void {
  window.location.assign(routes.home);
}

/**
 * Sell from the market when it is not already behind a counter: a newcomer opens a shop (the setup
 * form). A shopkeeper whose shop was opened after the market started reloads the home once, so the
 * market starts behind their counter ("Selling").
 */
export function marketSell(
  hasShop: boolean,
  openShopSetup: () => void,
  reloadHome: () => void = reloadMarketHome
): void {
  if (hasShop) reloadHome();
  else openShopSetup();
}

/**
 * Whether to show the market before sign-in has settled: to someone who never signed in on this
 * device, so keeps no shop here (market-start.ts). `pending` is being at the market, still settling.
 */
export function useMarketFirst(pending: boolean, hasShop: boolean): boolean {
  const [newHere] = useState(() => !hasShop && isNewHere());
  return newHere && pending;
}

/** Selling from the market, remembering that shop setup began there: the new shop opens at its counter. */
export function useMarketSell() {
  const began = useRef(false);
  return {
    openCounter: () => (began.current ? reloadMarketHome : null),
    sell: (hasShop: boolean, openShopSetup: () => void) =>
      marketSell(hasShop, () => {
        began.current = true;
        openShopSetup();
      })
  };
}

/** The signed-in person's own shop, for the market's seller side; staff of a shop count too. */
export function marketShop(
  business: { id: string; grogoniId: string; name: string } | null
): MarketShop | null {
  return business === null
    ? null
    : { businessId: business.id, shopId: business.grogoniId, name: business.name };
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
  atMarket: open,
  session,
  shop,
  first,
  settled,
  onSell,
  onPanel
}: {
  atMarket: boolean;
  /** Orders use a signed-in person's name and phone; the market model needs any session. */
  session: SessionResponse | null;
  /** Their own shop, when they have one: the market opens behind its counter. */
  shop: MarketShop | null;
  /** Someone new: shown before sign-in settles (`useMarketFirst`). */
  first: boolean;
  /** Sign-in has settled: known who is there, and whether they keep a shop. */
  settled: boolean;
  onSell: () => void;
  onPanel: () => void;
}) {
  // Starts on the first visit to `/`, not behind a direct link to a chat: hidden there, it would
  // download the 3D engine and speak over the conversation. Started once, it stays: sign-in can be
  // pending again later (continuing as a guest makes a device account), and unmounting would leave
  // the engine's world behind (docs/frontend/market.md).
  const started = useRef(false);
  const atMarket = first || open;
  if (atMarket && (first || settled)) started.current = true;
  // Sell, tapped before sign-in settled, waits for it: opening a shop needs to know who is there.
  const [sellWaits, setSellWaits] = useState(false);
  useEffect(() => {
    if (!sellWaits || !settled) return;
    setSellWaits(false);
    if (atMarket) onSell();
  }, [sellWaits, settled, atMarket, onSell]);
  return (
    <div className="market-layer" data-covered={atMarket ? undefined : "true"}>
      <LazyModuleErrorBoundary moduleKey={appRouteModuleKeys.market} label="The market">
        <Suspense fallback={atMarket ? <NativeLaunchScreen message="Opening the market…" /> : null}>
          {started.current ? (
            <GrogoniMarket
              me={marketBuyer(session)}
              hidden={!atMarket}
              useModel={session !== null}
              settled={settled}
              shop={shop}
              onSell={() => (settled ? onSell() : setSellWaits(true))}
              onPanel={onPanel}
            />
          ) : null}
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
