import { describe, expect, it } from "vitest";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";
import { briefingSince, buildMerchantBriefing } from "./briefing.js";

const now = new Date("2026-12-06T07:00:00.000Z");

describe("merchant briefing", () => {
  it("bounds the window: twelve hours by default, at most seven days back", () => {
    expect(briefingSince(undefined, now).toISOString()).toBe("2026-12-05T19:00:00.000Z");
    expect(briefingSince("2026-11-01T00:00:00.000Z", now).toISOString()).toBe(
      "2026-11-29T07:00:00.000Z"
    );
    expect(briefingSince("2026-12-07T00:00:00.000Z", now).toISOString()).toBe(now.toISOString());
    expect(briefingSince("nonsense", now).toISOString()).toBe("2026-12-05T19:00:00.000Z");
  });

  it("counts helper replies, customers writing, orders and payments in the window only", () => {
    const at = (iso: string) => ({ createdAt: iso });
    const briefing = buildMerchantBriefing({
      businessId: "b1",
      since: new Date("2026-12-05T19:00:00.000Z"),
      now,
      channels: [
        { businessId: "b1", conversationId: "c1" },
        { businessId: "b1", conversationId: "c2" },
        { businessId: "other", conversationId: "c3" }
      ] as never,
      messages: [
        { conversationId: "c1", author: "agent", ...at("2026-12-05T22:00:00.000Z") },
        { conversationId: "c1", author: "agent", ...at("2026-12-05T22:05:00.000Z") },
        {
          conversationId: "c2",
          author: "user",
          direction: "inbound",
          ...at("2026-12-06T05:00:00.000Z")
        },
        { conversationId: "c3", author: "agent", ...at("2026-12-06T05:00:00.000Z") },
        { conversationId: "c2", author: "agent", ...at("2026-12-05T10:00:00.000Z") }
      ] as never,
      invoices: [
        { businessId: "b1", status: "draft", ...at("2026-12-06T01:00:00.000Z") },
        { businessId: "b1", status: "confirmed", ...at("2026-12-06T02:00:00.000Z") },
        { businessId: "b1", status: "confirmed", ...at("2026-12-04T02:00:00.000Z") }
      ] as never,
      payments: [
        { businessId: "b1", invoiceId: "i1", amount: 1200.5, ...at("2026-12-06T03:00:00.000Z") },
        { businessId: "b1", invoiceId: "i1", amount: 300, ...at("2026-12-06T03:30:00.000Z") },
        { businessId: "b1", invoiceId: "i0", amount: 999, ...at("2026-12-01T03:30:00.000Z") }
      ] as never
    });
    expect(briefing).toEqual({
      businessId: "b1",
      since: "2026-12-05T19:00:00.000Z",
      until: now.toISOString(),
      customersAnswered: 1,
      helperReplies: 2,
      customersWriting: 1,
      newOrders: 2,
      unconfirmedOrders: 1,
      paidOrders: 1,
      paidAmount: 1500.5
    });
  });

  it("is served to the owner and refused to strangers", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const signUp = async (phone: string) => {
        const response = await app.inject({
          method: "POST",
          url: "/auth/pin/signup",
          payload: { method: "phone", contact: phone, pin: "1771" }
        });
        const header = response.headers["set-cookie"];
        return (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      };
      const owner = await signUp("254700009501");
      const stranger = await signUp("254700009502");
      const created = await app.inject({
        method: "POST",
        url: "/businesses",
        headers: { cookie: owner },
        payload: { name: "Briefing shop", language: "sw" }
      });
      const businessId = created.json().business.id as string;
      const ok = await app.inject({
        method: "GET",
        url: `/businesses/${businessId}/briefing`,
        headers: { cookie: owner }
      });
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json()).toMatchObject({ businessId, newOrders: 0, paidAmount: 0 });
      const refused = await app.inject({
        method: "GET",
        url: `/businesses/${businessId}/briefing`,
        headers: { cookie: stranger }
      });
      expect([403, 404]).toContain(refused.statusCode);
    } finally {
      await app.close();
    }
  });
});
