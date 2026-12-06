import { useEffect, useState } from "react";

import type { CustomerProfileSummary } from "@grogoni/shared-types";

import { fetchFreshJson, patchJson, postJson } from "./api-helpers";
import { creditDays, creditRecordLine } from "./credit-requests";
import { formatMoney } from "./formatters";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./merchant-shell.css";

/**
 * The customer page (seller canvas screen 5, docs/commerce/credit-requests.md): what they spend
 * and when, what they buy most, what the helper should remember about them, what they owe and
 * how they handled pay-later before, with Allow / Decline on a waiting request. Numbers come from
 * GET .../customers/:customerId/profile; the owner's notes are the customer's own notes field.
 */
export function CustomerProfile({
  businessId,
  customerId,
  onBack
}: {
  businessId: string;
  customerId: string;
  onBack: () => void;
}) {
  const language = merchantLanguage();
  const copy = merchantCopy(language);
  const base = `/businesses/${encodeURIComponent(businessId)}`;
  const [profile, setProfile] = useState<CustomerProfileSummary | null>(null);
  const [error, setError] = useState("");
  const [editingNotes, setEditingNotes] = useState(false);
  const [notes, setNotes] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    fetchFreshJson<CustomerProfileSummary>(
      `${base}/customers/${encodeURIComponent(customerId)}/profile`
    )
      .then((next) => {
        if (!live) return;
        setProfile(next);
        setNotes(next.customer.notes ?? "");
      })
      .catch((failure) => {
        if (live) setError(getUserFacingErrorMessage(failure));
      });
    return () => {
      live = false;
    };
  }, [base, customerId, revision]);

  if (profile === null)
    return (
      <section className="customer-profile" aria-busy={error === ""}>
        <button type="button" className="customer-profile-back" onClick={onBack}>
          {copy.customer.back}
        </button>
        {error ? <p role="alert">{error}</p> : null}
      </section>
    );

  const { customer, credit } = profile;
  const decide = (requestId: string, decision: "approve" | "decline") =>
    void postJson(`${base}/credit-requests/${encodeURIComponent(requestId)}/decision`, {
      decision
    })
      .then(() => setRevision((value) => value + 1))
      .catch((failure) => setError(getUserFacingErrorMessage(failure)));
  const saveNotes = () =>
    void patchJson(`${base}/customers/${encodeURIComponent(customer.id)}`, {
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      notes: notes.trim() || null
    })
      .then(() => {
        setEditingNotes(false);
        setRevision((value) => value + 1);
      })
      .catch((failure) => setError(getUserFacingErrorMessage(failure)));
  const since = new Intl.DateTimeFormat(language === "sw" ? "sw-KE" : "en-KE", {
    month: "long",
    year: "numeric"
  }).format(new Date(customer.createdAt));

  return (
    <section className="customer-profile" aria-label={customer.name} lang={language}>
      <button type="button" className="customer-profile-back" onClick={onBack}>
        {copy.customer.back}
      </button>
      <header className="customer-profile-head">
        <span className="customer-profile-avatar" aria-hidden="true">
          {customer.name.trim().charAt(0).toUpperCase()}
        </span>
        <span>
          <h2>{customer.name}</h2>
          <small>{[customer.phone, copy.customer.since(since)].filter(Boolean).join(" · ")}</small>
        </span>
      </header>

      <dl className="customer-profile-stats">
        <div>
          <dt>{copy.customer.perMonth}</dt>
          <dd>{formatMoney(profile.spend30d)}</dd>
        </div>
        <div>
          <dt>{copy.customer.usualDay}</dt>
          <dd>
            {profile.usualWeekday === null
              ? copy.customer.noUsualDay
              : copy.customer.weekdays[profile.usualWeekday]}
          </dd>
        </div>
        <div>
          <dt>{copy.customer.owes}</dt>
          <dd>{formatMoney(profile.balanceDue)}</dd>
        </div>
      </dl>

      <section className="customer-profile-card" aria-label={copy.customer.remembers}>
        <h3>{copy.customer.remembers}</h3>
        <ul>
          {profile.topItems.length > 0 ? (
            <li>
              {copy.customer.buysOften(profile.topItems.map((item) => item.productName).join(", "))}
            </li>
          ) : null}
          <li>{creditRecordLine(credit, copy.credit)}</li>
          {(customer.notes ?? "")
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line, index) => (
              <li key={index}>{line}</li>
            ))}
        </ul>
        {editingNotes ? (
          <div className="customer-profile-notes">
            <label>
              {copy.customer.notes}
              <textarea value={notes} rows={4} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <button type="button" onClick={saveNotes}>
              {copy.customer.saveNotes}
            </button>
          </div>
        ) : (
          <button type="button" className="seller-today-link" onClick={() => setEditingNotes(true)}>
            {copy.customer.editNotes}
          </button>
        )}
      </section>

      <section className="customer-profile-card" aria-label={copy.customer.payLater}>
        <h3>{copy.customer.payLater}</h3>
        {profile.creditRequests.length === 0 ? <p>{copy.customer.noRequests}</p> : null}
        {profile.creditRequests.map((request) => (
          <div key={request.id} className={`customer-profile-credit ${request.status}`}>
            <span>
              <strong>
                {formatMoney(request.amount)} ·{" "}
                {language === "sw" ? `siku ${creditDays(request)}` : `${creditDays(request)} days`}
              </strong>
              <small>{copy.customer.status[request.status]}</small>
            </span>
            {request.status === "pending" ? (
              <span className="seller-today-credit-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() => decide(request.id, "approve")}
                >
                  {copy.credit.allow}
                </button>
                <button type="button" onClick={() => decide(request.id, "decline")}>
                  {copy.credit.decline}
                </button>
              </span>
            ) : null}
          </div>
        ))}
      </section>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
