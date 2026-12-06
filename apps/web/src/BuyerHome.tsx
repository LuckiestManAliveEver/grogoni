import { lazy, Suspense, useEffect, useState } from "react";
import type { BuyerBasketItem, BuyerHomeSummary, BuyResultSummary } from "@grogoni/shared-types";

import { fetchFreshJson } from "./api-helpers";
import { buyerCopy } from "./buyer-copy";
import { formatMoney } from "./formatters";
import { routes } from "./routes";
import { buyerPayCopy } from "./buyer-pay-copy";
import { loadLazyModuleWithRecovery, workspaceModuleKeys } from "./lazy-module-recovery";
// Opened only to pay: kept out of the first load (web bundle budget).
const BuyerOrderPanel = lazy(() =>
  loadLazyModuleWithRecovery(workspaceModuleKeys.buyerPay, () => import("./BuyerOrderPanel")).then(
    (module) => ({ default: module.BuyerOrderPanel })
  )
);

/** A basket line as a search result, so it joins the same cart as anything the buyer found. */
export function basketItemResult(item: BuyerBasketItem): BuyResultSummary {
  return {
    id: `catalogue:${item.agentId}:${item.productId}`,
    title: item.title,
    price: item.price,
    image: null,
    sourceKind: "catalogue",
    sourceLabel: item.sourceLabel,
    sourceId: item.agentId,
    agentId: item.agentId,
    productId: item.productId,
    statusBroadcastId: null,
    productCaptureItemId: null
  };
}

/** The signed-in buyer's Nunua home; null until it is known, or for a guest. */
export function useBuyerHome(enabled: boolean): BuyerHomeSummary | null {
  const [home, setHome] = useState<BuyerHomeSummary | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchFreshJson<BuyerHomeSummary>("/buy/home")
      .then((next) => {
        // Anything but a buyer home (an older API, a proxy page) shows nothing.
        if (live && Array.isArray(next?.shops) && Array.isArray(next.debts)) setHome(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? home : null;
}

/**
 * Nunua home (customer canvas screen 1, docs/commerce/buyer-home.md): order the last basket again
 * at today's prices, the shops the buyer uses, and what they still owe.
 */
export function BuyerHome({
  home,
  onAddToCart
}: {
  home: BuyerHomeSummary;
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
}) {
  const copy = buyerCopy().home;
  const orderCopy = buyerPayCopy().orders;
  const [added, setAdded] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const basket = home.lastBasket;
  const ready = basket?.items.filter((item) => item.available) ?? [];
  const shopsInBasket = [...new Set(basket?.items.map((item) => item.sourceLabel) ?? [])];

  if (
    basket === null &&
    home.shops.length === 0 &&
    home.debts.length === 0 &&
    (home.orders ?? []).length === 0
  )
    return <p className="buyer-home-empty">{copy.nothing}</p>;

  return (
    <section className="buyer-home" aria-label={copy.title}>
      {basket !== null && basket.items.length > 0 ? (
        <article className="buyer-again">
          <h3>{copy.again}</h3>
          <p>{copy.againHint(shopsInBasket[0] ?? "", shopsInBasket.length - 1)}</p>
          <ul>
            {basket.items.map((item) => (
              <li key={`${item.agentId}:${item.productId}`} data-available={item.available}>
                <span>
                  {item.quantity} × {item.title}
                </span>
                <span>
                  {item.available && item.price !== null
                    ? formatMoney(item.price * item.quantity)
                    : copy.gone}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={ready.length === 0 || added}
            onClick={() => {
              for (const item of ready) onAddToCart(basketItemResult(item), item.quantity);
              setAdded(true);
            }}
          >
            {added ? copy.added : copy.addAll(ready.length)}
          </button>
        </article>
      ) : null}
      {(home.orders ?? []).length > 0 ? (
        <article className="buyer-orders">
          <h3>{orderCopy.title}</h3>
          <ul>
            {home.orders.map((order) => (
              <li key={order.buyOrderId}>
                <div className="buyer-order-row">
                  <span>
                    <strong>{order.businessName}</strong>
                    <small>
                      {orderCopy.status[order.status] ?? order.status}
                      {order.invoiceNumber ? ` · ${order.invoiceNumber}` : ""}
                    </small>
                  </span>
                  <span>
                    {order.balance > 0
                      ? orderCopy.left(formatMoney(order.balance))
                      : orderCopy.paid}
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    aria-expanded={paying === order.buyOrderId}
                    onClick={() =>
                      setPaying((current) =>
                        current === order.buyOrderId ? null : order.buyOrderId
                      )
                    }
                  >
                    {paying === order.buyOrderId
                      ? orderCopy.close
                      : order.balance > 0 &&
                          order.status !== "rejected" &&
                          order.status !== "cancelled"
                        ? orderCopy.pay
                        : buyerPayCopy().order.open}
                  </button>
                </div>
                {paying === order.buyOrderId ? (
                  <Suspense fallback={null}>
                    <BuyerOrderPanel buyOrderId={order.buyOrderId} onAddToCart={onAddToCart} />
                  </Suspense>
                ) : null}
              </li>
            ))}
          </ul>
        </article>
      ) : null}
      {home.debts.length > 0 ? (
        <article className="buyer-owe">
          <h3>
            {copy.owe} {formatMoney(home.totalOwed)}
          </h3>
          <ul>
            {home.debts.map((debt) => (
              <li key={debt.invoiceId}>
                <span>{copy.oweLine(debt.businessName, debt.invoiceNumber)}</span>
                <span>{formatMoney(debt.balance)}</span>
              </li>
            ))}
          </ul>
        </article>
      ) : null}
      {home.shops.length > 0 ? (
        <article className="buyer-shops">
          <h3>{copy.shops}</h3>
          <ul>
            {home.shops.map((shop) => (
              <li key={shop.businessId}>
                <a href={routes.publicAgent(shop.agentId)}>
                  <strong>{shop.name}</strong>
                  <small>
                    {copy.orders(shop.orderCount)}
                    {shop.usualItems.length > 0
                      ? ` · ${shop.usualItems.map((item) => item.title).join(", ")}`
                      : ""}
                  </small>
                  <span>{copy.open} →</span>
                </a>
              </li>
            ))}
          </ul>
        </article>
      ) : null}
    </section>
  );
}
