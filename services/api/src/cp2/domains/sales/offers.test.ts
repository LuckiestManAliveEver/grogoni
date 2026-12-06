import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { offerChannel, parseOfferFilter, selectOfferAudience } from "./offers.js";

const now = new Date("2026-12-06T07:00:00.000Z");
const day = 86_400_000;
const iso = (offsetDays: number) => new Date(now.getTime() + offsetDays * day).toISOString();

const customer = (id: string, name: string, phone: string | null = "254700000000") =>
  ({ id, businessId: "b1", name, phone }) as never;
const order = (id: string, customerId: string, daysAgo: number, productId: string, total = 100) =>
  ({
    id,
    businessId: "b1",
    customerId,
    status: "confirmed",
    total,
    createdAt: iso(-daysAgo),
    items: [{ productId, productName: productId, quantity: 1 }]
  }) as never;
const endpoint = (customerId: string, provider: string, lastInboundAt: string) =>
  ({
    customerId,
    provider,
    status: "available",
    authorized: true,
    capabilities: ["CAN_SEND"],
    lastInboundAt,
    lastOutboundAt: null
  }) as never;

describe("offers: who hears it", () => {
  it("validates the filter", () => {
    expect(parseOfferFilter({})).toEqual({
      productId: null,
      withinDays: 30,
      owes: false,
      lapsedDays: null
    });
    expect(() => parseOfferFilter({ withinDays: 0 })).toThrow();
    expect(() => parseOfferFilter({ lapsedDays: 1000 })).toThrow();
    expect(parseOfferFilter({ withinDays: "60", lapsedDays: "" })).toMatchObject({
      withinDays: 60,
      lapsedDays: null
    });
  });

  it("uses the channel the customer last wrote on, else SMS, else none", () => {
    const endpoints = [
      endpoint("c1", "telegram", iso(-5)),
      endpoint("c1", "whatsapp", iso(-1)),
      { ...(endpoint("c2", "whatsapp", iso(-1)) as object), status: "unavailable" } as never
    ];
    expect(offerChannel(customer("c1", "A"), endpoints)).toBe("whatsapp");
    expect(offerChannel(customer("c2", "B"), endpoints)).toBe("native_sms");
    expect(offerChannel(customer("c3", "C", null), endpoints)).toBeNull();
  });

  it("selects by product bought, money owed and lapsed buyers", () => {
    const customers = [
      customer("c1", "Akinyi"),
      customer("c2", "Baraka"),
      customer("c3", "Chebet", null),
      customer("c4", "Wanjiru")
    ];
    const invoices = [
      order("o1", "c1", 3, "unga"),
      order("o2", "c2", 40, "unga"),
      order("o3", "c3", 5, "unga"),
      order("o4", "c4", 50, "sukari")
    ];
    const payments = [{ invoiceId: "o1", amount: 100 }] as never;
    const select = (filter: object) =>
      selectOfferAudience({
        customers,
        invoices,
        payments,
        endpoints: [endpoint("c1", "whatsapp", iso(-1))],
        filter: parseOfferFilter(filter),
        now
      });
    const unga = select({ productId: "unga" });
    expect(unga.recipients).toEqual([{ customerId: "c1", name: "Akinyi", channel: "whatsapp" }]);
    expect(unga.unreachable).toBe(1);
    expect(select({ productId: "unga", withinDays: 60 }).byChannel).toEqual({
      whatsapp: 1,
      native_sms: 1
    });
    expect(select({ owes: true }).recipients.map((r) => r.name)).toEqual(["Baraka", "Wanjiru"]);
    expect(select({ lapsedDays: 30 }).recipients.map((r) => r.name)).toEqual(["Baraka", "Wanjiru"]);
  });
});

describe("offers: routes", () => {
  it("previews the audience and sends once per customer", async () => {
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
      const owner = await signUp("254700009701");
      const stranger = await signUp("254700009702");
      const post = (url: string, payload: object, cookie = owner) =>
        app.inject({ method: "POST", url, headers: { cookie }, payload });
      const businessId = (await post("/businesses", { name: "Offer shop", language: "sw" })).json()
        .business.id as string;
      const base = `/businesses/${businessId}`;
      const buyer = (await post(`${base}/customers`, { name: "Mama Akinyi" })).json();
      const product = (await post(`${base}/products`, { name: "Unga", quantity: 10 })).json();
      const draft = (
        await post(`${base}/invoices`, {
          customerId: buyer.id,
          items: [{ productId: product.id, quantity: 2, unitPrice: 150 }]
        })
      ).json();
      await post(`${base}/invoices/${draft.id}/confirm`, {});

      const get = (url: string, cookie = owner) =>
        app.inject({ method: "GET", url, headers: { cookie } });
      const preview = await get(`${base}/offers/audience?productId=${product.id}`);
      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json()).toMatchObject({ limit: 100, overLimit: 0 });
      const matched = preview.json().recipients.length + (preview.json().unreachable as number);
      expect(matched).toBe(1);
      expect((await get(`${base}/offers/audience?productId=nope`)).statusCode).toBe(404);
      expect((await get(`${base}/offers/audience`, stranger)).statusCode).toBeGreaterThanOrEqual(
        403
      );

      const send = await post(`${base}/offers`, {
        offerId: "offer-0001",
        filter: { productId: product.id },
        text: "Unga bei nafuu wiki hii"
      });
      expect(send.statusCode, send.body).toBe(200);
      const result = send.json();
      expect(result.offerId).toBe("offer-0001");
      expect(result.sent + result.failed.length).toBe(preview.json().recipients.length);
      expect(
        (await post(`${base}/offers`, { offerId: "x", filter: {}, text: "hi" })).statusCode
      ).toBe(400);
      expect(
        (await post(`${base}/offers`, { offerId: "offer-0002", filter: {}, text: "" })).statusCode
      ).toBe(400);
    } finally {
      await app.close();
    }
  });
});
