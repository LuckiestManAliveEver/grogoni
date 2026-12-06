import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { creditRecord, customerProfile, parseCreditRequestInput } from "./credit.js";

const now = new Date("2026-12-06T07:00:00.000Z");
const day = 86_400_000;
const iso = (offsetDays: number) => new Date(now.getTime() + offsetDays * day).toISOString();

describe("pay later: rules", () => {
  it("accepts an amount and a pay-by date within 60 days", () => {
    expect(
      parseCreditRequestInput({ amount: 1200.456, dueAt: iso(7), note: " Ijumaa " }, now)
    ).toMatchObject({ amount: 1200.46, note: "Ijumaa", customerId: null, invoiceId: null });
    for (const body of [
      { amount: 0, dueAt: iso(7) },
      { amount: 100, dueAt: iso(-1) },
      { amount: 100, dueAt: iso(61) },
      { amount: 100 }
    ])
      expect(() => parseCreditRequestInput(body, now)).toThrow();
  });

  it("counts a customer's past pay-later: on time, late, overdue and declined", () => {
    const invoice = (id: string, total: number) => [id, { id, total }] as const;
    const request = (id: string, invoiceId: string | null, dueDays: number, status = "approved") =>
      ({ id, invoiceId, dueAt: iso(dueDays), status }) as never;
    const record = creditRecord({
      requests: [
        request("on-time", "i1", -10),
        request("late", "i2", -10),
        request("overdue", "i3", -2),
        request("not-due", "i4", 5),
        request("no", null, 3, "declined")
      ],
      invoices: new Map([
        invoice("i1", 100),
        invoice("i2", 100),
        invoice("i3", 100),
        invoice("i4", 100)
      ]) as never,
      payments: [
        { invoiceId: "i1", amount: 100, createdAt: iso(-12) },
        { invoiceId: "i2", amount: 60, createdAt: iso(-12) },
        { invoiceId: "i2", amount: 40, createdAt: iso(-5) }
      ] as never,
      now
    });
    expect(record).toEqual({ approved: 4, paidOnTime: 1, paidLate: 1, overdue: 1, declined: 1 });
  });

  it("derives a customer page from their orders", () => {
    const monday = (weeksAgo: number) =>
      new Date(Date.UTC(2026, 11, 7) - weeksAgo * 7 * day).toISOString();
    const order = (id: string, createdAt: string, total: number, items: [string, number][]) =>
      ({
        id,
        businessId: "b1",
        customerId: "c1",
        status: "confirmed",
        total,
        createdAt,
        items: items.map(([name, quantity]) => ({
          productId: name,
          productName: name,
          quantity
        }))
      }) as never;
    const profile = customerProfile({
      customer: { id: "c1", businessId: "b1", name: "Mama Akinyi" } as never,
      invoices: [
        order("o1", monday(1), 500, [["Unga", 2]]),
        order("o2", monday(2), 300, [
          ["Unga", 2],
          ["Sukari", 6]
        ]),
        order("o3", monday(3), 200, [["Mafuta", 1]]),
        order("o9", monday(10), 999, [["Unga", 1]])
      ],
      payments: [{ invoiceId: "o1", amount: 500, createdAt: monday(1) }] as never,
      requests: [],
      now
    });
    expect(profile.orderCount).toBe(4);
    expect(profile.usualWeekday).toBe(1);
    expect(profile.spend30d).toBe(1000);
    expect(profile.topItems.map((item) => item.productName)).toEqual(["Sukari", "Unga", "Mafuta"]);
    expect(profile.balanceDue).toBe(1499);
  });
});

describe("pay later: routes", () => {
  it("lets the owner see, allow and decline requests with the customer's record", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const signUp = async (phone: string) => {
        const response = await app.inject({
          method: "POST",
          url: "/auth/pin/signup",
          payload: { method: "phone", contact: phone, pin: "1771" }
        });
        const header = response.headers["set-cookie"];
        return (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      };
      const owner = await signUp("254700009601");
      const stranger = await signUp("254700009602");
      const post = async (url: string, payload: object, cookie = owner) => {
        const response = await app.inject({ method: "POST", url, headers: { cookie }, payload });
        return response;
      };
      const get = (url: string, cookie = owner) =>
        app.inject({ method: "GET", url, headers: { cookie } });
      const businessId = (await post("/businesses", { name: "Mkopo shop", language: "sw" })).json()
        .business.id as string;
      const base = `/businesses/${businessId}`;
      const customer = (await post(`${base}/customers`, { name: "Mama Akinyi" })).json();
      const product = (await post(`${base}/products`, { name: "Unga", quantity: 10 })).json();
      const draft = (
        await post(`${base}/invoices`, {
          customerId: customer.id,
          items: [{ productId: product.id, quantity: 2, unitPrice: 150 }]
        })
      ).json();
      await post(`${base}/invoices/${draft.id}/confirm`, {});

      const dueAt = new Date(Date.now() + 7 * day).toISOString();
      const created = await post(`${base}/credit-requests`, {
        customerId: customer.id,
        invoiceId: draft.id,
        amount: 300,
        dueAt
      });
      expect(created.statusCode, created.body).toBe(200);
      expect(created.json()).toMatchObject({
        status: "pending",
        customerName: "Mama Akinyi",
        requestedBy: "owner"
      });
      expect((await post(`${base}/credit-requests`, { amount: 300, dueAt: "x" })).statusCode).toBe(
        400
      );

      const pending = await get(`${base}/credit-requests?status=pending`);
      expect(pending.json()).toEqual([
        expect.objectContaining({
          id: created.json().id,
          record: { approved: 0, paidOnTime: 0, paidLate: 0, overdue: 0, declined: 0 }
        })
      ]);
      expect((await get(`${base}/credit-requests`, stranger)).statusCode).toBeGreaterThanOrEqual(
        403
      );

      const decided = await post(`${base}/credit-requests/${created.json().id}/decision`, {
        decision: "approve"
      });
      expect(decided.json()).toMatchObject({ status: "approved" });
      expect(
        (
          await post(`${base}/credit-requests/${created.json().id}/decision`, {
            decision: "decline"
          })
        ).statusCode
      ).toBe(409);
      expect((await get(`${base}/credit-requests?status=pending`)).json()).toEqual([]);

      const profile = await get(`${base}/customers/${customer.id}/profile`);
      expect(profile.statusCode, profile.body).toBe(200);
      expect(profile.json()).toMatchObject({
        orderCount: 1,
        balanceDue: 300,
        credit: { approved: 1, paidOnTime: 0 },
        creditRequests: [expect.objectContaining({ status: "approved" })]
      });
    } finally {
      await app.close();
    }
  });
});
