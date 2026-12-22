import { useEffect, useRef, useState } from "react";

import "./engine/market.css";
import { appRouteModuleKeys, loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import type { MarketRuntime } from "./market-runtime";

/**
 * The 3D voice market (docs/frontend/market.md). The engine and three.js load on first mount, in
 * their own chunk, and run once for the life of the page: hiding the market (when a panel covers
 * it) keeps the world, the basket and any live voice session as they were.
 */
export function MarketHome({
  runtime,
  hidden = false
}: {
  runtime: MarketRuntime;
  hidden?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadLazyModuleWithRecovery(
      appRouteModuleKeys.marketEngine,
      () => import("./engine/market-engine.js")
    )
      .then((engine) => {
        if (!cancelled && root.current !== null) engine.startMarket(root.current, runtime);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [runtime]);

  if (failed) {
    return (
      <main className="market-home-unavailable">
        <p>The market could not load. Check your connection and reload.</p>
      </main>
    );
  }
  return (
    <div
      ref={root}
      className="market-home"
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    />
  );
}
