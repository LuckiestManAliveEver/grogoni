import { estimateSmsSegments } from "../packages/shared-types/src/sms-gateway";
import { describe, expect, it } from "vitest";
import {
  advanceSmsState,
  canonicalMessageStatus,
  failureCodeFromReason,
  fromUpstreamProcessingState
} from "../services/api/src/messaging/sms-gateway/delivery-state";
import {
  shouldDeadLetter,
  smsRetryDelayMs
} from "../services/api/src/messaging/sms-gateway/outbox-policy";
import { classifySensitiveSms } from "../services/api/src/messaging/sms-gateway/sensitive-sms";
import {
  assertSafeGatewayUrl,
  isNonPublicAddress
} from "../services/api/src/messaging/sms-gateway/url-guard";
import {
  SmsGatewayVault,
  SmsVaultUnavailableError
} from "../services/api/src/messaging/sms-gateway/vault";
import {
  parseSmsWebhook,
  signSmsWebhook,
  verifySmsWebhookSignature
} from "../services/api/src/messaging/sms-gateway/webhook";

describe("SMS segment estimation", () => {
  it("counts GSM-7 single and multipart messages", () => {
    expect(estimateSmsSegments("a".repeat(160))).toMatchObject({ encoding: "GSM-7", segments: 1 });
    expect(estimateSmsSegments("a".repeat(161))).toMatchObject({ encoding: "GSM-7", segments: 2 });
    expect(estimateSmsSegments("a".repeat(306))).toMatchObject({ segments: 2 });
    expect(estimateSmsSegments("a".repeat(307))).toMatchObject({ segments: 3 });
  });

  it("weighs extension characters as two septets and never splits them", () => {
    expect(estimateSmsSegments("€".repeat(80))).toMatchObject({
      encoding: "GSM-7",
      units: 160,
      segments: 1
    });
    expect(estimateSmsSegments("€".repeat(81)).segments).toBe(2);
    // 152 septets + an escape pair cannot share segment one (153 max): it moves to segment two.
    expect(estimateSmsSegments(`${"a".repeat(152)}€${"a".repeat(10)}`).segments).toBe(2);
  });

  it("switches to UCS-2 for emoji and non-GSM letters", () => {
    expect(estimateSmsSegments("Asante 🙏")).toMatchObject({ encoding: "UCS-2", segments: 1 });
    expect(estimateSmsSegments("ж".repeat(70)).segments).toBe(1);
    expect(estimateSmsSegments("ж".repeat(71)).segments).toBe(2);
    expect(estimateSmsSegments("🙏".repeat(35)).segments).toBe(1); // 70 code units fit one part
    expect(estimateSmsSegments("🙏".repeat(36)).segments).toBe(2); // 33 pairs per 67-unit part, never split
    expect(estimateSmsSegments("Asante 🙏").unicodeCharacters).toEqual(["🙏"]);
  });

  it("treats an empty message as zero segments", () => {
    expect(estimateSmsSegments("").segments).toBe(0);
  });
});

describe("SMS delivery state machine", () => {
  it("never moves backwards and never leaves a final state", () => {
    expect(advanceSmsState("sent", "accepted_by_gateway")).toBe("sent");
    expect(advanceSmsState("delivered", "sent")).toBe("delivered");
    expect(advanceSmsState("failed", "delivered")).toBe("failed");
    expect(advanceSmsState("accepted_by_gateway", "delivered")).toBe("delivered");
  });

  it("lets evidence resolve an uncertain send", () => {
    expect(advanceSmsState("delivery_uncertain", "sent")).toBe("sent");
    expect(advanceSmsState("delivery_uncertain", "failed")).toBe("failed");
  });

  it("maps upstream states and canonical statuses without claiming read receipts", () => {
    expect(fromUpstreamProcessingState("Processed")).toBe("accepted_by_gateway");
    expect(fromUpstreamProcessingState("Sent")).toBe("sent");
    expect(fromUpstreamProcessingState("Delivered")).toBe("delivered");
    expect(canonicalMessageStatus("delivery_uncertain")).toBe("pending");
    expect(canonicalMessageStatus("accepted_by_gateway")).not.toBe("sent");
    expect(failureCodeFromReason("Generic failure: RESULT_ERROR_NO_SERVICE")).toBe(
      "SMS_NO_SERVICE"
    );
    expect(failureCodeFromReason(null)).toBe("SMS_SEND_FAILED");
  });
});

describe("SMS outbox policy", () => {
  it("backs off exponentially with bounded, deterministic jitter and dead-letters at the cap", () => {
    const first = smsRetryDelayMs(1, "row-a");
    expect(first).toBe(smsRetryDelayMs(1, "row-a"));
    expect(smsRetryDelayMs(4, "row-a")).toBeGreaterThan(first);
    expect(smsRetryDelayMs(30, "row-a")).toBeLessThanOrEqual(10 * 60_000 * 1.25);
    expect(shouldDeadLetter(5)).toBe(false);
    expect(shouldDeadLetter(6)).toBe(true);
  });
});

describe("incoming SMS sensitivity filter", () => {
  it.each([
    ["MPESA", "QWE1234 Confirmed. You have received Ksh500.00", "short_code_sender"],
    ["+254700000001", "Your Grogoni verification code is 123456", "one_time_code"],
    ["+254700000001", "M-PESA: Ksh 2,000 sent to JOHN", "mobile_money"],
    ["+254700000001", "Your account balance is KES 1,000", "banking"],
    ["+254700000001", "Reset your password using this link", "account_security"]
  ])("drops %s: %s", (sender, text, category) => {
    expect(classifySensitiveSms(sender, text)).toBe(category);
  });

  it("keeps ordinary customer messages", () => {
    expect(classifySensitiveSms("+254700000001", "Do you have 2kg of sugar today?")).toBeNull();
  });
});

