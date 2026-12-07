import { describe, expect, it, vi } from "vitest";
import { channelMessageBody } from "../apps/web/src/channel-message-body";
import { ApiRequestError } from "../apps/web/src/lib/api";
import { retryBusySend } from "../apps/web/src/lib/send-retry";

describe("a reply sent while the server is busy", () => {
  it("is retried with the same request until it goes through", async () => {
    const bodies: unknown[] = [];
    const body = channelMessageBody({
      conversationId: "c1",
      provider: undefined,
      emailSubject: undefined,
      replyToMessageId: null,
      emailInvoiceId: undefined,
      text: "Asante!",
      clientMessageId: "m1"
    });
    const send = vi
      .fn()
      .mockImplementationOnce(async () => {
        bodies.push(body);
        throw new ApiRequestError(429, "Too many requests.", { code: "rate_limited" });
      })
      .mockImplementationOnce(async () => {
        bodies.push(body);
        throw new TypeError("Failed to fetch");
      })
      .mockImplementationOnce(async () => {
        bodies.push(body);
        return "sent";
      });
    const retrying = vi.fn();

    await expect(retryBusySend(send, retrying, [1, 1, 1])).resolves.toBe("sent");
    expect(send).toHaveBeenCalledTimes(3);
    expect(retrying.mock.calls).toEqual([[1], [2]]);
    expect(new Set(bodies.map((b) => (b as { idempotencyKey: string }).idempotencyKey))).toEqual(
      new Set(["web-channel:m1"])
    );
  });

  it("gives up after the last retry and reports the error", async () => {
    const busy = new ApiRequestError(503, "Service Unavailable");
    const send = vi.fn().mockRejectedValue(busy);
    await expect(retryBusySend(send, () => undefined, [1, 1])).rejects.toBe(busy);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("does not retry an error the server explained", async () => {
    const refused = new ApiRequestError(400, "This customer has no channel.", {
      code: "channel_unavailable"
    });
    const send = vi.fn().mockRejectedValue(refused);
    await expect(retryBusySend(send, () => undefined, [1, 1])).rejects.toBe(refused);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("a channel reply's body", () => {
  it("carries email fields only for email", () => {
    const base = {
      conversationId: "c1",
      emailSubject: "Your order",
      replyToMessageId: "r1",
      emailInvoiceId: "inv1",
      text: "Hi",
      clientMessageId: "m1"
    };
    expect(channelMessageBody({ ...base, provider: "whatsapp_linked" })).toEqual({
      conversationId: "c1",
      provider: "whatsapp_linked",
      text: "Hi",
      idempotencyKey: "web-channel:m1"
    });
    expect(channelMessageBody({ ...base, provider: "email" })).toMatchObject({
      subject: "Your order",
      replyToMessageId: "r1",
      attachments: [{ resourceType: "invoice", resourceId: "inv1" }]
    });
  });
});
