import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Upstream webhook contract (app v1.79.5, modules/webhooks): the phone POSTs
 * `{ id, webhookId, event, deviceId, payload }` and, when a signing key is set, adds
 * `X-Timestamp` (Unix seconds) and `X-Signature = hex(HMAC-SHA256(key, body + timestamp))`.
 */
export const smsWebhookLimits = {
  maxBodyBytes: 64 * 1024,
  /** Accepted clock skew / replay window around X-Timestamp. */
  maxSkewSeconds: 300,
  maxTextLength: 4_000,
  maxBatchMessages: 50
} as const;

export class SmsWebhookError extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 413 | 422 | 429,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "SmsWebhookError";
  }
}

export function signSmsWebhook(key: string, rawBody: string, timestamp: string): string {
  return createHmac("sha256", key)
    .update(rawBody + timestamp)
    .digest("hex");
}

/** Constant-time HMAC check plus timestamp window. Throws on any failure. */
export function verifySmsWebhookSignature(input: {
  signingKey: string;
  rawBody: Buffer;
  signature: string | undefined;
  timestamp: string | undefined;
  now: Date;
}): number {
  if (input.rawBody.length > smsWebhookLimits.maxBodyBytes) {
    throw new SmsWebhookError(413, "webhook_payload_too_large", "Webhook body is too large.");
  }
  if (input.signature === undefined || input.timestamp === undefined) {
    throw new SmsWebhookError(401, "webhook_signature_missing", "Webhook is not signed.");
  }
  if (!/^\d{9,11}$/u.test(input.timestamp) || !/^[0-9a-f]{64}$/iu.test(input.signature)) {
    throw new SmsWebhookError(401, "webhook_signature_invalid", "Webhook signature is invalid.");
  }
  const timestamp = Number.parseInt(input.timestamp, 10);
  if (Math.abs(input.now.getTime() / 1000 - timestamp) > smsWebhookLimits.maxSkewSeconds) {
    throw new SmsWebhookError(401, "webhook_timestamp_out_of_window", "Webhook is stale.");
  }
  const expected = Buffer.from(
    signSmsWebhook(input.signingKey, input.rawBody.toString("utf8"), input.timestamp),
    "hex"
  );
  const supplied = Buffer.from(input.signature.toLowerCase(), "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new SmsWebhookError(401, "webhook_signature_invalid", "Webhook signature is invalid.");
  }
  return timestamp;
}

export function safeTokenEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type SmsWebhookEvent =
  | {
      kind: "sent";
      eventId: string;
      deviceId: string;
      messageId: string;
      recipient: string | null;
      simNumber: number | null;
      partsCount: number | null;
      occurredAt: string;
    }
  | {
      kind: "delivered";
      eventId: string;
      deviceId: string;
      messageId: string;
      recipient: string | null;
      simNumber: number | null;
      occurredAt: string;
    }
  | {
      kind: "failed";
      eventId: string;
      deviceId: string;
      messageId: string;
      recipient: string | null;
      simNumber: number | null;
      reason: string;
      occurredAt: string;
    }
  | {
      kind: "cancelled";
      eventId: string;
      deviceId: string;
      messageId: string;
      occurredAt: string;
    }
  | {
      kind: "received";
      eventId: string;
      deviceId: string;
      messageId: string;
      sender: string;
      simNumber: number | null;
      text: string;
      occurredAt: string;
    }
  | { kind: "ping"; eventId: string; deviceId: string; occurredAt: string }
  | { kind: "ignored"; eventId: string; deviceId: string; event: string };