describe("gateway URL guard", () => {
  const publicHost = async () => ["93.184.216.34"];

  it("accepts a public HTTPS host", async () => {
    await expect(
      assertSafeGatewayUrl("https://sms.example.com/api/3rdparty/v1", { resolve: publicHost })
    ).resolves.toBeInstanceOf(URL);
  });

  it.each([
    "http://sms.example.com/api",
    "https://user:pass@sms.example.com/api",
    "https://sms.example.com:8080/api",
    "https://localhost/api",
    "https://printer.local/api",
    "https://sms.example.com/api?redirect=1"
  ])("rejects %s", async (raw) => {
    await expect(assertSafeGatewayUrl(raw, { resolve: publicHost })).rejects.toThrow();
  });

  it("rejects hosts resolving to private, metadata or mapped addresses (SSRF)", async () => {
    for (const address of [
      "10.0.0.5",
      "127.0.0.1",
      "169.254.169.254",
      "100.64.1.1",
      "::1",
      "fd00::1",
      "::ffff:192.168.1.1"
    ]) {
      expect(isNonPublicAddress(address)).toBe(true);
      await expect(
        assertSafeGatewayUrl("https://sms.example.com/api", { resolve: async () => [address] })
      ).rejects.toThrow();
    }
    expect(isNonPublicAddress("93.184.216.34")).toBe(false);
  });

  it("applies the host allowlist when one is configured", async () => {
    await expect(
      assertSafeGatewayUrl("https://other.example.com/api", {
        allowedHosts: ["sms.example.com"],
        resolve: publicHost
      })
    ).rejects.toThrow();
  });
});

describe("webhook authentication and parsing", () => {
  const key = "signing-key-0123456789-abcdefghijklmnop";
  const now = new Date("2026-12-05T10:00:00Z");
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const body = JSON.stringify({
    id: "evt-1",
    webhookId: "h",
    event: "sms:delivered",
    deviceId: "dev-1",
    payload: { messageId: "m-1", deliveredAt: now.toISOString() }
  });

  it("verifies the upstream signature over body + timestamp", () => {
    expect(() =>
      verifySmsWebhookSignature({
        signingKey: key,
        rawBody: Buffer.from(body),
        signature: signSmsWebhook(key, body, timestamp),
        timestamp,
        now
      })
    ).not.toThrow();
  });

  it("rejects a tampered body, a wrong key, and a timestamp outside five minutes", () => {
    const signature = signSmsWebhook(key, body, timestamp);
    expect(() =>
      verifySmsWebhookSignature({
        signingKey: key,
        rawBody: Buffer.from(body.replace("m-1", "m-2")),
        signature,
        timestamp,
        now
      })
    ).toThrow();
    expect(() =>
      verifySmsWebhookSignature({
        signingKey: `${key}x`,
        rawBody: Buffer.from(body),
        signature,
        timestamp,
        now
      })
    ).toThrow();
    const old = String(Number(timestamp) - 301);
    expect(() =>
      verifySmsWebhookSignature({
        signingKey: key,
        rawBody: Buffer.from(body),
        signature: signSmsWebhook(key, body, old),
        timestamp: old,
        now
      })
    ).toThrow();
  });

  it("parses known events strictly and ignores unknown ones", () => {
    expect(parseSmsWebhook(Buffer.from(body), now)[0]).toMatchObject({
      kind: "delivered",
      messageId: "m-1",
      deviceId: "dev-1"
    });
    const unknown = JSON.stringify({ id: "e", event: "mms:received", deviceId: "d", payload: {} });
    expect(parseSmsWebhook(Buffer.from(unknown), now)[0]).toMatchObject({ kind: "ignored" });
    expect(() => parseSmsWebhook(Buffer.from("not json"), now)).toThrow();
    expect(() =>
      parseSmsWebhook(
        Buffer.from(JSON.stringify({ id: "e", event: "sms:sent", deviceId: "d", payload: {} })),
        now
      )
    ).toThrow();
    expect(() => parseSmsWebhook(Buffer.alloc(70_000, 32), now)).toThrow();
  });
});

describe("credential vault", () => {
  it("seals credentials and message text with separate keys", () => {
    const vault = new SmsGatewayVault("vault-key-0123456789-abcdefghijklmnopqr", true);
    const sealed = vault.sealCredentials({
      login: "u1",
      password: "secret-pass",
      webhookToken: "t".repeat(43),
      signingKey: "s".repeat(43)
    });
    expect(sealed.startsWith("v1:")).toBe(true);
    expect(sealed).not.toContain("secret-pass");
    expect(vault.openCredentials(sealed).password).toBe("secret-pass");
    const payload = vault.sealPayload("Order ready");
    expect(vault.openPayload(payload)).toBe("Order ready");
    expect(() => vault.openCredentials(payload)).toThrow();
  });

  it("refuses to run in production without a strong key", () => {
    expect(() => new SmsGatewayVault(null, true)).toThrow(SmsVaultUnavailableError);
    expect(() => new SmsGatewayVault("short", true)).toThrow(SmsVaultUnavailableError);
  });
});
