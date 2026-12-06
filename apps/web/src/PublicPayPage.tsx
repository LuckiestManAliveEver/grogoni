import { useEffect, useRef, useState } from "react";
import type { PublicPayPage as PublicPayPageSummary } from "@grogoni/shared-types";

import { fetchFreshJson, postJson } from "./api-helpers";
import { buyerPayCopy } from "./buyer-pay-copy";
import { formatMoney } from "./formatters";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./styles.css";

/**
 * /pay/:token (docs/commerce/pay-links.md): the page a shop's pay link opens, for a customer who
 * ordered by chat or WhatsApp and has no Grogoni account. It shows the order and what is left,
 * and sends an M-Pesa prompt to the phone they type, or shows the till or paybill to pay by hand.
 */
export function PublicPayPage({ token }: { token: string }) {
  const copy = buyerPayCopy();
  const [page, setPage] = useState<PublicPayPageSummary | null>(null);
  const [gone, setGone] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const polling = useRef<number | null>(null);
  const path = `/public/pay/${encodeURIComponent(token)}`;

  const load = () =>
    fetchFreshJson<PublicPayPageSummary>(path).then((next) => {
      setPage(next);
      return next;
    });

  useEffect(() => {
    load().catch(() => setGone(true));
    return () => {
      if (polling.current !== null) window.clearTimeout(polling.current);
    };
  }, [token]);

  const poll = (startedAt: number) => {
    polling.current = window.setTimeout(() => {
      load()
        .then((next) => {
          if (next.latestMpesa?.status === "pending" && Date.now() - startedAt < 120_000)
            poll(startedAt);
        })
        .catch(() => undefined);
    }, 3000);
  };

  if (gone)
    return (
      <main className="public-pay-page">
        <p>{copy.link.gone}</p>
      </main>
    );
  if (page === null) return <main className="public-pay-page" aria-busy="true" />;

  const amount = formatMoney(page.balance);
  const latest = page.latestMpesa;
  return (
    <main className="public-pay-page">
      <h1>{copy.link.title(page.businessName)}</h1>
      <p>{copy.link.order(page.invoiceNumber)}</p>
      <ul className="public-pay-items">
        {page.items.map((item, index) => (
          <li key={index}>
            <span>
              {item.quantity} × {item.title}
            </span>
            <span>{formatMoney(item.lineTotal)}</span>
          </li>
        ))}
      </ul>
      {page.balance <= 0 ? (
        <p className="public-pay-done">{copy.pay.paid(latest?.receipt ?? null)}</p>
      ) : (
        <>
          <p className="buyer-pay-balance">
            {copy.pay.balance} <strong>{amount}</strong>
          </p>
          {page.mpesa?.stkEnabled ? (
            <div className="buyer-pay-mpesa">
              <label>
                {copy.pay.phone}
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
                disabled={busy || !phone.trim() || latest?.status === "pending"}
                onClick={() => {
                  setBusy(true);
                  setStatus("");
                  postJson(`${path}/mpesa`, { phone })
                    .then(async () => {
                      await load();
                      poll(Date.now());
                    })
                    .catch((error: unknown) => setStatus(getUserFacingErrorMessage(error)))
                    .finally(() => setBusy(false));
                }}
              >
                {copy.pay.mpesa(amount)}
              </button>
              {latest?.status === "pending" ? <p role="status">{copy.pay.check}</p> : null}
              {latest?.status === "failed" ? (
                <p role="status">{latest.message ?? copy.pay.failed}</p>
              ) : null}
            </div>
          ) : page.mpesa ? (
            <p className="buyer-pay-manual">
              {page.mpesa.kind === "till"
                ? copy.pay.manualTill(page.mpesa.number)
                : copy.pay.manualPaybill(page.mpesa.number, page.mpesa.accountReference)}{" "}
              <small>{copy.pay.manualNote}</small>
            </p>
          ) : null}
        </>
      )}
      {status ? <p role="status">{status}</p> : null}
    </main>
  );
}
