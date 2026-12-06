import { createHash, randomBytes } from "node:crypto";

import type {
  BuyerPaymentChoice,
  MpesaPaymentSummary,
  ShopPaymentSettingsSummary
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";
import { decryptOAuthToken, encryptOAuthToken } from "../../secret-box.js";
import type { DarajaShopConfig } from "../../../payments/mpesa-daraja.js";

/**
 * How a shop takes money from buyers (docs/commerce/payments.md): its own M-Pesa till or paybill,
 * with its own Daraja app keys for STK push (encrypted at rest, write-only), and whether it lets
 * buyers pay on delivery or ask to pay later. Pure: the store authorizes and keeps the records.
 */

export interface ShopPaymentSettingsRecord {
  /** The business id: one record per shop. */
  id: string;
  businessId: string;
  mpesa: {
    kind: "till" | "paybill";
    number: string;
    accountReference: string | null;
    /** Daraja BusinessShortCode: the paybill, or a till's head office/store number. */
    shortcode: string;
    environment: "sandbox" | "production";
    /** Secret envelopes (secret-box.ts); null until the owner saves keys. */
    keys: { consumerKey: string; consumerSecret: string; passkey: string } | null;
  } | null;
  payOnDelivery: boolean;
  payLater: boolean;
  payLaterMaxDays: number;
  updatedAt: string;
  updatedByUserId: string;
}

export interface MpesaPaymentRecord extends MpesaPaymentSummary {
  /** The signed-in buyer who asked, or null for a pay link opened by anyone. */
  buyerAccountId: string | null;
  payLinkId?: string | null;
  checkoutRequestId: string | null;
  /** sha256 of the one-time callback token in the callback URL; the token itself is never kept. */
  callbackTokenHash: string;
}

export const defaultPaymentSettings = (businessId: string): ShopPaymentSettingsSummary => ({
  businessId,
  mpesa: null,
  payOnDelivery: true,
  payLater: false,
  payLaterMaxDays: 14,
  updatedAt: null
});

export function paymentSettingsSummary(
  businessId: string,
  record: ShopPaymentSettingsRecord | undefined
): ShopPaymentSettingsSummary {
  if (record === undefined) return defaultPaymentSettings(businessId);
  return {
    businessId,
    mpesa:
      record.mpesa === null
        ? null
        : {
            kind: record.mpesa.kind,
            number: record.mpesa.number,
            accountReference: record.mpesa.accountReference,
            stkEnabled: record.mpesa.keys !== null,
            environment: record.mpesa.environment
          },
    payOnDelivery: record.payOnDelivery,
    payLater: record.payLater,
    payLaterMaxDays: record.payLaterMaxDays,
    updatedAt: record.updatedAt
  };
}

const digits = (value: unknown, field: string, min: number, max: number) => {
  const text = typeof value === "string" ? value.replace(/\s/gu, "") : "";
  if (!new RegExp(`^\\d{${min},${max}}$`, "u").test(text))
    throw new Cp2Error(
      400,
      "payment_settings_invalid",
      `Enter the ${field} as ${min}-${max} digits.`
    );
  return text;
};

const secret = (value: unknown, field: string) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < 8 || text.length > 200)
    throw new Cp2Error(400, "payment_settings_invalid", `Enter the Daraja ${field}.`);
  return text;
};

/**
 * The owner's new settings. Keys are replaced only when all three are given, kept when none are,
 * and cleared with `clearKeys: true`; a different shortcode or environment needs new keys.
 */
