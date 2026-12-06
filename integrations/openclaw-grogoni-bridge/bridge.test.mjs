import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { inboundPayload, sendParams, signBody } from "./bridge.js";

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
