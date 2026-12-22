import type { MarketRuntime } from "../market-runtime";

/** Test and automation hooks the engine exposes once it is running. */
export interface MarketHandle {
  run: (text: string) => void;
  mode: () => void;
  back: () => void;
}

/**
 * Builds the 3D market inside `root` and starts it. Safe to call more than once: the engine runs
 * once per page and later calls return the same handle.
 */
export function startMarket(root: HTMLElement, runtime: MarketRuntime): MarketHandle;
