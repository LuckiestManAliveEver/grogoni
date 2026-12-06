import type {
  CreditRequestSummary,
  CustomerCreditRecord,
  CustomerProfileSummary,
  CustomerSummary,
  InvoiceSummary,
  PaymentSummary
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";

/**
 * Pay later (mkopo) and the customer page (docs/commerce/credit-requests.md). Pure: the store
 * holds the records and checks who may act; these functions validate input and derive the
 * customer's history from orders and payments that already exist.
 */

export const creditLimits = {
  /** A promise further away than this is not "pay later", it is a loan. */
  maxDays: 60,
  maxNoteLength: 280,
  /** Requests shown on a customer page. */
  historyShown: 10
} as const;

export function parseCreditRequestInput(body: Record<string, unknown>, now: Date) {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000)
    throw new Cp2Error(400, "credit_amount_invalid", "Enter the amount to pay later.");
  const due = typeof body.dueAt === "string" ? Date.parse(body.dueAt) : NaN;
  const days = (due - now.getTime()) / 86_400_000;
  if (!Number.isFinite(due) || days <= 0 || days > creditLimits.maxDays)
    throw new Cp2Error(
      400,
      "credit_due_invalid",
      `Choose a pay-by date within ${creditLimits.maxDays} days.`
    );
  const note =
    typeof body.note === "string" && body.note.trim()
      ? body.note.trim().slice(0, creditLimits.maxNoteLength)
      : null;
  const optionalId = (value: unknown, field: string) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || !value.trim())
      throw new Cp2Error(400, `${field}_invalid`, `Invalid ${field}.`);
    return value;
  };
  return {
    amount: Math.round(amount * 100) / 100,
    dueAt: new Date(due).toISOString(),
    note,
    customerId: optionalId(body.customerId, "customerId"),
    invoiceId: optionalId(body.invoiceId, "invoiceId")
  };
}

/** Paid in full by `at`: payments on the invoice up to that moment cover its total. */
function paidBy(invoice: InvoiceSummary, payments: PaymentSummary[], at: number | null): boolean {
  const paid = payments
    .filter(
      (payment) =>
        payment.invoiceId === invoice.id && (at === null || Date.parse(payment.createdAt) <= at)
    )
    .reduce((total, payment) => total + payment.amount, 0);
  return paid + 0.005 >= invoice.total;
}

export function creditRecord(input: {
  requests: CreditRequestSummary[];
  invoices: Map<string, InvoiceSummary>;
  payments: PaymentSummary[];
  now: Date;
}): CustomerCreditRecord {
  const record: CustomerCreditRecord = {
    approved: 0,
    paidOnTime: 0,
    paidLate: 0,
    overdue: 0,
    declined: 0
  };
  for (const request of input.requests) {
    if (request.status === "declined") record.declined += 1;
    if (request.status !== "approved") continue;
    record.approved += 1;
    const invoice = request.invoiceId ? input.invoices.get(request.invoiceId) : undefined;
    if (!invoice) continue;
    const due = Date.parse(request.dueAt);
    if (paidBy(invoice, input.payments, due)) record.paidOnTime += 1;
    else if (paidBy(invoice, input.payments, null)) record.paidLate += 1;
    else if (due < input.now.getTime()) record.overdue += 1;
  }
  return record;
}

export function customerProfile(input: {
  customer: CustomerSummary;
  invoices: InvoiceSummary[];
  payments: PaymentSummary[];
  requests: CreditRequestSummary[];
  now: Date;
}): CustomerProfileSummary {
  const orders = input.invoices
    .filter((invoice) => invoice.customerId === input.customer.id)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const monthAgo = input.now.getTime() - 30 * 86_400_000;
  const spend30d = orders
    .filter((invoice) => Date.parse(invoice.createdAt) >= monthAgo)
    .reduce((total, invoice) => total + invoice.total, 0);
  const weekdays = new Array<number>(7).fill(0);
  for (const order of orders) weekdays[new Date(order.createdAt).getUTCDay()]! += 1;
  const top = Math.max(...weekdays);
  const usualWeekday =
    orders.length >= 3 && top >= 2 && weekdays.filter((count) => count === top).length === 1
      ? weekdays.indexOf(top)
      : null;
  const items = new Map<string, { productId: string; productName: string; quantity: number }>();
  for (const order of orders.slice(0, 20))
    for (const item of order.items) {
      const entry = items.get(item.productId) ?? {
        productId: item.productId,
        productName: item.productName,
        quantity: 0
      };
      entry.quantity += item.quantity;
      items.set(item.productId, entry);
    }
  const orderPayments = input.payments.filter((payment) =>
    orders.some((order) => order.id === payment.invoiceId)
  );
  const balanceDue = orders.reduce((total, order) => {
    const paid = orderPayments
      .filter((payment) => payment.invoiceId === order.id)
      .reduce((sum, payment) => sum + payment.amount, 0);
    return order.status === "confirmed" ? total + Math.max(0, order.total - paid) : total;
  }, 0);
  const requests = input.requests
    .filter((request) => request.customerId === input.customer.id)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return {
    customer: input.customer,
    orderCount: orders.length,
    lastOrderAt: orders[0]?.createdAt ?? null,
    spend30d: Math.round(spend30d * 100) / 100,
    usualWeekday,
    topItems: [...items.values()].sort((left, right) => right.quantity - left.quantity).slice(0, 3),
    balanceDue: Math.round(balanceDue * 100) / 100,
    credit: creditRecord({
      requests,
      invoices: new Map(orders.map((order) => [order.id, order])),
      payments: orderPayments,
      now: input.now
    }),
    creditRequests: requests.slice(0, creditLimits.historyShown)
  };
}

export function isCreditRequestRecord(value: unknown): value is CreditRequestSummary {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.businessId === "string" &&
    typeof record.amount === "number" &&
    typeof record.dueAt === "string" &&
    (record.status === "pending" || record.status === "approved" || record.status === "declined")
  );
}
