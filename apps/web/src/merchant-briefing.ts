import { useEffect, useState } from "react";

import type { MerchantBriefing } from "@grogoni/shared-types";

import { fetchFreshJson } from "./api-helpers";

/**
 * Leo's "while you were away" counts since the owner last opened Leo on this device
 * (GET /businesses/:businessId/briefing). The first visit covers the last twelve hours.
 */
const seenKey = (businessId: string) => `grogoni:leo-seen:${businessId}`;

function readSeen(businessId: string): string | null {
  try {
    return localStorage.getItem(seenKey(businessId));
  } catch {
    return null;
  }
}

export function briefingHasNews(briefing: MerchantBriefing | null): briefing is MerchantBriefing {
  return (
    briefing !== null &&
    (briefing.customersAnswered > 0 || briefing.newOrders > 0 || briefing.paidAmount > 0)
  );
}

export function useMerchantBriefing(businessId: string | null): MerchantBriefing | null {
  const [briefing, setBriefing] = useState<MerchantBriefing | null>(null);
  useEffect(() => {
    if (businessId === null) return;
    let live = true;
    const since = readSeen(businessId);
    const query = since ? `?since=${encodeURIComponent(since)}` : "";
    fetchFreshJson<MerchantBriefing>(
      `/businesses/${encodeURIComponent(businessId)}/briefing${query}`
    )
      .then((next) => {
        if (!live) return;
        setBriefing(next);
        try {
          // Seen now: the next visit's briefing starts where this one ends.
          localStorage.setItem(seenKey(businessId), next.until);
        } catch {
          // Private mode: every visit covers the default window.
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [businessId]);
  return briefing;
}
