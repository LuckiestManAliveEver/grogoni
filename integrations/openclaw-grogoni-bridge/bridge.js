// Pure helpers for the Grogoni bridge, kept free of OpenClaw imports so they can be tested alone.
import { createHash, createHmac } from "node:crypto";

/** Grogoni stores at most 5 MB per attachment (services/api media.ts). */
export const maxMediaBytes = 5 * 1024 * 1024;

/** `t=<unix seconds>,v1=<hex hmac-sha256(secret, "t.body")>`; Grogoni verifies it. */
export function signBody(secret, body, now = Date.now()) {
  const timestamp = Math.floor(now / 1000);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

/** OpenClaw's media-only placeholders (`<media:image>`) are not message text. */
export function messageText(value) {
  return (value ?? "").replace(/<media:[a-z]+>/g, "").trim();
}

/** The payload Grogoni expects, or null when this message is not ours to bridge. */
export function inboundPayload(event, ctx, accountPrefix = "grogoni-", media = null) {
  const channel = ctx?.channelId ?? event?.channel;
  const accountId = ctx?.accountId;
  if (
    channel !== "whatsapp" ||
    typeof accountId !== "string" ||
    !accountId.startsWith(accountPrefix)
  )
    return null;
  const messageId = event.messageId ?? ctx.messageId;
  const senderId = event.senderId ?? ctx.senderId;
  const text = messageText(event.body ?? event.content);
  if (!messageId || !senderId || (!text && !media)) return null;
  const replyToId = event.replyToId ?? ctx.replyToId;
  return {
    accountId,
    messageId,
    senderId,
    ...(ctx.conversationId ? { conversationId: ctx.conversationId } : {}),
    text,
    ...(typeof event.timestamp === "number" ? { timestamp: event.timestamp } : {}),
    ...(event.isGroup ? { isGroup: true } : {}),
    ...(replyToId ? { replyToId } : {}),
    ...(media ? { media: [media] } : {})
  };
}

/** One staged attachment as Grogoni takes it, or null when it is missing or too large. */
export function mediaPayload(fact, bytes) {
  if (!fact || !bytes || bytes.length === 0 || bytes.length > maxMediaBytes) return null;
  const name = typeof fact.path === "string" ? fact.path.split(/[\\/]/).pop() : undefined;
  return {
    data: bytes.toString("base64"),
    sha256: createHash("sha256").update(bytes).digest("base64"),
    size: bytes.length,
    contentType: fact.contentType ?? "application/octet-stream",
    ...(name ? { fileName: name } : {})
  };
}

/** Only Grogoni's own accounts may be used through /grogoni/send. */
export function sendParams(body, accountPrefix = "grogoni-") {
  if (body === null || typeof body !== "object") return null;
  const { accountId, to, idempotencyKey } = body;
  if (typeof accountId !== "string" || !accountId.startsWith(accountPrefix)) return null;
  if (typeof to !== "string" || typeof idempotencyKey !== "string") return null;
  const params = { channel: "whatsapp", accountId, to, idempotencyKey };
  for (const key of ["message", "buffer", "filename", "contentType", "replyToId"])
    if (typeof body[key] === "string") params[key] = body[key];
  if (body.asVoice === true) params.asVoice = true;
  return params;
}

/** Grogoni's accounts from a `channels.status` payload. */
export function gatewayAccounts(status, accountPrefix = "grogoni-") {
  const accounts = status?.channelAccounts?.whatsapp;
  if (!Array.isArray(accounts)) return [];
  return accounts
    .filter(
      (item) => typeof item?.accountId === "string" && item.accountId.startsWith(accountPrefix)
    )
    .map((item) => ({
      accountId: item.accountId,
      linked: item.linked === true,
      connected: item.connected === true
    }));
}

/** The send a relay task asks for, as /grogoni/send takes it. */
export function relaySend(accountId, send) {
  return {
    accountId,
    to: send.to,
    message: send.text,
    idempotencyKey: send.idempotencyKey,
    ...(send.quotedMessage?.id ? { replyToId: send.quotedMessage.id } : {})
  };
}

/** The acknowledgement Grogoni expects for one send. */
export function relayAck(send, outcome) {
  if (outcome.ok)
    return {
      id: send.id,
      claimId: send.claimId,
      outcome: "sent",
      ...(typeof outcome.messageId === "string" &&
      /^[A-Za-z0-9_.:-]{1,128}$/.test(outcome.messageId)
        ? { deliveredId: outcome.messageId }
        : {})
    };
  // A timeout or lost connection may still have reached WhatsApp: uncertain, never resent.
  if (outcome.uncertain) return { id: send.id, claimId: send.claimId, outcome: "uncertain" };
  return {
    id: send.id,
    claimId: send.claimId,
    outcome: "failed",
    code: "CHANNEL_SEND_FAILED",
    retryable: true
  };
}
