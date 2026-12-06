import { describe, expect, it, vi } from "vitest";

import {
  createDarajaGateway,
  darajaTimestamp,
  normalizeMpesaPhone,
  parseStkCallback
} from "./mpesa-daraja.js";

describe("M-Pesa Daraja", () => {
  it("normalizes Kenyan mobile numbers", () => {
    expect(normalizeMpesaPhone("0712 345 678")).toBe("254712345678");
    expect(normalizeMpesaPhone("+254 712-345-678")).toBe("254712345678");
    expect(normalizeMpesaPhone("0110345678")).toBe("254110345678");
    expect(normalizeMpesaPhone("0212345678")).toBeNull();
    expect(normalizeMpesaPhone("12345")).toBeNull();
  });

  it("stamps Nairobi time", () => {
    expect(darajaTimestamp(new Date("2026-12-06T21:30:05Z"))).toBe("20261207003005");
  });

  it("asks for a token, then pushes a buy-goods prompt into the till", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth/"))
        return Response.json({ access_token: "tok", expires_in: "3599" });
      return Response.json({
        ResponseCode: "0",
        MerchantRequestID: "m-1",
        CheckoutRequestID: "ws_CO_1",
        CustomerMessage: "Success. Request accepted for processing",
        echo: JSON.parse(String(init?.body))
      });
    });
    const gateway = createDarajaGateway(fetchImpl as unknown as typeof fetch);
    const config = {
      environment: "sandbox" as const,
      consumerKey: "key",
      consumerSecret: "secret",
      passkey: "pass",
      shortcode: "174379",
      kind: "till" as const,
      till: "5551234"
    };
    const request = {
      phone: "254712345678",
      amount: 299.5,
      accountReference: "INV-000123-LONG",
      description: "Duka la Mama Akinyi",
      callbackUrl: "https://api.example/cb/x",
      now: new Date("2026-12-06T07:00:00Z")
    };
    await expect(gateway.stkPush(config, request)).resolves.toMatchObject({
      checkoutRequestId: "ws_CO_1"
    });
    await gateway.stkPush(config, request);
    expect(fetchImpl.mock.calls.filter(([url]) => String(url).includes("/oauth/"))).toHaveLength(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[1]![1]!.body));
    expect(body).toMatchObject({
      BusinessShortCode: "174379",
      TransactionType: "CustomerBuyGoodsOnline",
      Amount: 300,
      PartyA: "254712345678",
      PartyB: "5551234",
      AccountReference: "INV-000123-L",
      Timestamp: "20261206100000"
    });
    expect(Buffer.from(body.Password, "base64").toString()).toBe("174379pass20261206100000");
  });

  it("reports refused keys and refused prompts", async () => {
    const refused = createDarajaGateway(
      (async () => new Response("no", { status: 400 })) as unknown as typeof fetch
    );
    const config = {
      environment: "production" as const,
      consumerKey: "k",
      consumerSecret: "s",
      passkey: "p",
      shortcode: "600000",
      kind: "paybill" as const,
      till: null
    };
    const request = {
      phone: "254712345678",
      amount: 10,
      accountReference: "A",
      description: "B",
      callbackUrl: "https://x",
      now: new Date()
    };
    await expect(refused.stkPush(config, request)).rejects.toMatchObject({
      code: "mpesa_keys_rejected"
    });
  });

  it("reads Daraja's callback", () => {
    expect(
      parseStkCallback({
        Body: {
          stkCallback: {
            MerchantRequestID: "m-1",
            CheckoutRequestID: "ws_CO_1",
            ResultCode: 0,
            ResultDesc: "The service request is processed successfully.",
            CallbackMetadata: {
              Item: [
                { Name: "Amount", Value: 300 },
                { Name: "MpesaReceiptNumber", Value: "TLK1X2Y3Z4" },
                { Name: "PhoneNumber", Value: 254712345678 }
              ]
            }
          }
        }
      })
    ).toEqual({
      checkoutRequestId: "ws_CO_1",
      resultCode: 0,
      resultDesc: "The service request is processed successfully.",
      amount: 300,
      receipt: "TLK1X2Y3Z4"
    });
    expect(parseStkCallback({ Body: {} })).toBeNull();
  });
});
