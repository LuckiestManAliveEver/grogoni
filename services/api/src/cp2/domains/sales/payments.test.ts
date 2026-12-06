import { describe, expect, it, vi } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { parsePaymentSettings, paymentSettingsSummary } from "./payment-settings.js";

const now = new Date("2026-12-06T07:00:00.000Z");
const actor = { businessId: "b1", userId: "u1", now };

// Made-up Daraja keys, built at runtime so no key-like literal sits in the repository.
const fakeDaraja = {
  consumerKey: ["test", "consumer", "key"].join("-"),
  consumerSecret: ["test", "consumer", "secret"].join("-"),
  passkey: ["test", "pass", "key"].join("-")
};

describe("payment settings", () => {
  it("keeps Daraja keys write-only and drops them when the app changes", () => {
    const first = parsePaymentSettings(
      {
        mpesa: {
          kind: "till",
          number: "555 1234",
          shortcode: "174379",
          environment: "sandbox",
          ...fakeDaraja
        },
        payLater: true,
        payLaterMaxDays: 7
      },
      undefined,
      actor
    );
    expect(first.mpesa?.keys?.consumerKey).toMatch(/^v1:/u);
    expect(JSON.stringify(first)).not.toContain(fakeDaraja.consumerSecret);
    const summary = paymentSettingsSummary("b1", first);
    expect(summary).toMatchObject({
      mpesa: { kind: "till", number: "5551234", stkEnabled: true, environment: "sandbox" },
      payOnDelivery: true,
      payLater: true,
      payLaterMaxDays: 7
    });
    expect(JSON.stringify(summary)).not.toMatch(/consumer|passkey|v1:/u);

    const kept = parsePaymentSettings(
      { mpesa: { kind: "till", number: "5551234", shortcode: "174379", environment: "sandbox" } },
      first,
      actor
    );
    expect(kept.mpesa?.keys).toEqual(first.mpesa?.keys);
    const moved = parsePaymentSettings(
      { mpesa: { kind: "till", number: "5551234", shortcode: "999999", environment: "sandbox" } },
      first,
      actor
    );
    expect(moved.mpesa?.keys).toBeNull();
    for (const bad of [
      { mpesa: { kind: "bank", number: "5551234" } },
      { mpesa: { kind: "till", number: "12" } },
      { mpesa: { kind: "paybill", number: "600000", consumerKey: fakeDaraja.consumerKey } },
      { payLaterMaxDays: 90 }
    ])
      expect(() => parsePaymentSettings(bad, undefined, actor)).toThrow();
  });
});

