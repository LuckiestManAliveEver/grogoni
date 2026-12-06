import { useEffect, useState } from "react";
import type { ShopPaymentSettingsSummary } from "@grogoni/shared-types";

import { fetchFreshJson, putJson } from "./api-helpers";
import type { MerchantLanguage } from "./merchant-copy";
import { paymentSettingsCopy } from "./payment-settings-copy";
import { getUserFacingErrorMessage } from "./user-facing-error";

/**
 * How buyers pay this shop (docs/commerce/payments.md): its own M-Pesa till or paybill, optional
 * Daraja keys for M-Pesa prompts (write-only: never shown again), and whether buyers may pay on
 * delivery or ask to pay later. Only the owner can save.
 */
export function PaymentSettingsCard({
  businessId,
  language
}: {
  businessId: string;
  language: MerchantLanguage;
}) {
  const copy = paymentSettingsCopy(language);
  const [settings, setSettings] = useState<ShopPaymentSettingsSummary | null>(null);
  const [kind, setKind] = useState<"none" | "till" | "paybill">("none");
  const [number, setNumber] = useState("");
  const [account, setAccount] = useState("");
  const [shortcode, setShortcode] = useState("");
  const [environment, setEnvironment] = useState<"production" | "sandbox">("production");
  const [keys, setKeys] = useState({ consumerKey: "", consumerSecret: "", passkey: "" });
  const [clearKeys, setClearKeys] = useState(false);
  const [onDelivery, setOnDelivery] = useState(true);
  const [later, setLater] = useState(false);
  const [laterDays, setLaterDays] = useState(14);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const apply = (next: ShopPaymentSettingsSummary) => {
    setSettings(next);
    setKind(next.mpesa?.kind ?? "none");
    setNumber(next.mpesa?.number ?? "");
    setAccount(next.mpesa?.accountReference ?? "");
    setEnvironment(next.mpesa?.environment ?? "production");
    setOnDelivery(next.payOnDelivery);
    setLater(next.payLater);
    setLaterDays(next.payLaterMaxDays);
    setKeys({ consumerKey: "", consumerSecret: "", passkey: "" });
    setClearKeys(false);
  };

  useEffect(() => {
    let live = true;
    fetchFreshJson<ShopPaymentSettingsSummary>(`/businesses/${businessId}/payment-settings`)
      .then(
        (next) => live && next && typeof next === "object" && "payOnDelivery" in next && apply(next)
      )
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [businessId]);

  const save = async () => {
    setBusy(true);
    setStatus("");
    try {
      const next = await putJson<ShopPaymentSettingsSummary>(
        `/businesses/${businessId}/payment-settings`,
        {
          mpesa:
            kind === "none"
              ? null
              : {
                  kind,
                  number,
                  accountReference: kind === "paybill" ? account : null,
                  shortcode: shortcode || null,
                  environment,
                  ...(keys.consumerKey || keys.consumerSecret || keys.passkey ? keys : {}),
                  clearKeys
                },
          payOnDelivery: onDelivery,
          payLater: later,
          payLaterMaxDays: laterDays
        }
      );
      apply(next);
      setStatus(copy.saved);
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error) || copy.failed);
    } finally {
      setBusy(false);
    }
  };

  if (settings === null) return null;
  const key = (field: keyof typeof keys, label: string) => (
    <label>
      {label}
      <input
        type="password"
        autoComplete="off"
        value={keys[field]}
        onChange={(event) => setKeys((current) => ({ ...current, [field]: event.target.value }))}
      />
    </label>
  );

  return (
    <details className="offer-composer payment-settings">
      <summary>
        <strong>{copy.title}</strong>
        <small>{copy.hint}</small>
      </summary>
      <fieldset>
        <legend>{copy.mpesa}</legend>
        <select
          aria-label={copy.mpesa}
          value={kind}
          onChange={(event) => setKind(event.target.value as typeof kind)}
        >
          <option value="none">{copy.none}</option>
          <option value="till">{copy.till}</option>
          <option value="paybill">{copy.paybill}</option>
        </select>
        {kind === "none" ? null : (
          <>
            <label>
              {copy.number}
              <input
                inputMode="numeric"
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            </label>
            {kind === "paybill" ? (
              <label>
                {copy.account}
                <input value={account} onChange={(event) => setAccount(event.target.value)} />
              </label>
            ) : null}
            <details className="payment-settings-stk" open={settings.mpesa?.stkEnabled}>
              <summary>{settings.mpesa?.stkEnabled ? copy.stkOn : copy.stk}</summary>
              <label>
                {copy.shortcode}
                <input
                  inputMode="numeric"
                  value={shortcode}
                  placeholder={number}
                  onChange={(event) => setShortcode(event.target.value)}
                />
              </label>
              <label>
                {copy.environment}
                <select
                  value={environment}
                  onChange={(event) => setEnvironment(event.target.value as typeof environment)}
                >
                  <option value="production">{copy.live}</option>
                  <option value="sandbox">{copy.sandbox}</option>
                </select>
              </label>
              {key("consumerKey", copy.consumerKey)}
              {key("consumerSecret", copy.consumerSecret)}
              {key("passkey", copy.passkey)}
              <small>{copy.keysHint}</small>
              {settings.mpesa?.stkEnabled ? (
                <label className="offer-check">
                  <input
                    type="checkbox"
                    checked={clearKeys}
                    onChange={(event) => setClearKeys(event.target.checked)}
                  />
                  {copy.clearKeys}
                </label>
              ) : null}
            </details>
          </>
        )}
      </fieldset>
      <label className="offer-check">
        <input
          type="checkbox"
          checked={onDelivery}
          onChange={(event) => setOnDelivery(event.target.checked)}
        />
        {copy.onDelivery}
      </label>
      <label className="offer-check">
        <input
          type="checkbox"
          checked={later}
          onChange={(event) => setLater(event.target.checked)}
        />
        {copy.later}
      </label>
      {later ? (
        <label>
          {copy.laterDays}
          <input
            type="number"
            min={1}
            max={60}
            value={laterDays}
            onChange={(event) => setLaterDays(Number(event.target.value))}
          />
        </label>
      ) : null}
      <button type="button" className="offer-send" disabled={busy} onClick={() => void save()}>
        {copy.save}
      </button>
      {status ? <p role="status">{status}</p> : null}
    </details>
  );
}
