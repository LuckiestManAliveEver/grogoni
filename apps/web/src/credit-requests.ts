import { useCallback, useEffect, useState } from "react";

import type { CreditRequestSummary, CustomerCreditRecord } from "@grogoni/shared-types";

import { fetchFreshJson, postJson } from "./api-helpers";
import type { MerchantCopy } from "./merchant-copy";
import { formatMoney } from "./formatters";

/**
 * Pay later (mkopo) on the seller side (docs/commerce/credit-requests.md): pending requests and
 * the owner's Allow / Decline. Each request carries the customer's past record so the decision
 * is made on facts, not memory.
 */
export type PendingCreditRequest = CreditRequestSummary & { record: CustomerCreditRecord | null };

export function creditDays(request: Pick<CreditRequestSummary, "dueAt" | "createdAt">): number {
  return Math.max(
    1,
    Math.round((Date.parse(request.dueAt) - Date.parse(request.createdAt)) / 86_400_000)
  );
}

/** "Paid on time 6 of 6 times", or first time, plus any overdue debt. */
export function creditRecordLine(
  record: CustomerCreditRecord | null,
  copy: MerchantCopy["credit"]
): string {
  if (record === null || record.approved === 0) return copy.firstTime;
  const line = copy.record(record.paidOnTime, record.approved);
  return record.overdue > 0 ? `${line} · ${copy.overdue(record.overdue)}` : line;
}

export function creditTitle(request: CreditRequestSummary, copy: MerchantCopy["credit"]): string {
  return copy.asks(
    request.customerName ?? copy.someone,
    creditDays(request),
    formatMoney(request.amount)
  );
}

export function usePendingCreditRequests(businessId: string | null) {
  const [requests, setRequests] = useState<PendingCreditRequest[]>([]);
  const [lastDecision, setLastDecision] = useState<"approve" | "decline" | null>(null);
  useEffect(() => {
    if (businessId === null) return;
    let live = true;
    fetchFreshJson<PendingCreditRequest[]>(
      `/businesses/${encodeURIComponent(businessId)}/credit-requests?status=pending`
    )
      .then((next) => {
        if (live) setRequests(next);
      })
      // A role without payment access sees no requests.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [businessId]);
  const decide = useCallback(
    async (requestId: string, decision: "approve" | "decline") => {
      if (businessId === null) return;
      await postJson(
        `/businesses/${encodeURIComponent(businessId)}/credit-requests/${encodeURIComponent(requestId)}/decision`,
        { decision }
      );
      setRequests((current) => current.filter((request) => request.id !== requestId));
      setLastDecision(decision);
    },
    [businessId]
  );
  return { requests, decide, lastDecision };
}
