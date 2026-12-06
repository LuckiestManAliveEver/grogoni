// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The customer page (seller canvas screen 5; docs/commerce/credit-requests.md).

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
const patchJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  patchJson: (...args: unknown[]) => patchJson(...args)
}));
vi.mock("../apps/web/src/merchant-copy", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, merchantLanguage: () => "en" as const };
});

const { CustomerProfile } = await import("../apps/web/src/CustomerProfile");

const profile = (status: "pending" | "approved") => ({
  customer: {
    id: "c1",
    businessId: "shop-a",
    name: "Mama Akinyi",
    phone: "+254700000001",
    email: null,
    linkedAccountId: null,
    notes: "Delivery before 9am\nPays M-Pesa on Fridays",
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z"
  },
  orderCount: 12,
  lastOrderAt: "2026-12-01T00:00:00.000Z",
  spend30d: 4200,
  usualWeekday: 1,
  topItems: [
    { productId: "p1", productName: "Unga", quantity: 20 },
    { productId: "p2", productName: "Sukari", quantity: 10 }
  ],
  balanceDue: 1500,
  credit: { approved: 6, paidOnTime: 6, paidLate: 0, overdue: 0, declined: 0 },
  creditRequests: [
    {
      id: "cr-1",
      businessId: "shop-a",
      customerId: "c1",
      customerName: "Mama Akinyi",
      invoiceId: null,
      buyerAccountId: null,
      amount: 1500,
      dueAt: "2026-12-13T00:00:00.000Z",
      status,
      requestedBy: "buyer",
      note: null,
      decidedAt: null,
      decidedByUserId: null,
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z"
    }
  ]
});

describe("customer page", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    for (const mock of [fetchFreshJson, postJson, patchJson]) mock.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;

  it("shows habits, notes and what they owe, and decides a waiting pay-later request", async () => {
    fetchFreshJson
      .mockResolvedValueOnce(profile("pending"))
      .mockResolvedValueOnce(profile("approved"));
    postJson.mockResolvedValue({});
    await act(async () =>
      root.render(<CustomerProfile businessId="shop-a" customerId="c1" onBack={vi.fn()} />)
    );
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-a/customers/c1/profile");
    expect(host.textContent).toContain("Mama Akinyi");
    expect(host.textContent).toContain("Monday");
    expect(host.textContent).toContain("Buys Unga, Sukari most often");
    expect(host.textContent).toContain("Paid on time 6 of 6 times");
    expect(host.textContent).toContain("Pays M-Pesa on Fridays");
    expect(host.textContent).toContain("Waiting for you");
    await act(async () => button("Allow").click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/credit-requests/cr-1/decision", {
      decision: "approve"
    });
    expect(host.textContent).toContain("Allowed");
  });

  it("saves what the helper should remember in the customer's notes", async () => {
    fetchFreshJson.mockResolvedValue(profile("approved"));
    patchJson.mockResolvedValue({});
    await act(async () =>
      root.render(<CustomerProfile businessId="shop-a" customerId="c1" onBack={vi.fn()} />)
    );
    await act(async () => button("Edit what it remembers").click());
    const area = host.querySelector("textarea")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(area, "Likes Pembe brand");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    expect(patchJson).toHaveBeenCalledWith("/businesses/shop-a/customers/c1", {
      name: "Mama Akinyi",
      phone: "+254700000001",
      email: null,
      notes: "Likes Pembe brand"
    });
  });
});
