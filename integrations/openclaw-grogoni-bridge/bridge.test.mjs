import assert from "node:assert/strict";
/* global Buffer */
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

import {
  gatewayAccounts,
  inboundPayload,
  mediaPayload,
  messageText,
  relayAck,
  relaySend,
  sendParams,
  signBody
} from "./bridge.js";

test("signs body with timestamp", () => {
  const header = signBody("s".repeat(32), "{}", 1_700_000_000_000);
  const expected = createHmac("sha256", "s".repeat(32)).update("1700000000.{}").digest("hex");
  assert.equal(header, `t=1700000000,v1=${expected}`);
});

test("bridges only grogoni whatsapp accounts", () => {
  const event = { messageId: "m1", senderId: "+254700000001", content: " Habari ", timestamp: 5 };
  assert.deepEqual(inboundPayload(event, { channelId: "whatsapp", accountId: "grogoni-b1" }), {
    accountId: "grogoni-b1",
    messageId: "m1",
    senderId: "+254700000001",
    text: "Habari",
    timestamp: 5
  });
  assert.equal(inboundPayload(event, { channelId: "whatsapp", accountId: "personal" }), null);
  assert.equal(inboundPayload(event, { channelId: "telegram", accountId: "grogoni-b1" }), null);
});

test("media-only messages carry the file and no placeholder text", () => {
  assert.equal(messageText("<media:image> "), "");
  const bytes = Buffer.from("%PDF-1.7 hello");
  const media = mediaPayload(
    { path: "/tmp/in/invoice.pdf", contentType: "application/pdf" },
    bytes
  );
  assert.deepEqual(media, {
    data: bytes.toString("base64"),
    sha256: createHash("sha256").update(bytes).digest("base64"),
    size: bytes.length,
    contentType: "application/pdf",
    fileName: "invoice.pdf"
  });
  const payload = inboundPayload(
    { messageId: "m2", senderId: "+254700000001", content: "<media:document>" },
    { channelId: "whatsapp", accountId: "grogoni-b1" },
    "grogoni-",
    media
  );
  assert.equal(payload.text, "");
  assert.equal(payload.media.length, 1);
  assert.equal(mediaPayload({ path: "/x" }, Buffer.alloc(6 * 1024 * 1024)), null);
});

test("send params are restricted to grogoni accounts", () => {
  assert.equal(sendParams({ accountId: "other", to: "+1", idempotencyKey: "k" }), null);
  assert.deepEqual(
    sendParams({
      accountId: "grogoni-b1",
      to: "+1",
      idempotencyKey: "k",
      message: "hi",
      channel: "telegram"
    }),
    { channel: "whatsapp", accountId: "grogoni-b1", to: "+1", idempotencyKey: "k", message: "hi" }
  );
});

test("relay helpers map status, sends and outcomes", () => {
  assert.deepEqual(
    gatewayAccounts({
      channelAccounts: {
        whatsapp: [
          { accountId: "grogoni-b1", linked: true, connected: true },
          { accountId: "personal", linked: true, connected: true }
        ]
      }
    }),
    [{ accountId: "grogoni-b1", linked: true, connected: true }]
  );
  const send = {
    id: "send:1",
    claimId: "claim-0001",
    to: "+254711111111",
    text: "Asante",
    idempotencyKey: "k1",
    quotedMessage: { id: "q1" }
  };
  assert.deepEqual(relaySend("grogoni-b1", send), {
    accountId: "grogoni-b1",
    to: "+254711111111",
    message: "Asante",
    idempotencyKey: "k1",
    replyToId: "q1"
  });
  assert.deepEqual(relayAck(send, { ok: true, messageId: "wa-1" }), {
    id: "send:1",
    claimId: "claim-0001",
    outcome: "sent",
    deliveredId: "wa-1"
  });
  assert.equal(relayAck(send, { ok: false, uncertain: true }).outcome, "uncertain");
  assert.equal(relayAck(send, { ok: false }).outcome, "failed");
});
