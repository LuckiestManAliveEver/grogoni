import type {
  ConversationChannelSummary,
  ConversationMessageSummary,
  InvoiceSummary,
  MerchantBriefing,
  PaymentSummary
} from "@grogoni/shared-types";

/**
 * Leo's "while you were away" briefing (docs/frontend/merchant-shell.md): what the shop's helper
 * and its customers did since the owner last looked. Pure: the store passes this business's
 * records, already authorized. Counts only; message text never leaves the conversations.
 */

/** A briefing never looks further back than this, however long the owner was away. */
export const briefingMaxWindowMs = 7 * 24 * 60 * 60_000;
/** Without a `since`, the briefing covers the last twelve hours (a night). */
export const briefingDefaultWindowMs = 12 * 60 * 60_000;

export function briefingSince(since: string | undefined, now: Date): Date {
  const parsed = since ? Date.parse(since) : NaN;
  const floor = now.getTime() - briefingMaxWindowMs;
  if (!Number.isFinite(parsed)) return new Date(now.getTime() - briefingDefaultWindowMs);
  return new Date(Math.min(now.getTime(), Math.max(floor, parsed)));
}

export function buildMerchantBriefing(input: {
  businessId: string;
  since: Date;
  now: Date;
  channels: Iterable<ConversationChannelSummary>;
  messages: Iterable<ConversationMessageSummary>;
  invoices: Iterable<InvoiceSummary>;
  payments: Iterable<PaymentSummary>;
}): MerchantBriefing {
  const from = input.since.getTime();
  const within = (at: string) => {
    const time = Date.parse(at);
    return time >= from && time <= input.now.getTime();
  };
  const customerConversations = new Set<string>();
  for (const channel of input.channels)
    if (channel.businessId === input.businessId) customerConversations.add(channel.conversationId);

  const answered = new Set<string>();
  const talking = new Set<string>();
  let helperReplies = 0;
  for (const message of input.messages) {
    if (!customerConversations.has(message.conversationId) || message.deletedAt) continue;
    if (!within(message.createdAt)) continue;
    if (message.author === "agent") {
      helperReplies += 1;
      answered.add(message.conversationId);
    } else if (message.direction === "inbound") talking.add(message.conversationId);
  }

  let newOrders = 0;
  let unconfirmedOrders = 0;
  for (const invoice of input.invoices) {
    if (invoice.businessId !== input.businessId || !within(invoice.createdAt)) continue;
    newOrders += 1;
    if (invoice.status === "draft" && !invoice.requestAnswer) unconfirmedOrders += 1;
  }

  let paidAmount = 0;
  const paidInvoices = new Set<string>();
  for (const payment of input.payments) {
    if (payment.businessId !== input.businessId || !within(payment.createdAt)) continue;
    paidAmount += payment.amount;
    paidInvoices.add(payment.invoiceId);
  }

  return {
    businessId: input.businessId,
    since: input.since.toISOString(),
    until: input.now.toISOString(),
    customersAnswered: answered.size,
    helperReplies,
    customersWriting: talking.size,
    newOrders,
    unconfirmedOrders,
    paidOrders: paidInvoices.size,
    paidAmount: Math.round(paidAmount * 100) / 100
  };
}
