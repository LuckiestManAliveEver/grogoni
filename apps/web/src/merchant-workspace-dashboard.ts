import type { InvoiceSummary } from "./grogoni-application-shared";

/**
 * Pure, deterministic "today" numbers for Leo (SellerToday.tsx) and the seller's waiting strip,
 * first written for the merchant workspace dashboard Leo replaced (audit A27, docs/audits/
 * grogoni-home-2026-09-17/audit.md). "Orders today", "Revenue today" and "Pending" have no
 * backend equivalent that is already scoped to "today" - only all-time aggregates
 * (BusinessReportSummary) exist. Rather than add a
 * new backend aggregation for a single UI screen, this derives "today" client-side from the real
 * per-invoice timestamps the app already fetches, so every number here is real, just computed
 * differently than the all-time report.
 */

export function isSameLocalDay(isoTimestamp: string, reference: Date): boolean {
  return new Date(isoTimestamp).toDateString() === reference.toDateString();
}

export function ordersToday(invoices: InvoiceSummary[], now: Date = new Date()): number {
  return invoices.filter((invoice) => isSameLocalDay(invoice.createdAt, now)).length;
}

/** Only confirmed invoices count as revenue - a draft is not yet a sale. */
export function revenueToday(invoices: InvoiceSummary[], now: Date = new Date()): number {
  return invoices
    .filter(
      (invoice) =>
        invoice.status === "confirmed" &&
        isSameLocalDay(invoice.confirmedAt ?? invoice.createdAt, now)
    )
    .reduce((total, invoice) => total + invoice.total, 0);
}

/** "Pending" here means not yet confirmed - the one order state this app's InvoiceStatus
 * ("draft" | "confirmed") can actually distinguish, without needing separate payment-status data
 * the dashboard doesn't otherwise fetch. A market request the shop already answered is not waiting
 * for an answer, though its invoice stays a draft until the sale is confirmed. */
export function pendingOrderCount(invoices: InvoiceSummary[]): number {
  return invoices.filter((invoice) => invoice.status === "draft" && !invoice.requestAnswer).length;
}

/** Market requests the shop accepted whose sale is not confirmed yet: goods still to hand over. */
export function acceptedOrderCount(invoices: InvoiceSummary[]): number {
  return invoices.filter(
    (invoice) => invoice.status === "draft" && invoice.requestAnswer === "accepted"
  ).length;
}

export type CatalogueStockStatus = "out-of-stock" | "low-stock" | "available";

export function catalogueStockStatus(quantity: number): CatalogueStockStatus {
  if (quantity <= 0) return "out-of-stock";
  // Matches the real threshold services/api/src/cp2/store.ts uses for
  // InventoryReportSummary.lowStockCount - not an arbitrary client-side number.
  if (quantity <= 2) return "low-stock";
  return "available";
}
