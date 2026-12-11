import type { PublicShopPage, ShopPageKind } from "@grogoni/shared-types";

import { formatMoney } from "./formatters";

// Words for shop pages (docs/commerce/shop-pages.md). A page opens for anyone, so it reads in
// Swahili first with English under it, like the mockups.

export const shopPageTitles: Record<ShopPageKind, { sw: string; en: string }> = {
  "weekly-report": { sw: "Ripoti ya wiki", en: "Weekly report" },
  "stock-count": { sw: "Hesabu ya stock", en: "Stock count" }
};

export const shopPageCopy = {
  offline: "Nakala ya nje ya mtandao · Offline copy",
  gone: "Ukurasa huu haushirikiwi tena. · This page is no longer shared.",
  listen: "Sikiliza · Listen",
  stop: "Simamisha · Stop",
  share: "Tuma · Share",
  copied: "Kiungo kimenakiliwa · Link copied",
  sales: "Mauzo · Sales",
  weekSales: "Mauzo ya wiki · Sales this week",
  eachDay: "Kila siku · Each day",
  bestSellers: "Zilizouzwa zaidi · Best sellers",
  opens: (count: number) => (count === 1 ? "Imefunguliwa mara 1" : `Imefunguliwa mara ${count}`),
  collected: "Imelipwa · Collected",
  owed: "Madeni · Owed to you",
  owedBy: (count: number) =>
    count === 1 ? "mteja 1 · 1 customer" : `wateja ${count} · ${count} customers`,
  orders: (count: number) => `Oda ${count} · ${count} orders`,
  stock: "Stoo · Stock",
  products: (count: number) => `Bidhaa ${count} · ${count} products`,
  low: (count: number) => `Zinakaribia kuisha ${count} · ${count} running low`,
  out: (count: number) => `Zimeisha ${count} · ${count} out`,
  lowTag: "Chache · Low",
  madeBy: (name: string, when: string) => `Imeandaliwa na ${name} · Made by ${name} · ${when}`,
  homeScreen:
    "Iweke kwenye home screen kutoka menyu ya kivinjari. · Add it to your home screen from the browser menu."
};

/** Swahili short day names, Monday first (J1 = Jumatatu ... Jp = Jumapili). */
const shortDays = ["Jp", "J1", "J2", "J3", "J4", "Ij", "J5"];

export function shortDayName(date: string): string {
  return shortDays[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? date;
}

/**
 * The confirmed reply for a page a helper made from chat, with its link: the only time the link
 * is shown (docs/commerce/shop-pages.md).
 */
export function withShopPageLink(
  turn: { response: string; toolResult: unknown; plan: { toolName: string } },
  origin: string = window.location.origin
): string {
  const path = (turn.toolResult as { path?: unknown } | null)?.path;
  return turn.plan.toolName === "pages.make" && typeof path === "string"
    ? `${turn.response}\n${origin}${path}`
    : turn.response;
}

/** The week's sales and orders, from the daily totals. */
export function weekTotals(content: { days?: { total: number; orders: number }[] }) {
  return (content.days ?? []).reduce(
    (sum, day) => ({ total: sum.total + day.total, orders: sum.orders + day.orders }),
    { total: 0, orders: 0 }
  );
}

/** What "Listen" reads out: the page's numbers in Swahili. */
export function shopPageSpeech(page: PublicShopPage): string {
  const title = shopPageTitles[page.kind].sw;
  const content = page.content;
  if (content.kind === "weekly-report")
    return [
      `${title} ya ${page.shopName}.`,
      content.days === undefined
        ? `Mauzo ${formatMoney(content.grossSales)}, oda ${content.invoiceCount}.`
        : `Mauzo ya wiki ${formatMoney(weekTotals(content).total)}, oda ${weekTotals(content).orders}.`,
      content.topProducts?.[0] === undefined
        ? `Imelipwa ${formatMoney(content.collectedTotal)}.`
        : `Iliyouzwa zaidi: ${content.topProducts[0].name}.`,
      content.outstandingTotal > 0
        ? `Madeni ${formatMoney(content.outstandingTotal)} kwa wateja ${content.debtorCount}.`
        : "Hakuna madeni.",
      content.lowStockCount > 0 ? `Bidhaa ${content.lowStockCount} zinakaribia kuisha.` : ""
    ]
      .filter(Boolean)
      .join(" ");
  const low = content.items.filter((item) => item.low);
  return [
    `${title} ya ${page.shopName}. Bidhaa ${content.items.length}.`,
    low.length > 0
      ? `Zinakaribia kuisha: ${low
          .slice(0, 5)
          .map((item) => `${item.name}, ${item.onHand}`)
          .join("; ")}.`
      : "Hakuna kinachokaribia kuisha."
  ].join(" ");
}
