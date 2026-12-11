import { useMemo, useState } from "react";

import type { ProductSummary } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";
import type { ChatMessage } from "./app-shell";
import { formatMoney } from "./formatters";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { AgentChip } from "./AgentChip";
import { postVoice, transcribeRecording } from "./messaging/voice-speech";
import { messageLanguage, suggestOrder } from "./order-suggestion";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./merchant-shell.css";

/**
 * "Msaidizi anapendekeza" above the composer in a shop's customer chat (seller canvas screens 3
 * and 4): when the customer's last message asks for goods or a price, the helper's draft reply
 * and order card, from this shop's catalogue (order-suggestion.ts). The owner can change the
 * quantities, put the reply in the composer, or make a draft order to confirm later. A voice
 * note is turned into text first, on the owner's tap. Nothing is sent or ordered on its own.
 */
export function HelperSuggestion({
  businessId,
  products,
  messages,
  onUseReply
}: {
  businessId: string;
  products: readonly ProductSummary[];
  messages: readonly ChatMessage[];
  onUseReply: (text: string) => void;
}) {
  const language = merchantLanguage();
  const copy = merchantCopy(language).helper;
  const last = useMemo(() => {
    const message = [...messages].reverse().find((item) => !item.deletedAt && !item.system);
    // Only a customer's message waiting for an answer gets a draft.
    return message?.author === "contact" ? message : null;
  }, [messages]);
  const voice = last?.attachments?.find((item) => item.category === "audio") ?? null;
  const [heard, setHeard] = useState<Record<string, string>>({});
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [made, setMade] = useState<{ id: string; invoiceNumber: string; total: number } | null>(
    null
  );

  const text = last
    ? [last.body, voice?.transcript ?? heard[last.id] ?? ""].filter(Boolean).join(" ").trim()
    : "";
  const suggestion = useMemo(
    () => (text ? suggestOrder(text, products, messageLanguage(text)) : null),
    [text, products]
  );
  if (last === null || dismissed === last.id) return null;

  const listenable = voice !== null && !voice.transcript && !heard[last.id] && voice.downloadUrl;
  if (suggestion === null && !listenable) return null;

  const lines = (suggestion?.lines ?? []).map((line) => ({
    ...line,
    quantity: quantities[line.productId] ?? line.quantity
  }));
  const priced = lines.every((line) => line.unitPrice !== null);
  const total = priced
    ? lines.reduce((sum, line) => sum + line.quantity * (line.unitPrice ?? 0), 0)
    : null;
  const setQuantity = (productId: string, quantity: number) =>
    setQuantities((current) => ({ ...current, [productId]: Math.max(0, quantity) }));

  const listen = async () => {
    if (!voice?.downloadUrl) return;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(voice.downloadUrl, { credentials: "include" });
      if (!response.ok) throw new Error(copy.voiceFailed);
      const transcript = await transcribeRecording(postVoice, await response.blob());
      setHeard((current) => ({ ...current, [last.id]: transcript }));
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error) || copy.voiceFailed);
    } finally {
      setBusy(false);
    }
  };

  const makeOrder = async () => {
    const items = lines
      .filter((line) => line.quantity > 0)
      .map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitPrice: line.unitPrice ?? 0
      }));
    if (items.length === 0 || !priced) return;
    setBusy(true);
    setStatus("");
    try {
      const invoice = await postJson<{ id: string; invoiceNumber?: string; total?: number }>(
        `/businesses/${encodeURIComponent(businessId)}/invoices`,
        { items, source: "GROGONI_CHAT" }
      );
      setMade({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber ?? "",
        total: invoice.total ?? 0
      });
      setStatus(copy.orderMade(invoice.invoiceNumber ?? ""));
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // Confirms the draft and puts a pay link in the reply (docs/commerce/pay-links.md).
  const sendPayLink = async () => {
    if (made === null) return;
    setBusy(true);
    setStatus("");
    try {
      const shop = `/businesses/${encodeURIComponent(businessId)}/invoices/${made.id}`;
      await postJson(`${shop}/confirm`, {});
      const link = await postJson<{ path: string }>(`${shop}/pay-link`, {});
      onUseReply(
        copy.payLinkReply(
          made.invoiceNumber,
          formatMoney(made.total),
          window.location.origin + link.path
        )
      );
      setMade(null);
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="helper-suggestion" aria-label={copy.title}>
      <header>
        <AgentChip agent="duets" language={language} short />
        <strong>{copy.title}</strong>
        <button
          type="button"
          className="helper-suggestion-dismiss"
          onClick={() => setDismissed(last.id)}
        >
          {copy.dismiss}
        </button>
      </header>
      {listenable ? (
        <button type="button" disabled={busy} onClick={() => void listen()}>
          {busy ? copy.listening : copy.listen}
        </button>
      ) : null}
      {suggestion !== null && suggestion.kind === "order" ? (
        <ul className="helper-suggestion-lines">
          {lines.map((line) => (
            <li key={line.productId} className={line.inStock < line.quantity ? "short" : undefined}>
              <span>
                {line.productName}
                {line.inStock < line.quantity ? <small>{copy.left(line.inStock)}</small> : null}
              </span>
              <span className="helper-suggestion-quantity">
                <button
                  type="button"
                  aria-label={copy.less(line.productName)}
                  onClick={() => setQuantity(line.productId, line.quantity - 1)}
                >
                  −
                </button>
                <b>{line.quantity}</b>
                <button
                  type="button"
                  aria-label={copy.more(line.productName)}
                  onClick={() => setQuantity(line.productId, line.quantity + 1)}
                >
                  +
                </button>
              </span>
            </li>
          ))}
          {total !== null ? (
            <li className="helper-suggestion-total">
              <span>{copy.total}</span>
              <b>{formatMoney(total)}</b>
            </li>
          ) : null}
        </ul>
      ) : null}
      {suggestion !== null ? <p className="helper-suggestion-reply">{suggestion.reply}</p> : null}
      {suggestion !== null ? (
        <div className="helper-suggestion-actions">
          <button type="button" className="primary" onClick={() => onUseReply(suggestion.reply)}>
            {copy.useReply}
          </button>
          {suggestion.kind === "order" ? (
            <button type="button" disabled={busy || !priced} onClick={() => void makeOrder()}>
              {copy.makeOrder}
            </button>
          ) : null}
        </div>
      ) : null}
      {made !== null ? (
        <button type="button" disabled={busy} onClick={() => void sendPayLink()}>
          {copy.payLink}
        </button>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
