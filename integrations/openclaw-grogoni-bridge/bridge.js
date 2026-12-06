// Pure helpers for the Grogoni bridge, kept free of OpenClaw imports so they can be tested alone.
import { createHmac } from "node:crypto";

/** `t=<unix seconds>,v1=<hex hmac-sha256(secret, "t.body")>`; Grogoni verifies it. */
export function signBody(secret, body, now = Date.now()) {
  const timestamp = Math.floor(now / 1000);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

/** The payload Grogoni expects, or null when this message is not ours to bridge. */
export function inboundPayload(event, ctx, accountPrefix = "grogoni-") {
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
  const text = (event.body ?? event.content ?? "").trim();
  if (!messageId || !senderId || !text) return null;
  return {
    accountId,
    messageId,
    senderId,
    ...(ctx.conversationId ? { conversationId: ctx.conversationId } : {}),
    text,
    ...(typeof event.timestamp === "number" ? { timestamp: event.timestamp } : {}),
    ...(event.isGroup ? { isGroup: true } : {}),
    ...((event.replyToId ?? ctx.replyToId) ? { replyToId: event.replyToId ?? ctx.replyToId } : {})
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
