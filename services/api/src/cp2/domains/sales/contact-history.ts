import {
  contactHistoryOrderLimit,
  type ContactHistorySummary,
  type InvoiceSummary,
  type PaymentSummary
} from "@grogoni/shared-types";

/**
 * "Show me everything with Kamau this month" (docs/frontend/frontend.md, "Seller canvas", PR 8):
 * a shop's orders whose customer is that person or business, and what was paid against them,
 * since a date. Pure: the store passes this business's records, already authorized.
 */

/** A history never looks further back than a year. */
export const contactHistoryMaxWindowMs = 366 * 24 * 60 * 60_000;

export function contactHistorySince(since: string | undefined, now: Date): Date {
  const parsed = since ? Date.parse(since) : NaN;
  const floor = now.getTime() - contactHistoryMaxWindowMs;
  if (!Number.isFinite(parsed)) return new Date(now.getTime() - 30 * 24 * 60 * 60_000);
  return new Date(Math.min(now.getTime(), Math.max(floor, parsed)));
}

/** Lower case, accents and punctuation gone, spaces squeezed: "Duka la Kamau!" → "duka la kamau". */
export function normalizeContactName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Every word asked for appears as a word of the record's name ("kamau" matches "Duka la Kamau"). */
export function contactNameMatches(asked: string, recordName: string | null): boolean {
  if (recordName === null) return false;
  const wanted = normalizeContactName(asked).split(" ").filter(Boolean);
  if (wanted.length === 0) return false;
  const words = new Set(normalizeContactName(recordName).split(" "));
  return wanted.every((word) => words.has(word));
}

export function buildContactHistory(input: {
  businessId: string;
  name: string;
  since: Date;
  now: Date;
  invoices: Iterable<InvoiceSummary>;
  payments: Iterable<PaymentSummary>;
}): ContactHistorySummary {
  const from = input.since.getTime();
  const until = input.now.getTime();
  const within = (at: string) => {
    const time = Date.parse(at);
    return time >= from && time <= until;
  };
  const orders = [...input.invoices]
    .filter(
      (invoice) =>
        invoice.businessId === input.businessId &&
        within(invoice.createdAt) &&
        contactNameMatches(input.name, invoice.customerName)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const matched = new Set(orders.map((invoice) => invoice.id));
  let paidAmount = 0;
  for (const payment of input.payments)
    if (
      payment.businessId === input.businessId &&
      matched.has(payment.invoiceId) &&
      within(payment.createdAt)
    )
      paidAmount += payment.amount;
  return {
    businessId: input.businessId,
    name: input.name,
    since: input.since.toISOString(),
    until: input.now.toISOString(),
    orderCount: orders.length,
    orderTotal: orders.reduce((sum, invoice) => sum + invoice.total, 0),
    paidAmount,
    orders: orders.slice(0, contactHistoryOrderLimit).map((invoice) => ({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      status: invoice.status,
      total: invoice.total,
      createdAt: invoice.createdAt
    }))
  };
}
