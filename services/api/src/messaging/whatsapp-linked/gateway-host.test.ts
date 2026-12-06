import Fastify from "fastify";
import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { buildApi } from "../../app.js";
import { createCp2Store } from "../../cp2/store.js";
import { openClawAccountId } from "./openclaw-driver.js";
import { registerLinkedWhatsAppRoutes } from "./routes.js";

/**
 * Relay mode end to end through the real store and routes: no connector process, the OpenClaw
 * bridge polls. Link by QR, approve a chat, receive text and a file, reply from the inbox, and
 * the gateway sends and acknowledges it. Unlinking asks the gateway to log out.
 */
const secret = "r".repeat(40);
const contact = "254711000401@s.whatsapp.net";
const qr = "data:image/png;base64,iVBORw0KGgo=";

function sign(body: string) {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

async function setup() {
  const store = createCp2Store();
  const main = buildApi({ cp2: { store } });
  const signup = await main.inject({
    method: "POST",
    url: "/auth/pin/signup",
    payload: { method: "phone", contact: "254700009401", pin: "1771" }
  });
  const header = signup.headers["set-cookie"];
  const cookie = (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
  const created = await main.inject({
    method: "POST",
    url: "/businesses",
    headers: { cookie },
    payload: { name: "Relay shop", language: "en" }
  });
  const businessId = created.json().business.id as string;
  const app = Fastify();
  // No WHATSAPP_LINKED_ENABLED: this host runs no connector (like Supabase Edge).
  registerLinkedWhatsAppRoutes(app, store, {
    OPENCLAW_BRIDGE_SECRET: secret,
    // Encrypts stored attachments.
    WHATSAPP_LINKED_SESSION_KEY: "02".repeat(32)
  });
  await app.ready();
  const path = `/businesses/${businessId}/channels/whatsapp-linked`;
  const owner = (method: "GET" | "POST" | "DELETE", url = "", payload?: object) =>
    app.inject({
      method,
      url: `${path}${url}`,
      headers: { cookie },
      ...(payload ? { payload } : {})
    });
  const bridge = (url: string, payload: object, signature?: string) => {
    const body = JSON.stringify(payload);
    return app.inject({
      method: "POST",
      url,
      headers: {
        "content-type": "application/json",
        "x-grogoni-signature": signature ?? sign(body)
      },
      payload: body
    });
  };
  const accountId = openClawAccountId(businessId);
  const poll = async (accounts: object[]) => {
    const response = await bridge("/internal/whatsapp-linked/gateway/poll", { accounts });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().tasks as Array<Record<string, unknown>>;
  };
  return { store, main, app, cookie, businessId, accountId, owner, bridge, poll };
}

describe("WhatsApp relay mode (OpenClaw gateway polls)", () => {
  it("links by QR, relays both ways and unlinks", async () => {
    const f = await setup();
    try {
      expect((await f.owner("GET")).json()).toMatchObject({
        enabled: true,
        state: "DISCONNECTED",
        mode: "gateway"
      });
      // Unsigned or stale requests never reach the store.
      expect(
        (await f.bridge("/internal/whatsapp-linked/gateway/poll", { accounts: [] }, "t=1,v1=00"))
          .statusCode
      ).toBe(401);

      expect((await f.owner("POST", "/connect", { consent: true })).statusCode).toBe(200);
      expect(await f.poll([])).toEqual([{ accountId: f.accountId, link: true }]);
      const posted = await f.bridge("/internal/whatsapp-linked/gateway/qr", {
        accountId: f.accountId,
        qr
      });
      expect(posted.statusCode, posted.body).toBe(202);
      expect((await f.owner("GET")).json()).toMatchObject({ state: "PAIRING", pairingCode: qr });

      const live = [{ accountId: f.accountId, linked: true, connected: true }];
      expect(await f.poll(live)).toEqual([
        { accountId: f.accountId, sends: [], receipts: [], more: false }
      ]);
      expect((await f.owner("GET")).json()).toMatchObject({
        state: "CONNECTED",
        pairingCode: null
      });

      const approved = await f.owner("POST", "/scopes", { chat: contact, approved: true });
      expect(approved.statusCode, approved.body).toBe(200);
      const conversationId = approved.json().scopes[0].conversationId as string;

      const inbound = (payload: object) =>
        f.bridge("/internal/whatsapp-linked/openclaw/inbound", {
          accountId: f.accountId,
          senderId: "+254711000401",
          ...payload
        });
      expect((await inbound({ messageId: "IN1", text: "Bei ya unga?" })).json()).toEqual({
        accepted: true
      });
      expect((await inbound({ messageId: "IN1", text: "Bei ya unga?" })).json()).toMatchObject({
        duplicate: true
      });
      const pdf = Buffer.from("%PDF-1.7\nInvoice");
      expect(
        (
          await inbound({
            messageId: "IN2",
            text: "",
            media: [
              {
                data: pdf.toString("base64"),
                sha256: createHash("sha256").update(pdf).digest("base64"),
                size: pdf.length,
                contentType: "application/pdf",
                fileName: "invoice.pdf"
              }
            ]
          })
        ).json()
      ).toEqual({ accepted: true });
      // A chat the owner never approved is dropped.
      expect(
        (await inbound({ messageId: "IN3", senderId: "+254799999999", text: "spam" })).json()
      ).toEqual({ accepted: false });
      const snapshot = f.store.snapshot();
      expect(snapshot.conversationMessages.map((message) => message.providerMessageId)).toEqual(
        expect.arrayContaining(["IN1", "IN2"])
      );
      expect(snapshot.conversationAttachments?.[0]?.filename).toBe("invoice.pdf");

      const replied = await f.main.inject({
        method: "POST",
        url: `/businesses/${f.businessId}/channel-messages`,
        headers: { cookie: f.cookie },
        payload: {
          conversationId,
          provider: "whatsapp_linked",
          text: "Shilingi 180",
          idempotencyKey: "relay-reply-1"
        }
      });
      expect(replied.statusCode, replied.body).toBe(200);
      const [task] = await f.poll(live);
      const sends = task!.sends as Array<Record<string, string>>;
      expect(sends).toHaveLength(1);
      expect(sends[0]).toMatchObject({ to: "+254711000401", text: "Shilingi 180" });
      const acked = await f.bridge("/internal/whatsapp-linked/gateway/ack", {
        accountId: f.accountId,
        results: [
          { id: sends[0]!.id, claimId: sends[0]!.claimId, outcome: "sent", deliveredId: "WA1" }
        ]
      });
      expect(acked.json().results).toEqual([{ id: sends[0]!.id, status: "sent" }]);
      expect((await f.poll(live))[0]).toMatchObject({ sends: [] });

      expect((await f.owner("DELETE")).json()).toMatchObject({ state: "DISCONNECTED", scopes: [] });
      expect(await f.poll(live)).toEqual([{ accountId: f.accountId, logout: true }]);
      expect(await f.poll([{ accountId: f.accountId, linked: false, connected: false }])).toEqual(
        []
      );
    } finally {
      await f.app.close();
      await f.main.close();
    }
  });
});
