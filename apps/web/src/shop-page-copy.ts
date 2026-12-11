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

/** What "Listen" reads out: the page's numbers in Swahili. */
export function shopPageSpeech(page: PublicShopPage): string {
  const title = shopPageTitles[page.kind].sw;
  const content = page.content;
  if (content.kind === "weekly-report")
    return [
      `${title} ya ${page.shopName}.`,
      `Mauzo ${formatMoney(content.grossSales)}, oda ${content.invoiceCount}.`,
      `Imelipwa ${formatMoney(content.collectedTotal)}.`,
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
