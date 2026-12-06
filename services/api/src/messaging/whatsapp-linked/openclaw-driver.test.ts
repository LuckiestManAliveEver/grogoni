import Fastify from "fastify";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { buildApi } from "../../app.js";
import { createCp2Store } from "../../cp2/store.js";
import {
  OpenClawLinkedDriver,
  openClawAccountId,
  openClawChatJid,
  openClawTarget,
  verifyOpenClawSignature
} from "./openclaw-driver.js";
import { registerLinkedWhatsAppRoutes } from "./routes.js";

const secret = "s".repeat(40);
const sign = (body: string, now = Date.now()) => {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
};

/** A fake gateway: admin RPC and the bridge's send route. */
function gateway() {
  const calls: Array<{ path: string; body: Record<string, unknown>; auth: string | null }> = [];
  let linked = false;
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const headers = new Headers(init?.headers);
    calls.push({ path: url.pathname, body, auth: headers.get("authorization") });
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (url.pathname === "/grogoni/send") return json({ result: { messageId: "wa-out-1" } });
    const params = body.params as Record<string, unknown>;
    switch (body.method) {
      case "web.login.start":
        return json({
          ok: true,
          payload: { qrDataUrl: "data:image/png;base64,QR", sessionKey: "k1" }
        });
      case "web.login.wait":
        linked = true;
        return json({ ok: true, payload: { connected: true } });
      case "channels.status":
        return json({
          ok: true,
          payload: { channelAccounts: { whatsapp: [{ accountId: "x", linked }] } }
        });
      case "channels.logout":
        return json({ ok: true, payload: { cleared: true, accountId: params.accountId } });
      default:
        return json({ ok: false, error: { code: "UNKNOWN_METHOD" } });
    }
  });
  return { calls, fetcher };
}

describe("OpenClaw helpers", () => {
  it("maps ids between OpenClaw and Grogoni", () => {
    expect(openClawAccountId("Biz_42")).toBe("grogoni-biz-42");
    expect(openClawChatJid("+254 700 000 001")).toBe("254700000001@s.whatsapp.net");
    expect(openClawChatJid("whatsapp:120363@g.us")).toBe("120363@g.us");
    expect(openClawChatJid("12")).toBeNull();
    expect(openClawTarget("254700000001@s.whatsapp.net")).toBe("+254700000001");
    expect(openClawTarget("120363-1@g.us")).toBe("120363-1@g.us");
  });

  it("verifies signatures with a freshness window", () => {
    const now = Date.now();
    const header = sign("{}", now);
    expect(verifyOpenClawSignature({ secret, header, body: "{}", now })).toBe(true);
    expect(verifyOpenClawSignature({ secret, header, body: "{ }", now })).toBe(false);
    expect(verifyOpenClawSignature({ secret, header, body: "{}", now: now + 600_000 })).toBe(false);
    expect(verifyOpenClawSignature({ secret, header: undefined, body: "{}", now })).toBe(false);
  });
});

describe("OpenClaw linked driver through the connector", () => {
  it("links by QR, imports approved inbound messages and sends through the bridge", async () => {
    const root = mkdtempSync(join(tmpdir(), "wa-openclaw-"));
    const store = createCp2Store();
    const main = buildApi({ cp2: { store } });
    const fake = gateway();
    const driver = new OpenClawLinkedDriver({
      gatewayUrl: "http://127.0.0.1:18789",
      gatewayToken: "gateway-token",
      fetch: fake.fetcher as typeof fetch
    });
    const app = Fastify();
    try {
      const signup = await main.inject({
        method: "POST",
        url: "/auth/pin/signup",
        payload: { method: "phone", contact: "254700009881", pin: "1771" }
      });
      const header = signup.headers["set-cookie"];
      const cookie = (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
      const created = await main.inject({
        method: "POST",
        url: "/businesses",
        headers: { cookie },
        payload: { name: "OpenClaw shop", language: "en" }
      });
      const businessId = created.json().business.id as string;
      registerLinkedWhatsAppRoutes(
        app,
        store,
        {
          WHATSAPP_LINKED_ENABLED: "true",
          WHATSAPP_LINKED_SESSION_DIR: root,
          WHATSAPP_LINKED_SESSION_KEY: "01".repeat(32),
          OPENCLAW_BRIDGE_SECRET: secret
        },
        driver
      );
      await app.ready();
      const path = `/businesses/${businessId}/channels/whatsapp-linked`;
      const connect = await app.inject({
        method: "POST",
        url: `${path}/connect`,
        headers: { cookie },
        payload: { phone: "254700000000", consent: true }
      });
      expect(connect.statusCode, connect.body).toBeLessThan(300);
      await vi.waitFor(async () => {
        const status = await app.inject({ method: "GET", url: path, headers: { cookie } });
        expect(status.json().state).toBe("CONNECTED");
      });
      const accountId = openClawAccountId(businessId);
      expect(fake.calls.find((call) => call.body.method === "web.login.start")).toMatchObject({
        auth: "Bearer gateway-token",
        body: { params: { channel: "whatsapp", accountId } }
      });

      const inbound = (payload: Record<string, unknown>, signature?: string) => {
        const body = JSON.stringify(payload);
        return app.inject({
          method: "POST",
          url: "/internal/whatsapp-linked/openclaw/inbound",
          headers: {
            "content-type": "application/json",
            "x-grogoni-signature": signature ?? sign(body)
          },
          payload: body
        });
      };
      const message = {
        accountId,
        messageId: "wa-in-1",
        senderId: "+254711111111",
        text: "Bei ya sukari?"
      };
      expect((await inbound(message, "t=1,v1=" + "0".repeat(64))).statusCode).toBe(401);
      expect((await inbound({ ...message, accountId: "grogoni-other" })).statusCode).toBe(409);
      await app.inject({
        method: "POST",
        url: `${path}/scopes`,
        headers: { cookie },
        payload: { chat: "254711111111@s.whatsapp.net", approved: true }
      });
      expect((await inbound(message)).statusCode).toBe(202);
      await vi.waitFor(() =>
        expect(
          store
            .snapshot()
            .conversationMessages.some((entry) => entry.providerMessageId === "wa-in-1")
        ).toBe(true)
      );

      const pdf = Buffer.from("%PDF-1.7\nReceipt");
      expect(
        (
          await inbound({
            ...message,
            messageId: "wa-in-2",
            text: "",
            media: [
              {
                data: pdf.toString("base64"),
                sha256: createHash("sha256").update(pdf).digest("base64"),
                size: pdf.length,
                contentType: "application/pdf",
                fileName: "receipt.pdf"
              }
            ]
          })
        ).statusCode
      ).toBe(202);
      await vi.waitFor(() =>
        expect(store.snapshot().conversationAttachments?.[0]?.filename).toBe("receipt.pdf")
      );

      const socket = await driver.open({
        businessId: "other",
        auth: null,
        save: () => undefined,
        state: () => undefined,
        inbound: () => undefined
      });
      await socket.send("254711111111@s.whatsapp.net", "Shilingi 200", "out-key");
      expect(fake.calls.at(-1)).toMatchObject({
        path: "/grogoni/send",
        body: {
          accountId: "grogoni-other",
          to: "+254711111111",
          message: "Shilingi 200",
          idempotencyKey: "out-key"
        }
      });
      await socket.logout();
      expect(fake.calls.at(-1)?.body).toMatchObject({
        method: "channels.logout",
        params: { accountId: "grogoni-other" }
      });
    } finally {
      await app.close();
      await main.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
