import { useEffect, useState } from "react";
import {
  formatKilogramsForDisplay,
  type CorridorPoolSummary,
  type DispatchApprovalDecision,
  type DispatchApprovalSummary
} from "@grogoni/shared-types";
import { fetchFreshJson, postJson } from "./api-helpers";
import { formatDurationSeconds, fulfillmentCopy } from "./fulfillment-copy";
import { useApiMutationRevision } from "./hooks/useApiMutationRevision";
import { useAsyncActions } from "./hooks/useAsyncActions";
import { ApiRequestError } from "./lib/api";
import { getUserFacingErrorMessage } from "./user-facing-error";

const reasonMaxLength = 240;
const kg = (grams: string) => formatKilogramsForDisplay(grams, { maximumFractionDigits: 0 });

/**
 * Corridors whose orders have waited as long as the dispatch rules allow while still under the
 * target load, waiting for a person's decision. An outside agent cannot decide these
 * (docs/agents/agents-working-for-you.md). A decision is a record: it never starts a trip, so an
 * approved corridor still needs its manifest created below.
 */
export function DispatchApprovals(props: {
  businessId: string;
  pools: readonly CorridorPoolSummary[];
  /** Someone else decided first, so the corridors shown may be out of date too. */
  onOutdated: () => void;
}) {
  const t = fulfillmentCopy();
  const path = `/businesses/${props.businessId}/fulfillment`;
  const mutationRevision = useApiMutationRevision(path);
  const { isPending, runAction } = useAsyncActions();
  const [approvals, setApprovals] = useState<DispatchApprovalSummary[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchFreshJson<DispatchApprovalSummary[]>(`${path}/dispatch-approvals?status=OPEN`)
      .then((list) => {
        if (cancelled) return;
        setApprovals(list);
        setLoadFailed(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // A 403 means this viewer does not dispatch: there is nothing here for them.
        if (error instanceof ApiRequestError && error.status === 403) setApprovals([]);
        else setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [path, mutationRevision, reload]);

  async function decide(approval: DispatchApprovalSummary, decision: DispatchApprovalDecision) {
    const reason = (reasons[approval.id] ?? "").trim();
    if (reason === "") {
      setErrors((current) => ({ ...current, [approval.id]: t.approvals.reasonRequired }));
      return;
    }
    setErrors((current) => ({ ...current, [approval.id]: "" }));
    setNotice("");
    try {
      await postJson<DispatchApprovalSummary>(
        `${path}/dispatch-approvals/${approval.id}/decision`,
        { decision, reason }
      );
      setApprovals((current) => current.filter((item) => item.id !== approval.id));
      setNotice(t.approvals.decided[decision]);
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "dispatch_approval_decided") {
        setApprovals((current) => current.filter((item) => item.id !== approval.id));
        setNotice(t.approvals.alreadyDecided);
        setReload((current) => current + 1);
        props.onOutdated();
        return;
      }
      setErrors((current) => ({ ...current, [approval.id]: getUserFacingErrorMessage(error) }));
    }
  }

  if (approvals.length === 0 && notice === "" && !loadFailed) return null;

  return (
    <section className="dispatch-approvals" aria-label={t.approvals.heading}>
      {approvals.length > 0 ? <h4>{t.approvals.heading}</h4> : null}
      {notice === "" ? null : (
        <p className="shell-note" role="status">
          {notice}
        </p>
      )}
      {loadFailed ? (
        <div className="row-actions">
          <p className="shell-note" role="alert">
            {t.approvals.loadFailed}
          </p>
          <button
            className="secondary"
            type="button"
            onClick={() => setReload((current) => current + 1)}
          >
            {t.retry}
          </button>
        </div>
      ) : null}
      {approvals.map((approval) => {
        const pool = props.pools.find((item) => item.corridorId === approval.corridorId);
        const hasOrders = pool !== undefined && pool.eligibleOrderCount > 0;
        const error = errors[approval.id] ?? "";
        const errorId = `dispatch-approval-error-${approval.id}`;
        const busy = isPending(`dispatch-approval-${approval.id}`);
        return (
          <article className="mini-card dispatch-approval" key={approval.id}>
            <strong>{t.approvals.question(pool?.corridorName ?? t.corridor)}</strong>
            {!hasOrders ? (
              <span>{t.approvals.noOrdersNow}</span>
            ) : (
              <>
                <span>
                  {t.orders(pool.eligibleOrderCount)} · {kg(pool.eligibleTotalWeightGrams)}
                  {pool.targetLoadGrams === null ? "" : ` ${t.ofTarget(kg(pool.targetLoadGrams))}`}
                  {pool.oldestWaitingOrderAgeSeconds === null
                    ? ""
                    : ` · ${t.oldestWaiting(formatDurationSeconds(pool.oldestWaitingOrderAgeSeconds))}`}
                </span>
                <small>{t.approvals.why}</small>
              </>
            )}
            <label>
              {t.approvals.reason}
              <input
                value={reasons[approval.id] ?? ""}
                maxLength={reasonMaxLength}
                aria-invalid={error !== ""}
                aria-describedby={error === "" ? undefined : errorId}
                onChange={(event) =>
                  setReasons((current) => ({ ...current, [approval.id]: event.target.value }))
                }
              />
            </label>
            {error === "" ? null : (
              <p className="shell-note" role="alert" id={errorId}>
                {error}
              </p>
            )}
            <div className="row-actions">
              {([...(hasOrders ? (["APPROVE"] as const) : []), "DEFER", "REJECT"] as const).map(
                (decision) => (
                  <button
                    key={decision}
                    type="button"
                    className={decision === "APPROVE" ? "" : "secondary"}
                    disabled={busy}
                    onClick={() =>
                      void runAction(`dispatch-approval-${approval.id}`, () =>
                        decide(approval, decision)
                      )
                    }
                  >
                    {t.approvals.decision[decision]}
                  </button>
                )
              )}
            </div>
            <small>{t.approvals.effect}</small>
          </article>
        );
      })}
    </section>
  );
}
