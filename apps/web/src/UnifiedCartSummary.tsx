import type { BuyResultSourceKind } from "@grogoni/shared-types";

import { buyerCopy } from "./buyer-copy";
import { formatMoney } from "./formatters";

export interface UnifiedCartItem {
  cartItemId: string;
  sourceKind: BuyResultSourceKind;
  sourceId: string;
  sourceLabel: string;
  title: string;
  price: number | null;
  quantity: number;
}

/**
 * The basket grouped by shop (customer canvas screen 4) - never flattened into anonymous lines, so
 * the buyer always sees which shop or contact each item comes from, what each one comes to, and
 * that each shop gets its own order.
 */
export default function UnifiedCartSummary(props: {
  items: UnifiedCartItem[];
  isCheckingOut: boolean;
  onRemove: (cartItemId: string) => void;
  onCheckout: () => void;
}) {
  const copy = buyerCopy().basket;
  const groups = new Map<string, UnifiedCartItem[]>();
  for (const item of props.items) {
    const key = `${item.sourceKind}:${item.sourceId}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const sum = (items: readonly UnifiedCartItem[]) =>
    items.reduce((total, item) => total + (item.price ?? 0) * item.quantity, 0);
  const hasUnknownPrices = props.items.some((item) => item.price === null);
  const count = props.items.reduce((total, item) => total + item.quantity, 0);

  return (
    <section className="record-form unified-cart-summary" aria-label={copy.title}>
      <div className="section-heading">
        <p className="eyebrow">{copy.title}</p>
        <h3>{copy.count(count, groups.size)}</h3>
        {groups.size > 1 ? <p className="cart-each-shop">{copy.eachShop}</p> : null}
      </div>
      {[...groups.entries()].map(([key, group]) => (
        <div className="cart-source-group" key={key} data-source-kind={group[0]!.sourceKind}>
          <div className="cart-source-heading">
            <strong>{group[0]!.sourceLabel}</strong>
            {group[0]!.sourceKind === "contact" ? (
              <span className="buy-source-badge buy-source-contact">{copy.contacts}</span>
            ) : null}
          </div>
          {group.map((item) => (
            <div className="cart-item-row" key={item.cartItemId}>
              <span
                className={`cart-item-thumb cart-item-thumb-${item.sourceKind}`}
                aria-hidden="true"
              >
                {item.title.trim().slice(0, 1).toUpperCase()}
              </span>
              <span className="cart-item-copy">
                <strong>
                  {item.title} × {item.quantity}
                </strong>
              </span>
              <span className="cart-item-price">
                {item.price === null ? copy.priceLater : formatMoney(item.price * item.quantity)}
              </span>
              <button
                type="button"
                className="secondary"
                aria-label={copy.remove(item.title)}
                onClick={() => props.onRemove(item.cartItemId)}
              >
                ×
              </button>
            </div>
          ))}
          {groups.size > 1 ? (
            <div className="cart-subtotal-row">
              <span>{copy.subtotal}</span>
              <span>{formatMoney(sum(group))}</span>
            </div>
          ) : null}
        </div>
      ))}
      <div className="cart-total-row">
        <strong>{hasUnknownPrices ? copy.knownTotal : copy.total}</strong>
        <strong>{formatMoney(sum(props.items))}</strong>
      </div>
      <button
        type="button"
        disabled={props.isCheckingOut || props.items.length === 0}
        onClick={props.onCheckout}
      >
        {props.isCheckingOut ? copy.checkingOut : copy.checkout}
      </button>
    </section>
  );
}
