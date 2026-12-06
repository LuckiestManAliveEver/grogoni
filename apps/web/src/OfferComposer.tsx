import { useEffect, useState } from "react";
import type { OfferAudience, OfferSendResult, ProductSummary } from "@grogoni/shared-types";

import { fetchFreshJson, getJson, postJson } from "./api-helpers";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { merchantCopy, type MerchantLanguage } from "./merchant-copy";

/**
 * Offers to the right people (seller canvas screen 6, docs/commerce/offers.md): pick who should
 * hear it by what they did, see how many will get it and on which channel, then send. Nothing is
 * sent before the owner sees the audience.
 */
export function OfferComposer({
  businessId,
  language
}: {
  businessId: string;
  language: MerchantLanguage;
}) {
  const copy = merchantCopy(language).offer;
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [productId, setProductId] = useState("");
  const [owes, setOwes] = useState(false);
  const [lapsed, setLapsed] = useState(false);
  const [text, setText] = useState("");
  const [audience, setAudience] = useState<OfferAudience | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let live = true;
    getJson<ProductSummary[]>(`/businesses/${businessId}/products`)
      .then((list) => live && setProducts(Array.isArray(list) ? list : []))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [businessId]);

  const filter = {
    productId: productId || null,
    withinDays: 30,
    owes,
    lapsedDays: lapsed ? 30 : null
  };
  const query = new URLSearchParams({
    ...(filter.productId ? { productId: filter.productId } : {}),
    withinDays: String(filter.withinDays),
    ...(owes ? { owes: "1" } : {}),
    ...(lapsed ? { lapsedDays: "30" } : {})
  }).toString();

  useEffect(() => {
    let live = true;
    setAudience(null);
    fetchFreshJson<OfferAudience>(`/businesses/${businessId}/offers/audience?${query}`)
      .then((next) => live && setAudience(next))
      .catch((error: unknown) => live && setStatus(getUserFacingErrorMessage(error)));
    return () => {
      live = false;
    };
  }, [businessId, query]);

  const count = audience?.recipients.length ?? 0;
  const send = async () => {
    if (count === 0 || !text.trim()) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await postJson<OfferSendResult>(`/businesses/${businessId}/offers`, {
        offerId: crypto.randomUUID(),
        filter,
        text: text.trim()
      });
      setStatus(copy.sent(result.sent, result.failed.length));
      if (result.failed.length === 0) setText("");
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error) || copy.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="offer-composer">
      <summary>
        <strong>{copy.title}</strong>
        <small>{copy.hint}</small>
      </summary>
      <fieldset>
        <legend>{copy.who}</legend>
        <label>
          {copy.bought}{" "}
          <select value={productId} onChange={(event) => setProductId(event.target.value)}>
            <option value="">{copy.anyProduct}</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </select>{" "}
          {productId ? copy.within(30) : null}
        </label>
        <label className="offer-check">
          <input
            type="checkbox"
            checked={owes}
            onChange={(event) => setOwes(event.target.checked)}
          />
          {copy.owes}
        </label>
        <label className="offer-check">
          <input
            type="checkbox"
            checked={lapsed}
            onChange={(event) => setLapsed(event.target.checked)}
          />
          {copy.lapsed}
        </label>
      </fieldset>
      <div className="offer-audience" aria-live="polite">
        {audience === null ? null : count === 0 ? (
          <p>{copy.nobody}</p>
        ) : (
          <>
            <p>
              <strong>{copy.willReach(count)}</strong>
              {" · "}
              {Object.entries(audience.byChannel)
                .map(([channel, n]) => `${copy.channels[channel] ?? channel} ${n}`)
                .join(" · ")}
            </p>
            <p className="offer-names">
              {audience.recipients
                .slice(0, 6)
                .map((recipient) => recipient.name)
                .join(", ")}
              {count > 6 ? ` +${count - 6}` : ""}
            </p>
          </>
        )}
        {audience && audience.unreachable > 0 ? (
          <small>{copy.unreachable(audience.unreachable)}</small>
        ) : null}
        {audience && audience.overLimit > 0 ? (
          <small>{copy.overLimit(audience.overLimit, audience.limit)}</small>
        ) : null}
      </div>
      <label className="offer-message">
        {copy.message}
        <textarea
          rows={3}
          maxLength={1000}
          value={text}
          placeholder={copy.placeholder}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="offer-send"
        disabled={busy || count === 0 || !text.trim()}
        onClick={() => void send()}
      >
        {busy ? copy.sending : copy.send(count)}
      </button>
      {status ? <p role="status">{status}</p> : null}
    </details>
  );
}
