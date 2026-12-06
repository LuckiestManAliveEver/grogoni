import { describe, expect, it, vi } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";

// Made-up Daraja keys, built at runtime so no key-like literal sits in the repository.
const fakeDaraja = {
  consumerKey: ["test", "consumer", "key"].join("-"),
  consumerSecret: ["test", "consumer", "secret"].join("-"),
  passkey: ["test", "pass", "key"].join("-")
};

describe("order tracking and pay links", () => {
  it("lets a buyer follow an order, and anyone with a pay link pay one invoice", async () => {
    const stkPush = vi.fn(async () => ({
      merchantRequestId: "m-1",
      checkoutRequestId: "ws_CO_9",
      customerMessage: "ok"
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
      const owner = await signUp("254700009921");
      const buyer = await signUp("254700009922");
      const stranger = await signUp("254700009923");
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
        await call("POST", "/businesses", owner, { name: "Fuata Shop", language: "sw" })
      ).json().business.id as string;
      const base = `/businesses/${businessId}`;
      await call("POST", `${base}/products`, owner, {
        name: "Maziwa Fresha 500ml",
        quantity: 20,
        sellingPrice: 60
      });

      // Tracking: placed, then accepted when the shop confirms, then paid.
      const result = (await call("GET", "/buy/search?query=fresha", buyer)).json().results[0];
      const orderId = (
        await call("POST", "/buy/checkout", buyer, { items: [{ ...result, quantity: 3 }] })
      ).json().handoffs[0].orderId as string;
      const detail = async () => (await call("GET", `/buy/orders/${orderId}`, buyer)).json();
      expect(await detail()).toMatchObject({
        businessName: "Fuata Shop",
        status: "requested",
        total: 180,
        balance: 180,
        items: [{ title: "Maziwa Fresha 500ml", quantity: 3, unitPrice: 60, lineTotal: 180 }],
        steps: [
          { key: "placed", at: expect.any(String) },
          { key: "accepted", at: null },
          { key: "paid", at: null },
          { key: "delivered", at: null }
        ],
        ended: null,
        reorder: [expect.objectContaining({ title: "Maziwa Fresha 500ml", quantity: 3, price: 60 })]
      });
      expect((await call("GET", `/buy/orders/${orderId}`, stranger)).statusCode).toBe(404);
      const invoice = (await call("GET", `${base}/invoices`, owner)).json()[0];
      await call("POST", `${base}/invoices/${invoice.id}/confirm`, owner, {});
      await call("POST", `${base}/payments`, owner, {
        invoiceId: invoice.id,
        amount: 180,
        method: "cash"
      });
      const tracked = await detail();
      expect(tracked.steps.map((step: { at: string | null }) => step.at !== null)).toEqual([
        true,
        true,
        true,
        false
      ]);
      expect(tracked.payments).toEqual([expect.objectContaining({ method: "cash", amount: 180 })]);

      // A pay link for an order made in a WhatsApp chat (no buyer account).
      const draft = (
        await call("POST", `${base}/invoices`, owner, {
          customerName: "Mteja wa WhatsApp",
          items: [{ productId: invoice.items[0].productId, quantity: 2, unitPrice: 60 }]
        })
      ).json();
      expect((await call("POST", `${base}/invoices/${draft.id}/pay-link`, owner)).statusCode).toBe(
        409
      );
      await call("POST", `${base}/invoices/${draft.id}/confirm`, owner, {});
      expect(
        (await call("POST", `${base}/invoices/${draft.id}/pay-link`, stranger)).statusCode
      ).toBeGreaterThanOrEqual(403);
      const link = await call("POST", `${base}/invoices/${draft.id}/pay-link`, owner);
      expect(link.statusCode, link.body).toBe(200);
      const token = (link.json().path as string).replace("/pay/", "");
      expect(link.json().path).toMatch(/^\/pay\/[A-Za-z0-9_-]{30,}$/u);

      const page = await call("GET", `/public/pay/${token}`, null);
      expect(page.statusCode, page.body).toBe(200);
      expect(page.json()).toMatchObject({
        businessName: "Fuata Shop",
        total: 120,
        balance: 120,
        items: [{ title: "Maziwa Fresha 500ml", quantity: 2, lineTotal: 120 }],
        mpesa: null,
        latestMpesa: null
      });
      expect(page.body).not.toContain("Mteja wa WhatsApp");
      expect((await call("GET", "/public/pay/not-a-real-token-000000", null)).statusCode).toBe(404);
      expect(
        (await call("POST", `/public/pay/${token}/mpesa`, null, { phone: "0712345678" })).json()
          .code
      ).toBe("mpesa_not_set_up");

      await call("PUT", `${base}/payment-settings`, owner, {
        mpesa: {
          kind: "paybill",
          number: "600100",
          accountReference: "FUATA",
          ...fakeDaraja
        }
      });
      const started = await call("POST", `/public/pay/${token}/mpesa`, null, {
        phone: "0722000111"
      });
      expect(started.statusCode, started.body).toBe(200);
      expect(started.json()).toMatchObject({ status: "pending" });
      const [, request] = stkPush.mock.calls[0] as unknown as [
        unknown,
        { amount: number; accountReference: string; callbackUrl: string }
      ];
      expect(request).toMatchObject({ amount: 120, accountReference: "FUATA" });
      await call(
        "POST",
        `/public/payments/mpesa/callback/${request.callbackUrl.split("/").at(-1)}`,
        null,
        {
          Body: {
            stkCallback: {
              CheckoutRequestID: "ws_CO_9",
              ResultCode: 0,
              ResultDesc: "ok",
              CallbackMetadata: {
                Item: [
                  { Name: "Amount", Value: 120 },
                  { Name: "MpesaReceiptNumber", Value: "TLP9Q8R7S6" }
                ]
              }
            }
          }
        }
      );
      expect((await call("GET", `/public/pay/${token}`, null)).json()).toMatchObject({
        balance: 0,
        latestMpesa: { status: "paid", receipt: "TLP9Q8R7S6" }
      });
      expect(
        (await call("POST", `/public/pay/${token}/mpesa`, null, { phone: "0722000111" })).json()
          .code
      ).toBe("order_paid");
    } finally {
      await app.close();
    }
  });
});
