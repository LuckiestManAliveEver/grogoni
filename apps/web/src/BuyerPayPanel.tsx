import { useEffect, useRef, useState } from "react";
import type { BuyerPayOptions, MpesaPaymentSummary } from "@grogoni/shared-types";

import { fetchFreshJson, postJson } from "./api-helpers";
import { buyerPayCopy } from "./buyer-pay-copy";
import { formatMoney } from "./formatters";
import { getUserFacingErrorMessage } from "./user-facing-error";

const pollEveryMs = 3000;
const pollForMs = 120_000;

/**
 * Paying one order (customer canvas screen 5, docs/commerce/payments.md): an M-Pesa prompt to the
 * buyer's phone once the shop has accepted the order and set up prompts; otherwise the shop's till
 * or paybill to pay by hand; pay on delivery; or asking for time to pay. Each only where the shop
 * offers it.
 */
export function BuyerPayPanel({
  buyOrderId,
  onChanged
}: {
  buyOrderId: string;
  onChanged?: () => void;
}) {
  const copy = buyerPayCopy().pay;
  const [options, setOptions] = useState<BuyerPayOptions | null>(null);
  const [mpesa, setMpesa] = useState<MpesaPaymentSummary | null>(null);
  const [phone, setPhone] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const polling = useRef<number | null>(null);

  const load = async () => {
    const next = await fetchFreshJson<BuyerPayOptions>(`/buy/orders/${buyOrderId}/pay`);
    setOptions(next);
    setMpesa((current) => current ?? next.latestMpesa);
    return next;
  };

  useEffect(() => {
    load().catch((error: unknown) => setStatus(getUserFacingErrorMessage(error)));
    return () => {
      if (polling.current !== null) window.clearTimeout(polling.current);
    };
  }, [buyOrderId]);

  const poll = (paymentId: string, startedAt: number) => {
    polling.current = window.setTimeout(() => {
      fetchFreshJson<MpesaPaymentSummary>(`/buy/payments/mpesa/${paymentId}`)
        .then(async (next) => {
          setMpesa(next);
          if (next.status === "pending" && Date.now() - startedAt < pollForMs)
            poll(paymentId, startedAt);
          else if (next.status === "paid") {
            await load();
            onChanged?.();
          }
        })
        .catch(() => {
          if (Date.now() - startedAt < pollForMs) poll(paymentId, startedAt);
        });
    }, pollEveryMs);
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setStatus("");
    try {
      await action();
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (options === null) return status ? <p role="status">{status}</p> : null;
  const amount = formatMoney(options.balance);
  const stk = options.mpesa?.stkEnabled === true;
  const maxDate = new Date(Date.now() + options.payLaterMaxDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  return (
    <section className="buyer-pay" aria-label={copy.title(options.businessName)}>
      <h4>{copy.title(options.businessName)}</h4>
      {options.balance <= 0 ? (
        <p>{mpesa?.status === "paid" ? copy.paid(mpesa.receipt) : copy.nothing}</p>
      ) : (
        <>
          <p className="buyer-pay-balance">
            {copy.balance} <strong>{amount}</strong>
          </p>
          {options.mpesa !== null && stk ? (
            options.confirmed ? (
              <div className="buyer-pay-mpesa">
                <label>
                  {copy.phone}
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="07XX XXX XXX"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !phone.trim() || mpesa?.status === "pending"}
                  onClick={() =>
                    void run(async () => {
                      const started = await postJson<MpesaPaymentSummary>(
                        `/buy/orders/${buyOrderId}/pay/mpesa`,
                        { phone }
                      );
                      setMpesa(started);
                      if (started.status === "pending") poll(started.id, Date.now());
                    })
                  }
                >
                  {copy.mpesa(amount)}
                </button>
                {mpesa?.status === "pending" ? <p role="status">{copy.check}</p> : null}
                {mpesa?.status === "failed" ? (
                  <p role="status">{mpesa.message ?? copy.failed}</p>
                ) : null}
              </div>
            ) : (
              <p>{copy.waiting}</p>
            )
          ) : null}
          {options.mpesa !== null && !stk ? (
            <p className="buyer-pay-manual">
              {options.mpesa.kind === "till"
                ? copy.manualTill(options.mpesa.number)
                : copy.manualPaybill(options.mpesa.number, options.mpesa.accountReference)}{" "}
              <small>{copy.manualNote}</small>
            </p>
          ) : null}
          {options.payOnDelivery ? (
            options.choice === "on_delivery" ? (
              <p>{copy.onDeliveryChosen}</p>
            ) : (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setOptions(
                      await postJson<BuyerPayOptions>(
                        `/buy/orders/${buyOrderId}/pay/on-delivery`,
                        {}
                      )
                    );
                    onChanged?.();
                  })
                }
              >
                {copy.onDelivery}
              </button>
            )
          ) : null}
          {options.creditRequest !== null ? (
            <p>
              {copy.laterAsked(
                options.creditRequest.status,
                new Date(options.creditRequest.dueAt).toLocaleDateString()
              )}
            </p>
          ) : options.payLater ? (
            <div className="buyer-pay-later">
              <label>
                {copy.laterBy(options.payLaterMaxDays)}
                <input
                  type="date"
                  min={tomorrow}
                  max={maxDate}
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={busy || !dueAt}
                onClick={() =>
                  void run(async () => {
                    setOptions(
                      await postJson<BuyerPayOptions>(`/buy/orders/${buyOrderId}/pay/later`, {
                        dueAt: new Date(`${dueAt}T18:00:00+03:00`).toISOString()
                      })
                    );
                    onChanged?.();
                  })
                }
              >
                {copy.later}
              </button>
            </div>
          ) : null}
        </>
      )}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
