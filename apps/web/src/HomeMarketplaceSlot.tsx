import { useEffect, useState } from "react";
import { loadLazyModuleWithRecovery, workspaceModuleKeys } from "./lazy-module-recovery";
// Types only: erased from the build, so the row's code stays out of the first load.
import type * as HomeMarketplaceModuleTypes from "./MarketplaceOnboardingCard";
import { useScreenWakeLock } from "./wake-lock/screen-wake-lock";

type HomeMarketplaceModule = typeof HomeMarketplaceModuleTypes;
type HomeMarketplaceProps = Parameters<HomeMarketplaceModule["HomeMarketplace"]>[0];

let loaded: HomeMarketplaceModule | null = null;

/**
 * The home screen's marketplace row (MarketplaceOnboardingCard.tsx), kept out of the owner route's
 * first load (bundle budget). It shows nothing until its data loads anyway, so until its code
 * loads it shows nothing either. A failed load (offline) also shows nothing, and the next time the
 * row mounts tries again: not React.lazy, which keeps a failed load for good, and not an error
 * boundary, which would put an error on the empty chat for an optional row.
 */
export function HomeMarketplace(props: HomeMarketplaceProps) {
  // Screen stays awake while open: browsing the marketplace (docs/frontend/screen-wake-lock.md).
  useScreenWakeLock("marketplace");
  const [module, setModule] = useState(loaded);
  useEffect(() => {
    if (module !== null) return;
    let live = true;
    loadLazyModuleWithRecovery(
      workspaceModuleKeys.homeMarketplace,
      () => import("./MarketplaceOnboardingCard")
    )
      .then((next) => {
        loaded = next;
        if (live) setModule(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [module]);
  return module === null ? null : <module.HomeMarketplace {...props} />;
}