/** Strict schema validation. Unknown fields are ignored; wrong types are rejected. */
export function parseSmsWebhook(rawBody: Buffer, now: Date): SmsWebhookEvent[] {
  if (rawBody.length > smsWebhookLimits.maxBodyBytes) {
    throw new SmsWebhookError(413, "webhook_payload_too_large", "Webhook body is too large.");
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new SmsWebhookError(400, "webhook_payload_invalid", "Webhook body is not JSON.");
  }
  const envelope = record(body);
  const eventId = boundedString(envelope.id, 64, "id");
  const deviceId = boundedString(envelope.deviceId, 64, "deviceId");
  const event = boundedString(envelope.event, 40, "event");
  const payload = record(envelope.payload);
  const at = (value: unknown) => isoDate(value, now);
  switch (event) {
    case "sms:sent":
      return [
        {
          kind: "sent",
          eventId,
          deviceId,
          messageId: boundedString(payload.messageId, 64, "messageId"),
          recipient: optionalString(payload.recipient ?? payload.phoneNumber, 32),
          simNumber: optionalSim(payload.simNumber),
          partsCount: optionalCount(payload.partsCount),
          occurredAt: at(payload.sentAt)
        }
      ];
    case "sms:delivered":
      return [
        {
          kind: "delivered",
          eventId,
          deviceId,
          messageId: boundedString(payload.messageId, 64, "messageId"),
          recipient: optionalString(payload.recipient ?? payload.phoneNumber, 32),
          simNumber: optionalSim(payload.simNumber),
          occurredAt: at(payload.deliveredAt)
        }
      ];
    case "sms:failed":
      return [
        {
          kind: "failed",
          eventId,
          deviceId,
          messageId: boundedString(payload.messageId, 64, "messageId"),
          recipient: optionalString(payload.recipient ?? payload.phoneNumber, 32),
          simNumber: optionalSim(payload.simNumber),
          reason: optionalString(payload.reason, 500) ?? "",
          occurredAt: at(payload.failedAt)
        }
      ];
    case "sms:cancelled":
      return [
        {
          kind: "cancelled",
          eventId,
          deviceId,
          messageId: boundedString(payload.messageId, 64, "messageId"),
          occurredAt: at(payload.cancelledAt)
        }
      ];
    case "sms:received":
      return [receivedEvent(eventId, deviceId, payload, now)];
    case "sms:batch:received": {
      const messages = payload.messages;
      if (!Array.isArray(messages) || messages.length > smsWebhookLimits.maxBatchMessages) {
        throw new SmsWebhookError(422, "webhook_payload_invalid", "Batch is invalid.");
      }
      return messages.map((message, index) =>
        receivedEvent(`${eventId}:${index}`, deviceId, record(message), now)
      );
    }
    case "system:ping":
      return [{ kind: "ping", eventId, deviceId, occurredAt: now.toISOString() }];
    default:
      return [{ kind: "ignored", eventId, deviceId, event }];
  }
}

function receivedEvent(
  eventId: string,
  deviceId: string,
  payload: Record<string, unknown>,
  now: Date
): SmsWebhookEvent {
  const text = payload.message;
  if (typeof text !== "string" || text.length > smsWebhookLimits.maxTextLength) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", "message is invalid.");
  }
  return {
    kind: "received",
    eventId,
    deviceId,
    messageId: boundedString(payload.messageId, 64, "messageId"),
    sender: boundedString(payload.sender ?? payload.phoneNumber, 32, "sender"),
    simNumber: optionalSim(payload.simNumber),
    text,
    occurredAt: isoDate(payload.receivedAt, now)
  };
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", "Webhook body is invalid.");
  }
  return value as Record<string, unknown>;
}

function boundedString(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", `${label} is invalid.`);
  }
  return value.trim();
}

function optionalString(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", "A field is invalid.");
  }
  return value.trim() === "" ? null : value.trim();
}

function optionalSim(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 3) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", "simNumber is invalid.");
  }
  return value;
}

function optionalCount(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 255) {
    throw new SmsWebhookError(422, "webhook_payload_invalid", "partsCount is invalid.");
  }
  return value;
}

/** Event timestamps more than a day in the future are clamped to now (phone clock drift). */
function isoDate(value: unknown, now: Date): string {
  if (typeof value !== "string") return now.toISOString();
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return now.toISOString();
  return new Date(Math.min(parsed, now.getTime() + 60_000)).toISOString();
}
