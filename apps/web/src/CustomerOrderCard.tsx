import { useEffect, useMemo, useState } from "react";
import type { BuyResultSummary, ProductSummary } from "@grogoni/shared-types";

import { getJson } from "./api-helpers";
import type { ChatMessage } from "./app-shell";
import { buyerCopy } from "./buyer-copy";
import { formatMoney } from "./formatters";
import type { PublicStorefrontSummary } from "./grogoni-application-shared";
import { postVoice, transcribeRecording } from "./messaging/voice-speech";
import { messageLanguage, substituteFor, suggestOrder } from "./order-suggestion";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./merchant-shell.css";

type StorefrontProduct = PublicStorefrontSummary["products"][number];

/** A public product in the shape the order parser reads; stock is only "available or not". */
function asCatalogueProduct(product: StorefrontProduct): ProductSummary {
  return {
    id: product.id,
    name: product.name,
    unit: product.unit,
    sellingPrice: product.sellingPrice,
    quantity: product.available ? Number.MAX_SAFE_INTEGER : 0
  } as ProductSummary;
}

/**
 * "Agiza hii?" above the composer in a buyer's chat with a shop (customer canvas screen 3,
 * docs/commerce/buyer-chat-orders.md): the buyer's own last message (or voice note, turned into
 * text on their tap) read against the shop's public catalogue. Quantities can change, an item the
 * shop has run out of can be swapped for something similar it sells, and the lines go into the
 * same basket as everything else. Nothing is ordered until the buyer sends the basket.
 */
export function CustomerOrderCard({
  shopId,
  messages,
  onAddToCart
}: {
  shopId: string;
  messages: readonly ChatMessage[];
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
}) {
  const copy = buyerCopy().order;
  const [storefront, setStorefront] = useState<PublicStorefrontSummary | null>(null);
  const [heard, setHeard] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, "added" | "hidden">>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let live = true;
    getJson<PublicStorefrontSummary>(`/public/storefronts/${encodeURIComponent(shopId)}`)
      .then((next) => live && Array.isArray(next?.products) && setStorefront(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [shopId]);

  const own = useMemo(() => {
    const message = [...messages].reverse().find((item) => !item.deletedAt && !item.system);
    return message?.author === "merchant" ? message : null;
  }, [messages]);
  const voice = own?.attachments?.find((item) => item.category === "audio") ?? null;
  const text = own
    ? [own.body, voice?.transcript ?? heard[own.id] ?? ""].filter(Boolean).join(" ").trim()
    : "";
  const products = storefront?.products ?? [];
  const suggestion = useMemo(
    () =>
      text && products.length > 0
        ? suggestOrder(text, products.map(asCatalogueProduct), messageLanguage(text))
        : null,
    [text, products]
  );

  if (own === null || storefront === null || done[own.id] === "hidden") return null;
  const listenable = voice !== null && !voice.transcript && !heard[own.id] && voice.downloadUrl;
  if ((suggestion === null || suggestion.kind !== "order") && !listenable) return null;

  const lines = (suggestion?.kind === "order" ? suggestion.lines : []).map((line) => {
    const original = products.find((product) => product.id === line.productId)!;
    const swapped = products.find((product) => product.id === swaps[line.productId]);
    const product = swapped ?? original;
    return {
      key: line.productId,
      product,
      quantity: quantities[line.productId] ?? line.quantity,
      substitute: product.available ? null : substituteFor(product, products)
    };
  });
  const ready = lines.filter((line) => line.product.available);
  const priced = ready.every((line) => line.product.sellingPrice !== null);
  const total = ready.reduce(
    (sum, line) => sum + line.quantity * (line.product.sellingPrice ?? 0),
    0
  );

  const listen = async () => {
    if (!voice?.downloadUrl) return;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(voice.downloadUrl, { credentials: "include" });
      if (!response.ok) throw new Error(copy.voiceFailed);
      const transcript = await transcribeRecording(postVoice, await response.blob());
      setHeard((current) => ({ ...current, [own.id]: transcript }));
    } catch (error) {
      setStatus(getUserFacingErrorMessage(error) || copy.voiceFailed);
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    for (const line of ready)
      if (line.quantity > 0)
        onAddToCart(
          {
            id: `catalogue:${storefront.agentId}:${line.product.id}`,
            title: line.product.name,
            price: line.product.sellingPrice,
            image: line.product.image,
            sourceKind: "catalogue",
            sourceLabel: storefront.businessName,
            sourceId: storefront.agentId,
            agentId: storefront.agentId,
            productId: line.product.id,
            statusBroadcastId: null,
            productCaptureItemId: null
          },
          line.quantity
        );
    setDone((current) => ({ ...current, [own.id]: "added" }));
  };

  return (
    <section
      className="helper-suggestion customer-order-card"
      aria-label={copy.title(storefront.businessName)}
    >
      <header>
        <strong>{copy.title(storefront.businessName)}</strong>
        <button
          type="button"
          className="helper-suggestion-dismiss"
          onClick={() => setDone((current) => ({ ...current, [own.id]: "hidden" }))}
        >
          {copy.dismiss}
        </button>
      </header>
      {listenable ? (
        <button type="button" disabled={busy} onClick={() => void listen()}>
          {busy ? copy.listening : copy.listen}
        </button>
      ) : null}
      {lines.length > 0 ? (
        <ul className="helper-suggestion-lines">
          {lines.map((line) => (
            <li key={line.key} data-available={line.product.available}>
              <span>{line.product.name}</span>
              {line.product.available ? (
                <>
                  <span className="helper-suggestion-quantity">
                    <button
                      type="button"
                      aria-label={copy.less(line.product.name)}
                      onClick={() =>
                        setQuantities((current) => ({
                          ...current,
                          [line.key]: Math.max(0, line.quantity - 1)
                        }))
                      }
                    >
                      −
                    </button>
                    <span>{line.quantity}</span>
                    <button
                      type="button"
                      aria-label={copy.more(line.product.name)}
                      onClick={() =>
                        setQuantities((current) => ({ ...current, [line.key]: line.quantity + 1 }))
                      }
                    >
                      +
                    </button>
                  </span>
                  <span>
                    {line.product.sellingPrice === null
                      ? copy.noPrice
                      : formatMoney(line.product.sellingPrice * line.quantity)}
                  </span>
                </>
              ) : (
                <span className="customer-order-gone">
                  {copy.gone}
                  {line.substitute ? (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        setSwaps((current) => ({ ...current, [line.key]: line.substitute!.id }))
                      }
                    >
                      {copy.instead(line.substitute.name)}
                    </button>
                  ) : null}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {ready.length > 0 ? (
        <>
          {priced ? (
            <p className="helper-suggestion-total">
              {copy.total} <strong>{formatMoney(total)}</strong>
            </p>
          ) : null}
          <button
            type="button"
            disabled={done[own.id] === "added" || ready.every((line) => line.quantity === 0)}
            onClick={add}
          >
            {done[own.id] === "added" ? copy.added : copy.add}
          </button>
        </>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
