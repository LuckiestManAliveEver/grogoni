import type { PublicVisitorOrderStatus } from "@grogoni/shared-types";

/*
 * What a shopper ordered in the market, kept on this device (docs/frontend/market.md, "Your orders").
 * A guest has no account to look orders up under, so the list lives here and the shops' answers are
 * read with the same storefront session that placed the order. The buyer's phone is never kept.
 */
export interface MarketOrderRecord {
  id: string;
  number: string;
  shopId: string;
  shopName: string;
  items: Array<{ name: string; quantity: number }>;
  total: number;
  /** "pickup", "boda" or "lorry:<road>", as the engine keeps it. */
  delivery: string;
  at: string;
  status: PublicVisitorOrderStatus["status"];
  /** The last thing a person at the shop wrote after the order; null until they do. */
  reply: string | null;
}

export const marketOrdersStore = "grogoni.market-orders.v1";
const kept = 20;

type Store = Pick<Storage, "getItem" | "setItem">;

export function readMarketOrders(store: Store = localStorage): MarketOrderRecord[] {
  try {
    const parsed = JSON.parse(store.getItem(marketOrdersStore) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (order): order is MarketOrderRecord =>
            typeof order?.id === "string" &&
            typeof order.shopId === "string" &&
            Array.isArray(order.items) &&
            typeof order.total === "number"
        )
      : [];
  } catch {
    return [];
  }
}

export function writeMarketOrders(orders: MarketOrderRecord[], store: Store = localStorage): void {
  try {
    store.setItem(marketOrdersStore, JSON.stringify(orders.slice(0, kept)));
  } catch {
    // Full or blocked storage: the order is with the shop; only this list is lost.
  }
}

const roads: Record<string, string> = {
  mombasa: "Mombasa Road",
  thika: "Thika Road",
  waiyaki: "Waiyaki Way"
};

/** The delivery choice the engine keeps, as words the shop reads on the order. */
export function deliveryNote(delivery: string | undefined): string {
  if (delivery === "boda") return "Ordered in the market. Boda delivery.";
  if (delivery?.startsWith("lorry:")) {
    const road = delivery.slice("lorry:".length);
    return `Ordered in the market. Delivery by the shared lorry (${roads[road] ?? road}).`;
  }
  return "Ordered in the market. Pickup.";
}

/** The same choice read back from an order's note, for the shopkeeper's card. */
export function orderDelivery(note: string | null | undefined): string | null {
  if (!note?.startsWith("Ordered in the market.")) return null;
  if (note.includes("Boda delivery")) return "boda";
  const road = /shared lorry \((?:lorry:)?([^)]+)\)/u.exec(note)?.[1];
  if (road !== undefined) return roads[road] ?? road;
  return note.includes("Pickup") ? "pickup" : null;
}
