import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { InvoiceSummary, PaymentSummary } from "@grogoni/shared-types";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import {
  buildContactHistory,
  contactHistorySince,
  contactNameMatches
} from "../services/api/src/cp2/domains/sales/contact-history";

// "Show me everything with Kamau this month" (docs/frontend/frontend.md, "Seller canvas", PR 8).

const now = new Date("2026-12-16T09:00:00.000Z");

function invoice(id: string, customerName: string | null, createdAt: string, total = 100) {
  return {
    id,
    businessId: "shop-a",
    invoiceNumber: `INV-${id}`,
    status: "confirmed",
    customerId: null,
    customerName,
    total,
    createdAt
  } as unknown as InvoiceSummary;
}

function payment(invoiceId: string, amount: number, createdAt: string) {
  return { businessId: "shop-a", invoiceId, amount, createdAt } as unknown as PaymentSummary;
}

describe("contact history", () => {
  it("matches every word asked as a word of the customer's name, ignoring case and accents", () => {
    expect(contactNameMatches("kamau", "Duka la Kamau")).toBe(true);
    expect(contactNameMatches("Mama Njeri", "mama njeri")).toBe(true);
    expect(contactNameMatches("Jose", "José Otieno")).toBe(true);
    expect(contactNameMatches("Kama", "Duka la Kamau")).toBe(false);
    expect(contactNameMatches("Kamau", null)).toBe(false);
    expect(contactNameMatches("  ", "Kamau")).toBe(false);
  });

  it("totals the period's matched orders, newest first, and what was paid against them", () => {
    const summary = buildContactHistory({
      businessId: "shop-a",
      name: "Kamau",
      since: new Date("2026-12-01T00:00:00.000Z"),
      now,
      invoices: [
        invoice("1", "Duka la Kamau", "2026-12-02T10:00:00.000Z", 1200),
        invoice("2", "Kamau", "2026-12-10T10:00:00.000Z", 800),
        invoice("3", "Kamau", "2026-11-20T10:00:00.000Z", 999),
        invoice("4", "Otieno", "2026-12-05T10:00:00.000Z", 50),
        { ...invoice("5", "Kamau", "2026-12-05T10:00:00.000Z"), businessId: "shop-b" }
      ],
      payments: [
        payment("1", 1000, "2026-12-03T10:00:00.000Z"),
        payment("4", 50, "2026-12-05T10:00:00.000Z"),
        payment("3", 999, "2026-12-01T10:00:00.000Z")
      ]
    });
    expect(summary).toMatchObject({
      name: "Kamau",
      orderCount: 2,
      orderTotal: 2000,
      paidAmount: 1000
    });
    expect(summary.orders.map((order) => order.invoiceId)).toEqual(["2", "1"]);
  });

  it("keeps the window to the last year, and to 30 days without a date", () => {
    expect(contactHistorySince(undefined, now).toISOString()).toBe("2026-11-16T09:00:00.000Z");
    expect(contactHistorySince("2020-01-01T00:00:00.000Z", now).getTime()).toBeGreaterThan(
      Date.parse("2025-12-01T00:00:00.000Z")
    );
    expect(contactHistorySince("2027-01-01T00:00:00.000Z", now).toISOString()).toBe(
      now.toISOString()
    );
  });

  it("is served to the shop's own members, and refuses an empty name", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await signUp(app, "254700000291");
    const stranger = await signUp(app, "254700000292");
    const shop = await app.inject({
      method: "POST",
      url: "/businesses",
      headers: { "content-type": "application/json", cookie: owner },
      payload: JSON.stringify({ name: "Mama Wanjiru Duka", language: "en" })
    });
    const shopId = shop.json<{ business: { id: string } }>().business.id;
    const get = (cookie: string, query: string) =>
      app.inject({
        method: "GET",
        url: `/businesses/${shopId}/history?${query}`,
        headers: { cookie }
      });

    const empty = await get(owner, "name=Kamau&since=2026-12-01T00:00:00.000Z");
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ name: "Kamau", orderCount: 0, orders: [] });
    expect((await get(owner, "name=")).statusCode).toBe(400);
    expect((await get(stranger, "name=Kamau")).statusCode).toBeGreaterThanOrEqual(403);
    await app.close();
  });
});

async function signUp(app: FastifyInstance, contact: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ method: "phone", contact, pin: "3927" })
  });
  const header = response.headers["set-cookie"];
  const cookie = Array.isArray(header) ? header[0] : header;
  if (cookie === undefined) throw new Error("Session cookie missing");
  return cookie.split(";", 1)[0] ?? cookie;
}
