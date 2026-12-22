import { useEffect, useState } from "react";
import type { BuyerBasketItem, BuyerHomeSummary, BuyResultSummary } from "@grogoni/shared-types";

import { fetchFreshJson } from "./api-helpers";

/** A basket line as a search result, so it joins the same cart as anything the buyer found. */
export function basketItemResult(item: BuyerBasketItem): BuyResultSummary {
  return {
    id: `catalogue:${item.agentId}:${item.productId}`,
    title: item.title,
    price: item.price,
    image: null,
    sourceKind: "catalogue",
    sourceLabel: item.sourceLabel,
    sourceId: item.agentId,
    agentId: item.agentId,
    productId: item.productId,
    statusBroadcastId: null,
    productCaptureItemId: null
  };
}

/** The signed-in buyer's Nunua home; null until it is known, or for a guest. */
export function useBuyerHome(enabled: boolean): BuyerHomeSummary | null {
  const [home, setHome] = useState<BuyerHomeSummary | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchFreshJson<BuyerHomeSummary>("/buy/home")
      .then((next) => {
        // Anything but a buyer home (an older API, a proxy page) shows nothing.
        if (live && Array.isArray(next?.shops) && Array.isArray(next.debts)) setHome(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? home : null;
}
