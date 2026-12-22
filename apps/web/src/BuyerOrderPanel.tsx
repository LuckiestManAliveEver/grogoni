import { useEffect, useState } from "react";
import type { BuyerOrderDetail, BuyResultSummary } from "@grogoni/shared-types";

import { fetchFreshJson } from "./api-helpers";
import { basketItemResult } from "./buyer-home-data";
import { buyerPayCopy } from "./buyer-pay-copy";
import { BuyerPayPanel } from "./BuyerPayPanel";
import { formatMoney } from "./formatters";
import { getUserFacingErrorMessage } from "./user-facing-error";

/**
 * One order, for the buyer to follow (customer canvas screen 6, docs/commerce/order-tracking.md):
 * where it is (ordered, accepted, paid, delivered), what is in it, how it was paid with any M-Pesa
 * receipt, paying what is left, ordering the same again at today's prices, and printing a receipt.
 */
export function BuyerOrderPanel({
  buyOrderId,
  onAddToCart
}: {
  buyOrderId: string;
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
}) {
  const copy = buyerPayCopy().order;
  const [detail, setDetail] = useState<BuyerOrderDetail | null>(null);
  const [status, setStatus] = useState("");
  const [reordered, setReordered] = useState(false);

  const load = () =>
    fetchFreshJson<BuyerOrderDetail>(`/buy/orders/${buyOrderId}`)
      .then(setDetail)
      .catch((error: unknown) => setStatus(getUserFacingErrorMessage(error)));

  useEffect(() => {
    void load();
  }, [buyOrderId]);

  if (detail === null) return status ? <p role="status">{status}</p> : null;
  const available = detail.reorder.filter((item) => item.available);
  const date = (iso: string) =>
    new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <section className="buyer-order-panel" aria-label={detail.businessName}>
      {detail.ended ? (
        <p className="buyer-order-ended">{copy.ended[detail.ended]}</p>
      ) : (
        <ol className="buyer-order-steps">
          {detail.steps.map((step) => (
            <li key={step.key} data-done={step.at !== null}>
              <span>{copy.steps[step.key]}</span>
              {step.at ? <small>{date(step.at)}</small> : null}
            </li>
          ))}
        </ol>
      )}
      <div className="buyer-receipt">
        <strong>
          {detail.businessName}
          {detail.invoiceNumber ? ` · ${detail.invoiceNumber}` : ""}
        </strong>
        <small>{date(detail.createdAt)}</small>
        <ul aria-label={copy.items}>
          {detail.items.map((item) => (
            <li key={item.productId}>
              <span>
                {item.quantity} × {item.title}
              </span>
              <span>{formatMoney(item.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <p className="buyer-receipt-total">
          <span>{copy.total}</span>
          <strong>{formatMoney(detail.total)}</strong>
        </p>
        {detail.payments.map((payment) => (
          <p key={payment.createdAt} className="buyer-receipt-payment">
            <span>
              {copy.paidWith(copy.methods[payment.method] ?? payment.method, payment.reference)}
            </span>
            <span>{formatMoney(payment.amount)}</span>
          </p>
        ))}
      </div>
      {detail.balance > 0 && detail.ended === null ? (
        <BuyerPayPanel buyOrderId={buyOrderId} onChanged={() => void load()} />
      ) : null}
      <div className="buyer-order-actions">
        {available.length > 0 ? (
          <button
            type="button"
            disabled={reordered}
            onClick={() => {
              for (const item of available) onAddToCart(basketItemResult(item), item.quantity);
              setReordered(true);
            }}
          >
            {reordered ? copy.reordered : copy.reorder}
          </button>
        ) : null}
        <button type="button" className="secondary" onClick={() => window.print()}>
          {copy.print}
        </button>
      </div>
    </section>
  );
}