export function parsePaymentSettings(
  value: unknown,
  previous: ShopPaymentSettingsRecord | undefined,
  actor: { businessId: string; userId: string; now: Date }
): ShopPaymentSettingsRecord {
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const mpesaInput = body.mpesa;
  let mpesa: ShopPaymentSettingsRecord["mpesa"] = null;
  if (mpesaInput !== null && mpesaInput !== undefined) {
    const input = mpesaInput as Record<string, unknown>;
    const kind = input.kind === "paybill" ? "paybill" : input.kind === "till" ? "till" : null;
    if (kind === null)
      throw new Cp2Error(400, "payment_settings_invalid", "Choose a till or a paybill.");
    const number = digits(input.number, kind === "till" ? "till number" : "paybill number", 5, 8);
    const accountReference =
      kind === "paybill" &&
      typeof input.accountReference === "string" &&
      input.accountReference.trim()
        ? input.accountReference.trim().slice(0, 12)
        : null;
    const shortcode =
      input.shortcode === undefined || input.shortcode === null || input.shortcode === ""
        ? number
        : digits(input.shortcode, "Daraja shortcode", 5, 8);
    const environment = input.environment === "sandbox" ? "sandbox" : "production";
    const given = ["consumerKey", "consumerSecret", "passkey"].filter(
      (key) => typeof input[key] === "string" && (input[key] as string).trim() !== ""
    );
    if (given.length > 0 && given.length < 3)
      throw new Cp2Error(
        400,
        "payment_settings_invalid",
        "Enter the Daraja consumer key, consumer secret and passkey together."
      );
    const sameApp =
      previous?.mpesa?.shortcode === shortcode && previous.mpesa.environment === environment;
    const keys =
      given.length === 3
        ? {
            consumerKey: encryptOAuthToken(secret(input.consumerKey, "consumer key")),
            consumerSecret: encryptOAuthToken(secret(input.consumerSecret, "consumer secret")),
            passkey: encryptOAuthToken(secret(input.passkey, "passkey"))
          }
        : input.clearKeys === true || !sameApp
          ? null
          : (previous?.mpesa?.keys ?? null);
    mpesa = { kind, number, accountReference, shortcode, environment, keys };
  }
  const maxDays = Number(body.payLaterMaxDays ?? previous?.payLaterMaxDays ?? 14);
  if (!Number.isInteger(maxDays) || maxDays < 1 || maxDays > 60)
    throw new Cp2Error(400, "payment_settings_invalid", "Allow pay-later for 1 to 60 days.");
  return {
    id: actor.businessId,
    businessId: actor.businessId,
    mpesa,
    payOnDelivery:
      body.payOnDelivery === undefined
        ? (previous?.payOnDelivery ?? true)
        : body.payOnDelivery === true,
    payLater: body.payLater === undefined ? (previous?.payLater ?? false) : body.payLater === true,
    payLaterMaxDays: maxDays,
    updatedAt: actor.now.toISOString(),
    updatedByUserId: actor.userId
  };
}

/** The shop's Daraja app, decrypted for one STK push; null when STK push is not set up. */
export function darajaConfig(
  record: ShopPaymentSettingsRecord | undefined
): DarajaShopConfig | null {
  const mpesa = record?.mpesa;
  if (!mpesa?.keys) return null;
  return {
    environment: mpesa.environment,
    consumerKey: decryptOAuthToken(mpesa.keys.consumerKey),
    consumerSecret: decryptOAuthToken(mpesa.keys.consumerSecret),
    passkey: decryptOAuthToken(mpesa.keys.passkey),
    shortcode: mpesa.shortcode,
    kind: mpesa.kind,
    till: mpesa.kind === "till" ? mpesa.number : null
  };
}

export function maskPhone(phone: string): string {
  return `${phone.slice(0, 4)}•••••${phone.slice(-3)}`;
}

export function newCallbackToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashCallbackToken(token) };
}

export function hashCallbackToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parsePaymentChoice(value: unknown): Exclude<BuyerPaymentChoice, "mpesa"> {
  if (value === "on_delivery" || value === "later") return value;
  throw new Cp2Error(400, "payment_choice_invalid", "Choose pay on delivery or pay later.");
}

export function isPaymentSettingsRecord(value: unknown): value is ShopPaymentSettingsRecord {
  const record = value as ShopPaymentSettingsRecord | null;
  return typeof record?.id === "string" && typeof record.businessId === "string";
}

export function isMpesaPaymentRecord(value: unknown): value is MpesaPaymentRecord {
  const record = value as MpesaPaymentRecord | null;
  return (
    typeof record?.id === "string" &&
    typeof record.businessId === "string" &&
    typeof record.invoiceId === "string" &&
    typeof record.callbackTokenHash === "string"
  );
}

/** A pay link (docs/commerce/pay-links.md): only the token's sha256 is kept. */
export interface PayLinkRecord {
  id: string;
  businessId: string;
  invoiceId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  createdByUserId: string;
}

export const payLinkDays = 30;

export function isPayLinkRecord(value: unknown): value is PayLinkRecord {
  const record = value as PayLinkRecord | null;
  return (
    typeof record?.id === "string" &&
    typeof record.businessId === "string" &&
    typeof record.invoiceId === "string" &&
    typeof record.tokenHash === "string"
  );
}
