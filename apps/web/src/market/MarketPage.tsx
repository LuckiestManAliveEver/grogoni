import { useState } from "react";

import { MarketHome } from "./MarketHome";
import { createBrowserMarketRuntime } from "./market-runtime";

/** /market: the market on its own, with browser speech and the built-in stalls on this device. */
export function MarketPage() {
  const [runtime] = useState(() => createBrowserMarketRuntime());
  return <MarketHome runtime={runtime} />;
}
