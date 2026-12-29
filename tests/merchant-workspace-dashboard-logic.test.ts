import { describe, expect, it } from "vitest";

import type { InvoiceSummary } from "../apps/web/src/grogoni-application-shared";
import {
  catalogueStockStatus,
  isSameLocalDay,
  ordersToday,
  acceptedOrderCount,
  pendingOrderCount,
  revenueToday
} from "../apps/web/src/merchant-workspace-dashboard";

// Regression coverage for audit A27 ("Merchant workspace",
// docs/audits/grogoni-home-2026-09-17/audit.md): the reference's single-screen dashboard shows
// "Orders today"/"Revenue today"/"Pending"/recent orders/catalogue, but no backend aggregate is
// scoped to "today" - only all-time totals exist (BusinessReportSummary). These pure functions
// derive "today" from real per-invoice timestamps instead of a fabricated number, so they are the
// part worth testing in isolation from the component that renders them.
function invoice(overrides: Partial<InvoiceSummary> = {}): InvoiceSummary {
  return {
    id: "invoice-1",
    businessId: "business-1",
    invoiceNumber: "SK-0001",
    status: "confirmed",
    customerId: "customer-1",
    customerName: "Grace W.",
    items: [
      {
        id: "item-1",
        invoiceId: "invoice-1",
        productId: "p1",
        productName: "beans",
        quantity: 1,
        unitPrice: 100,
        lineTotal: 100
      }
    ],
    confirmedAt: "2026-09-17T09:00:00.000Z",
    createdAt: "2026-09-17T09:00:00.000Z",
    updatedAt: "2026-09-17T09:00:00.000Z",
    subtotal: 100,
    taxRate: 0,
    taxTotal: 0,
    total: 100,
    ...overrides
  };
}

const today = new Date("2026-09-17T18:00:00.000Z");
const yesterday = "2026-09-16T09:00:00.000Z";

describe("isSameLocalDay", () => {
  it("is true for the same calendar day and false for a different one", () => {
    expect(isSameLocalDay("2026-09-17T09:00:00.000Z", today)).toBe(true);
    expect(isSameLocalDay(yesterday, today)).toBe(false);
  });
});

describe("ordersToday (audit A27)", () => {
  it("counts only invoices created today, regardless of status", () => {
    const invoices = [
      invoice({ id: "1", createdAt: "2026-09-17T08:00:00.000Z" }),
      invoice({ id: "2", createdAt: "2026-09-17T20:00:00.000Z", status: "draft" }),
      invoice({ id: "3", createdAt: yesterday })
    ];
    expect(ordersToday(invoices, today)).toBe(2);
  });
});

describe("revenueToday (audit A27)", () => {
  it("only counts confirmed invoices confirmed today, excluding drafts and other days", () => {
    const invoices = [
      invoice({
        id: "1",
        status: "confirmed",
        confirmedAt: "2026-09-17T08:00:00.000Z",
        total: 4200
      }),
      invoice({
        id: "2",
        status: "draft",
        createdAt: "2026-09-17T09:00:00.000Z",
        confirmedAt: null,
        total: 1650
      }),
      invoice({ id: "3", status: "confirmed", confirmedAt: yesterday, total: 9999 })
    ];
    expect(revenueToday(invoices, today)).toBe(4200);
  });

  it("falls back to createdAt when confirmedAt is missing but the invoice is confirmed", () => {
    const invoices = [
      invoice({
        id: "1",
        status: "confirmed",
        confirmedAt: null,
        createdAt: "2026-09-17T08:00:00.000Z",
        total: 500
      })
    ];
    expect(revenueToday(invoices, today)).toBe(500);
  });
});

describe("pendingOrderCount (audit A27)", () => {
  it("counts draft invoices as pending, confirmed ones as not pending", () => {
    const invoices = [
      invoice({ id: "1", status: "draft" }),
      invoice({ id: "2", status: "draft" }),
      invoice({ id: "3", status: "confirmed" })
    ];
    expect(pendingOrderCount(invoices)).toBe(2);
  });

  it("stops counting a market request once the shop has answered it", () => {
    const invoices = [
      invoice({ id: "1", status: "draft" }),
      invoice({ id: "2", status: "draft", requestAnswer: "accepted" }),
      invoice({ id: "3", status: "draft", requestAnswer: "rejected" }),
      invoice({ id: "4", status: "confirmed", requestAnswer: "accepted" })
    ];
    expect(pendingOrderCount(invoices)).toBe(1);
    // Accepted, but not yet sold: still to hand over.
    expect(acceptedOrderCount(invoices)).toBe(1);
  });
});

describe("catalogue stock status (audit A27)", () => {
  it("matches the real backend threshold for low stock (quantity > 0 and <= 2)", () => {
    // services/api/src/cp2/store.ts:9513 - not an arbitrary client-side number.
    expect(catalogueStockStatus(0)).toBe("out-of-stock");
    expect(catalogueStockStatus(1)).toBe("low-stock");
    expect(catalogueStockStatus(2)).toBe("low-stock");
    expect(catalogueStockStatus(3)).toBe("available");
  });
});