describe("paying an order", () => {
  it("lets a buyer pay by M-Pesa prompt, on delivery or later, as the shop allows", async () => {
    const stkPush = vi.fn(async () => ({
      merchantRequestId: "m-1",
      checkoutRequestId: "ws_CO_1",
      customerMessage: "Success. Request accepted for processing"
    }));
    const store = createCp2Store({
      mpesaGateway: { stkPush },
      mpesaCallbackBaseUrl: "https://api.grogoni.test"
    });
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
      const owner = await signUp("254700009901");
      const buyer = await signUp("254700009902");
      const other = await signUp("254700009903");
      const call = (
        method: "GET" | "POST" | "PUT",
        url: string,
        cookie: string | null,
        payload?: unknown
      ) =>
        app.inject({
          method,
          url,
          headers: cookie ? { cookie } : {},
          ...(payload === undefined ? {} : { payload: payload as object })
        });
      const businessId = (
        await call("POST", "/businesses", owner, { name: "Lipa Shop", language: "sw" })
      ).json().business.id as string;
      const base = `/businesses/${businessId}`;
      await call("POST", `${base}/products`, owner, {
        name: "Mchele Pishori 2kg",
        quantity: 10,
        sellingPrice: 300
      });
      expect((await call("GET", `${base}/payment-settings`, owner)).json()).toMatchObject({
        mpesa: null,
        payOnDelivery: true,
        payLater: false
      });

      const result = (await call("GET", "/buy/search?query=pishori", buyer)).json().results[0];
      const checkout = await call("POST", "/buy/checkout", buyer, {
        items: [{ ...result, quantity: 1 }]
      });
      expect(checkout.statusCode, checkout.body).toBe(200);
      const orderId = checkout.json().handoffs[0].orderId as string;
      const pay = `/buy/orders/${orderId}/pay`;

      const options = await call("GET", pay, buyer);
      expect(options.statusCode, options.body).toBe(200);
      expect(options.json()).toMatchObject({
        businessName: "Lipa Shop",
        balance: 300,
        confirmed: false,
        mpesa: null,
        payOnDelivery: true,
        payLater: false
      });
      expect((await call("GET", pay, other)).statusCode).toBe(404);
      expect(
        (await call("POST", `${pay}/later`, buyer, { dueAt: now.toISOString() })).statusCode
      ).toBe(409);

      const onDelivery = await call("POST", `${pay}/on-delivery`, buyer);
      expect(onDelivery.json()).toMatchObject({ choice: "on_delivery" });

      // M-Pesa waits for the shop to accept the order, and for the shop's own Daraja keys.
      expect((await call("POST", `${pay}/mpesa`, buyer, { phone: "0712345678" })).json().code).toBe(
        "order_not_confirmed"
      );
      const invoice = (await call("GET", `${base}/invoices`, owner)).json()[0];
      await call("POST", `${base}/invoices/${invoice.id}/confirm`, owner, {});
      expect((await call("POST", `${pay}/mpesa`, buyer, { phone: "0712345678" })).json().code).toBe(
        "mpesa_not_set_up"
      );
      const saved = await call("PUT", `${base}/payment-settings`, owner, {
        mpesa: {
          kind: "till",
          number: "5551234",
          shortcode: "174379",
          environment: "sandbox",
          ...fakeDaraja
        },
        payLater: true
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.body).not.toContain("consumer");
      expect(
        (await call("PUT", `${base}/payment-settings`, buyer, { payLater: false })).statusCode
      ).toBeGreaterThanOrEqual(403);

      expect((await call("POST", `${pay}/mpesa`, buyer, { phone: "12345" })).statusCode).toBe(400);
      const started = await call("POST", `${pay}/mpesa`, buyer, { phone: "0712 345 678" });
      expect(started.statusCode, started.body).toBe(200);
      expect(started.json()).toMatchObject({
        status: "pending",
        amount: 300,
        phone: "2547•••••678"
      });
      const [config, request] = stkPush.mock.calls[0] as unknown as [
        Record<string, unknown>,
        { phone: string; callbackUrl: string; amount: number }
      ];
      expect(config).toMatchObject({ consumerSecret: fakeDaraja.consumerSecret, till: "5551234" });
      expect(request).toMatchObject({ phone: "254712345678", amount: 300 });
      const token = request.callbackUrl.split("/").at(-1)!;
      expect(request.callbackUrl).toBe(
        `https://api.grogoni.test/public/payments/mpesa/callback/${token}`
      );
      // A second tap within a minute does not prompt the phone again.
      expect((await call("POST", `${pay}/mpesa`, buyer, { phone: "0712345678" })).json().id).toBe(
        started.json().id
      );
      expect(stkPush).toHaveBeenCalledTimes(1);

      const paid = {
        Body: {
          stkCallback: {
            CheckoutRequestID: "ws_CO_1",
            ResultCode: 0,
            ResultDesc: "ok",
            CallbackMetadata: {
              Item: [
                { Name: "Amount", Value: 300 },
                { Name: "MpesaReceiptNumber", Value: "TLK1X2Y3Z4" }
              ]
            }
          }
        }
      };
      expect(
        (
          await call("POST", "/public/payments/mpesa/callback/wrong-token-0000000", null, paid)
        ).json()
      ).toEqual({
        ResultCode: 0,
        ResultDesc: "Accepted"
      });
      expect(
        (await call("GET", `/buy/payments/mpesa/${started.json().id}`, buyer)).json().status
      ).toBe("pending");
      await call("POST", `/public/payments/mpesa/callback/${token}`, null, paid);
      await call("POST", `/public/payments/mpesa/callback/${token}`, null, paid);
      expect(
        (await call("GET", `/buy/payments/mpesa/${started.json().id}`, buyer)).json()
      ).toMatchObject({
        status: "paid",
        receipt: "TLK1X2Y3Z4"
      });
      expect(
        (await call("GET", `/buy/payments/mpesa/${started.json().id}`, other)).statusCode
      ).toBe(404);
      const payments = (await call("GET", `${base}/payments`, owner)).json();
      expect(payments).toEqual([
        expect.objectContaining({ method: "mpesa", amount: 300, reference: "TLK1X2Y3Z4" })
      ]);
      expect((await call("GET", pay, buyer)).json()).toMatchObject({ balance: 0, choice: "mpesa" });
      expect((await call("POST", `${pay}/mpesa`, buyer, { phone: "0712345678" })).json().code).toBe(
        "order_paid"
      );
    } finally {
      await app.close();
    }
  });

  it("sends a buyer's pay-later request to the shop", async () => {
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
      const owner = await signUp("254700009911");
      const buyer = await signUp("254700009912");
      const call = (
        method: "GET" | "POST" | "PUT",
        url: string,
        cookie: string,
        payload?: object
      ) => app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
      const businessId = (
        await call("POST", "/businesses", owner, { name: "Mkopo Mart", language: "sw" })
      ).json().business.id as string;
      const base = `/businesses/${businessId}`;
      await call("POST", `${base}/products`, owner, {
        name: "Sabuni Kipande",
        quantity: 10,
        sellingPrice: 80
      });
      await call("PUT", `${base}/payment-settings`, owner, { payLater: true, payLaterMaxDays: 7 });
      const result = (await call("GET", "/buy/search?query=sabuni", buyer)).json().results[0];
      const orderId = (
        await call("POST", "/buy/checkout", buyer, { items: [{ ...result, quantity: 2 }] })
      ).json().handoffs[0].orderId as string;
      const later = `/buy/orders/${orderId}/pay/later`;
      const in10 = new Date(Date.now() + 10 * 86_400_000).toISOString();
      const in5 = new Date(Date.now() + 5 * 86_400_000).toISOString();
      expect((await call("POST", later, buyer, { dueAt: in10 })).statusCode).toBe(400);
      const asked = await call("POST", later, buyer, { dueAt: in5, note: "Ijumaa" });
      expect(asked.statusCode, asked.body).toBe(200);
      expect(asked.json()).toMatchObject({ choice: "later", creditRequest: { status: "pending" } });
      expect((await call("POST", later, buyer, { dueAt: in5 })).statusCode).toBe(409);
      expect((await call("GET", `${base}/credit-requests?status=pending`, owner)).json()).toEqual([
        expect.objectContaining({ amount: 160, requestedBy: "buyer", note: "Ijumaa" })
      ]);
    } finally {
      await app.close();
    }
  });
});
