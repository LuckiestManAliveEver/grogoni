/**
 * Shop pages (docs/commerce/shop-pages.md): single pages a shop's helpers make - a weekly report,
 * a stock count - that open from one link without the app. A page is a snapshot taken when it is
 * made, holding totals and product counts only: never a customer's name or a debtor.
 */

export type ShopPageKind = "weekly-report" | "stock-count";

/** The helper a page kind belongs to (Dots keeps the book, Instinct watches the stock). */
export const shopPageMaker: Record<ShopPageKind, "dots" | "instinct"> = {
  "weekly-report": "dots",
  "stock-count": "instinct"
};

export interface WeeklyReportPageContent {
  kind: "weekly-report";
  invoiceCount: number;
  grossSales: number;
  collectedTotal: number;
  outstandingTotal: number;
  /** How many customers owe, and how much in all; never who. */
  debtorCount: number;
  productCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  /**
   * The last seven days (Nairobi dates, oldest first), from confirmed orders: what each day sold.
   * Absent on pages made before it existed.
   */
  days?: { date: string; total: number; orders: number }[];
  /** The week's best sellers by quantity: product names only, never who bought them. */
  topProducts?: { name: string; quantity: number }[];
}

export interface StockCountPageContent {
  kind: "stock-count";
  items: { name: string; unit: string; onHand: number; low: boolean }[];
}

export type ShopPageContent = WeeklyReportPageContent | StockCountPageContent;

/** A page on the owner's shelf. `path` is present only in the answer that made the link. */
export interface ShopPageSummary {
  id: string;
  businessId: string;
  kind: ShopPageKind;
  madeBy: "dots" | "instinct";
  createdAt: string;
  /** Null once the owner stopped sharing it: the old link no longer opens. */
  sharedSince: string | null;
  /** How many browsers opened it (each counts once), and when it was last opened. */
  opens: number;
  lastOpenedAt: string | null;
  path?: string;
}

/** What anyone holding the link sees. */
export interface PublicShopPage {
  kind: ShopPageKind;
  shopName: string;
  madeBy: "dots" | "instinct";
  createdAt: string;
  content: ShopPageContent;
}

export const shopPageListLimit = 50;
