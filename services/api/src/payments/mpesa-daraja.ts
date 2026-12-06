/**
 * M-Pesa STK push through Safaricom's Daraja API (docs/commerce/payments.md). Each shop pays into
 * its own till or paybill with its own Daraja app, so the keys come from the shop's payment
 * settings, never from the platform. Pure but for the injected fetch.
 */

export type DarajaEnvironment = "sandbox" | "production";

export interface DarajaShopConfig {
  environment: DarajaEnvironment;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  /** The Daraja "BusinessShortCode": the paybill, or the head office/store number of a till. */
  shortcode: string;
  /** "till": CustomerBuyGoodsOnline into `till`; "paybill": CustomerPayBillOnline. */
  kind: "till" | "paybill";
  till: string | null;
}

export interface StkPushRequest {
  phone: string;
  amount: number;
  accountReference: string;
  description: string;
  callbackUrl: string;
  now: Date;
}

export interface StkPushAccepted {
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
}

export interface StkCallbackResult {
  checkoutRequestId: string;
  /** 0 is paid; anything else failed or was cancelled (1032 is the buyer cancelling). */
  resultCode: number;
  resultDesc: string;
  amount: number | null;
  receipt: string | null;
}

export interface MpesaGateway {
  stkPush(config: DarajaShopConfig, request: StkPushRequest): Promise<StkPushAccepted>;
}

export class MpesaGatewayError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const baseUrls: Record<DarajaEnvironment, string> = {
  sandbox: "https://sandbox.safaricom.co.ke",
  production: "https://api.safaricom.co.ke"
};

/** 07XX…, +2547XX…, 2547XX… or 01XX… as Daraja's 2547XXXXXXXX / 2541XXXXXXXX; else null. */
export function normalizeMpesaPhone(value: string): string | null {
  const digits = value.replace(/[\s()-]/gu, "").replace(/^\+/u, "");
  const local = /^0([17]\d{8})$/u.exec(digits)?.[1] ?? /^254([17]\d{8})$/u.exec(digits)?.[1];
  return local === undefined ? null : `254${local}`;
}

/** Daraja's yyyyMMddHHmmss in Nairobi time (UTC+3, no daylight saving). */
export function darajaTimestamp(now: Date): string {
  const nairobi = new Date(now.getTime() + 3 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${nairobi.getUTCFullYear()}${pad(nairobi.getUTCMonth() + 1)}${pad(nairobi.getUTCDate())}` +
    `${pad(nairobi.getUTCHours())}${pad(nairobi.getUTCMinutes())}${pad(nairobi.getUTCSeconds())}`
  );
}

export function createDarajaGateway(fetchImpl: typeof fetch = fetch): MpesaGateway {
  const tokens = new Map<string, { value: string; expiresAt: number }>();

  async function token(config: DarajaShopConfig, now: Date): Promise<string> {
    const key = `${config.environment}:${config.consumerKey}`;
    const cached = tokens.get(key);
    if (cached && cached.expiresAt > now.getTime() + 60_000) return cached.value;
    const response = await fetchImpl(
      `${baseUrls[config.environment]}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: {
          authorization: `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString("base64")}`
        },
        signal: AbortSignal.timeout(15_000)
      }
    );
    const body = (await response.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: string | number;
    } | null;
    if (!response.ok || typeof body?.access_token !== "string")
      throw new MpesaGatewayError(
        "mpesa_keys_rejected",
        "M-Pesa did not accept this shop's Daraja keys."
      );
    tokens.set(key, {
      value: body.access_token,
      expiresAt: now.getTime() + Number(body.expires_in ?? 3599) * 1000
    });
    return body.access_token;
  }

  return {
    async stkPush(config, request) {
      const timestamp = darajaTimestamp(request.now);
      const response = await fetchImpl(
        `${baseUrls[config.environment]}/mpesa/stkpush/v1/processrequest`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${await token(config, request.now)}`,
            "content-type": "application/json"
          },
          body: JSON.stringify({
            BusinessShortCode: config.shortcode,
            Password: Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString(
              "base64"
            ),
            Timestamp: timestamp,
            TransactionType:
              config.kind === "till" ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline",
            Amount: Math.ceil(request.amount),
            PartyA: request.phone,
            PartyB: config.kind === "till" ? (config.till ?? config.shortcode) : config.shortcode,
            PhoneNumber: request.phone,
            CallBackURL: request.callbackUrl,
            AccountReference: request.accountReference.slice(0, 12),
            TransactionDesc: request.description.slice(0, 13)
          }),
          signal: AbortSignal.timeout(20_000)
        }
      );
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok || body?.ResponseCode !== "0")
        throw new MpesaGatewayError(
          "mpesa_request_refused",
          typeof body?.errorMessage === "string"
            ? body.errorMessage
            : typeof body?.ResponseDescription === "string"
              ? body.ResponseDescription
              : "M-Pesa did not start the payment."
        );
      return {
        merchantRequestId: String(body.MerchantRequestID ?? ""),
        checkoutRequestId: String(body.CheckoutRequestID ?? ""),
        customerMessage: String(body.CustomerMessage ?? "")
      };
    }
  };
}

/** Daraja's callback body ({ Body: { stkCallback } }), or null when it is not one. */
export function parseStkCallback(value: unknown): StkCallbackResult | null {
  const callback = (value as { Body?: { stkCallback?: Record<string, unknown> } } | null)?.Body
    ?.stkCallback;
  if (!callback || typeof callback.CheckoutRequestID !== "string") return null;
  const items = (
    (callback.CallbackMetadata as { Item?: Array<{ Name?: string; Value?: unknown }> } | undefined)
      ?.Item ?? []
  ).filter((item) => typeof item?.Name === "string");
  const item = (name: string) => items.find((entry) => entry.Name === name)?.Value;
  const amount = Number(item("Amount"));
  return {
    checkoutRequestId: callback.CheckoutRequestID,
    resultCode: Number(callback.ResultCode),
    resultDesc: typeof callback.ResultDesc === "string" ? callback.ResultDesc : "",
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    receipt:
      typeof item("MpesaReceiptNumber") === "string" ? String(item("MpesaReceiptNumber")) : null
  };
}
