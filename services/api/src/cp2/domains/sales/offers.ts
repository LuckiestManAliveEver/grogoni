import type {
  ChannelEndpointSummary,
  ChannelProvider,
  CustomerSummary,
  InvoiceSummary,
  OfferAudience,
  OfferAudienceFilter,
  PaymentSummary
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";

/**
 * Offers to the right people (seller canvas screen 6, docs/commerce/offers.md): the owner picks
 * who should hear an offer by what they did (bought a product recently, owe money, stopped
 * buying) and sees who will get it, and on which channel, before anything is sent. Pure: the
 * store authorizes, loads the shop's records and sends through the ordinary channel path.
 */

export const offerLimits = {
  /** One offer reaches at most this many customers: a shop, not a mass-messaging tool. */
  maxRecipients: 100,
  maxTextLength: 1000,
  maxDays: 365
} as const;

export function parseOfferFilter(value: unknown): OfferAudienceFilter {
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const days = (raw: unknown, fallback: number | null) => {
    if (raw === undefined || raw === null || raw === "") return fallback;
    const number = Number(raw);
    if (!Number.isInteger(number) || number < 1 || number > offerLimits.maxDays)
      throw new Cp2Error(
        400,
        "offer_days_invalid",
        `Choose between 1 and ${offerLimits.maxDays} days.`
      );
    return number;
  };
  const productId =
    typeof body.productId === "string" && body.productId.trim() ? body.productId.trim() : null;
  return {
    productId,
    withinDays: days(body.withinDays, 30)!,
    owes: body.owes === true,
    lapsedDays: days(body.lapsedDays, null)
  };
}

export function parseOfferText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > offerLimits.maxTextLength)
    throw new Cp2Error(
      400,
      "offer_text_invalid",
      `Write the offer in at most ${offerLimits.maxTextLength} characters.`
    );
  return text;
}

/** The channel this customer last used with the shop, else SMS to their phone, else none. */
export function offerChannel(
  customer: CustomerSummary,
  endpoints: readonly ChannelEndpointSummary[]
): ChannelProvider | null {
  const usable = endpoints
    .filter(
      (endpoint) =>
        endpoint.customerId === customer.id &&
        endpoint.status === "available" &&
        endpoint.authorized &&
        endpoint.capabilities.includes("CAN_SEND")
    )
    .sort((left, right) =>
      (right.lastInboundAt ?? right.lastOutboundAt ?? "").localeCompare(
        left.lastInboundAt ?? left.lastOutboundAt ?? ""
      )
    );
  if (usable[0]) return usable[0].provider;
  return customer.phone ? "native_sms" : null;
}

export function selectOfferAudience(input: {
  customers: readonly CustomerSummary[];
  invoices: readonly InvoiceSummary[];
  payments: readonly PaymentSummary[];
  endpoints: readonly ChannelEndpointSummary[];
  filter: OfferAudienceFilter;
  now: Date;
}): OfferAudience {
  const since = input.now.getTime() - input.filter.withinDays * 86_400_000;
  const lapsedBefore =
    input.filter.lapsedDays === null
      ? null
      : input.now.getTime() - input.filter.lapsedDays * 86_400_000;
  const paid = new Map<string, number>();
  for (const payment of input.payments)
    paid.set(payment.invoiceId, (paid.get(payment.invoiceId) ?? 0) + payment.amount);
  const matched = input.customers.filter((customer) => {
    const orders = input.invoices.filter(
      (invoice) => invoice.customerId === customer.id && invoice.status === "confirmed"
    );
    if (
      input.filter.productId !== null &&
      !orders.some(
        (order) =>
          Date.parse(order.createdAt) >= since &&
          order.items.some((item) => item.productId === input.filter.productId)
      )
    )
      return false;
    if (
      input.filter.owes &&
      !orders.some((order) => order.total - (paid.get(order.id) ?? 0) > 0.005)
    )
      return false;
    if (lapsedBefore !== null) {
      const last = Math.max(0, ...orders.map((order) => Date.parse(order.createdAt)));
      if (last === 0 || last > lapsedBefore) return false;
    }
    return true;
  });
  const recipients = matched
    .map((customer) => ({
      customerId: customer.id,
      name: customer.name,
      channel: offerChannel(customer, input.endpoints)
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const reachable = recipients.flatMap((recipient) =>
    recipient.channel === null ? [] : [{ ...recipient, channel: recipient.channel }]
  );
  const byChannel: Partial<Record<ChannelProvider, number>> = {};
  for (const recipient of reachable.slice(0, offerLimits.maxRecipients))
    byChannel[recipient.channel] = (byChannel[recipient.channel] ?? 0) + 1;
  return {
    filter: input.filter,
    recipients: reachable.slice(0, offerLimits.maxRecipients),
    byChannel,
    unreachable: recipients.length - reachable.length,
    overLimit: Math.max(0, reachable.length - offerLimits.maxRecipients),
    limit: offerLimits.maxRecipients
  };
}
