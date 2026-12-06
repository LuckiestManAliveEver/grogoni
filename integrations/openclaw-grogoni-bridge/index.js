// OpenClaw plugin: WhatsApp transport for Grogoni. See docs/messaging/openclaw-whatsapp.md.
/* global Buffer, AbortSignal, setTimeout, clearTimeout */
import { readFile, stat } from "node:fs/promises";

import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";

import {
  gatewayAccounts,
  inboundPayload,
  maxMediaBytes,
  mediaPayload,
  relayAck,
  relaySend,
  sendParams,
  signBody
} from "./bridge.js";

const maxBodyBytes = 24 * 1024 * 1024;
const pollMs = 5_000;
const idlePollMs = 60_000;

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw new Error("body_too_large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
  return true;
}

export default definePluginEntry({
  id: "grogoni-bridge",
  name: "Grogoni bridge",
  description: "Hands WhatsApp messages to Grogoni and sends Grogoni's replies",
  register(api) {
    const config = api.pluginConfig ?? {};
    const prefix = typeof config.accountPrefix === "string" ? config.accountPrefix : "grogoni-";
    const grogoni = String(config.grogoniUrl ?? "").replace(/\/+$/, "");
    const gatewayUrl = String(config.gatewayUrl ?? "http://127.0.0.1:18789").replace(/\/+$/, "");
    const log = (message) => api.logger?.warn?.(`grogoni-bridge: ${message}`);

    /** Signed POST to Grogoni. */
    async function toGrogoni(path, payload, timeoutMs = 15_000) {
      const body = JSON.stringify(payload);
      const response = await fetch(`${grogoni}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-grogoni-signature": signBody(config.secret, body)
        },
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });
      const json = await response.json().catch(() => ({}));
      return { status: response.status, json };
    }

    /** This gateway's own HTTP surface (admin RPC and /grogoni/send), over loopback. */
    async function toGateway(path, payload, timeoutMs = 30_000) {
      const response = await fetch(`${gatewayUrl}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.gatewayToken}`,
          "content-type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs)
      });
      return { status: response.status, json: await response.json().catch(() => ({})) };
    }
    const admin = async (method, params, timeoutMs) => {
      const { json } = await toGateway("/api/v1/admin/rpc", { method, params }, timeoutMs);
      if (json.ok !== true) throw new Error(`${method}: ${json.error?.code ?? "failed"}`);
      return json.payload ?? {};
    };

    // Attachments arrive on message_received (needs pluginHooks.messageReceived); the claim
    // below picks them up by message id.
    const staged = new Map();
    api.on("message_received", async (event, ctx) => {
      if (!ctx?.accountId?.startsWith?.(prefix) || !event?.messageId || !event.media?.length)
        return;
      staged.set(event.messageId, event.media[0]);
      setTimeout(() => staged.delete(event.messageId), 60_000).unref?.();
    });
    const attachment = async (messageId, content) => {
      // The two hooks are not ordered: give a media message's staging a moment to arrive.
      for (
        let tries = 0;
        !staged.has(messageId) && /<media:/.test(content ?? "") && tries < 10;
        tries++
      )
        await new Promise((resolve) => setTimeout(resolve, 100));
      const fact = staged.get(messageId);
      if (!fact?.path) return null;
      staged.delete(messageId);
      try {
        if ((await stat(fact.path)).size > maxMediaBytes) return null;
        return mediaPayload(fact, await readFile(fact.path));
      } catch {
        return null;
      }
    };

    // Claim every message on a Grogoni account so OpenClaw's agent never answers it.
    api.on("before_dispatch", async (event, ctx) => {
      if (ctx?.channelId !== "whatsapp" || !ctx.accountId?.startsWith?.(prefix)) return undefined;
      const media = await attachment(event.messageId ?? ctx.messageId, event.content);
      const payload = inboundPayload(event, ctx, prefix, media);
      if (payload !== null)
        try {
          const { status } = await toGrogoni(
            "/internal/whatsapp-linked/openclaw/inbound",
            payload,
            30_000
          );
          if (status >= 300) log(`inbound refused: ${status}`);
        } catch (error) {
          log(`inbound failed: ${error instanceof Error ? error.message : error}`);
        }
      return { handled: true };
    });

    api.registerHttpRoute({
      path: "/grogoni/send",
      auth: "gateway",
      handler: async (req, res) => {
        if (req.method !== "POST") return reply(res, 405, { error: "method_not_allowed" });
        let params;
        try {
          params = sendParams(await readJson(req), prefix);
        } catch {
          return reply(res, 400, { error: "invalid_body" });
        }
        if (params === null) return reply(res, 400, { error: "invalid_send" });
        const response = await dispatchGatewayMethod("send", params, { expectFinal: true });
        if (!response.ok) return reply(res, 502, { error: response.error?.code ?? "send_failed" });
        return reply(res, 200, { result: response.payload ?? {} });
      }
    });

    // Relay mode (Grogoni hosts without a connector process, such as Supabase Edge): Grogoni
    // never calls this gateway; the bridge polls it. On a connector host the poll route answers
    // 404 and the loop idles.
    const logins = new Set();
    async function link(accountId) {
      if (logins.has(accountId)) return;
      logins.add(accountId);
      try {
        const start = await admin("web.login.start", {
          channel: "whatsapp",
          accountId,
          force: true
        });
        if (start.qrDataUrl)
          await toGrogoni("/internal/whatsapp-linked/gateway/qr", {
            accountId,
            qr: start.qrDataUrl
          });
        if (!start.connected)
          await admin(
            "web.login.wait",
            {
              channel: "whatsapp",
              accountId,
              timeoutMs: 110_000,
              ...(start.sessionKey ? { sessionKey: start.sessionKey } : {}),
              ...(start.qrDataUrl ? { currentQrDataUrl: start.qrDataUrl } : {})
            },
            120_000
          );
      } catch (error) {
        log(`link ${accountId}: ${error instanceof Error ? error.message : error}`);
      } finally {
        logins.delete(accountId);
      }
    }
    async function deliver(accountId, sends) {
      const results = [];
      for (const send of sends) {
        let outcome;
        try {
          const { status, json } = await toGateway("/grogoni/send", relaySend(accountId, send));
          outcome =
            status === 200 ? { ok: true, messageId: json.result?.messageId } : { ok: false };
        } catch {
          outcome = { ok: false, uncertain: true };
        }
        results.push(relayAck(send, outcome));
      }
      if (results.length)
        await toGrogoni("/internal/whatsapp-linked/gateway/ack", { accountId, results });
    }
    async function poll() {
      const accounts = gatewayAccounts(
        await admin("channels.status", { channel: "whatsapp" }),
        prefix
      );
      const { status, json } = await toGrogoni("/internal/whatsapp-linked/gateway/poll", {
        accounts
      });
      if (status === 404) return idlePollMs;
      if (status !== 200) throw new Error(`poll ${status}`);
      let more = false;
      for (const task of json.tasks ?? []) {
        if (task.link) void link(task.accountId);
        if (task.logout)
          await admin("channels.logout", { channel: "whatsapp", accountId: task.accountId }).catch(
            (error) => log(`logout ${task.accountId}: ${error.message}`)
          );
        if (task.sends?.length) await deliver(task.accountId, task.sends);
        more ||= task.more === true;
      }
      return more ? 0 : pollMs;
    }
    let timer;
    let stopped = false;
    const loop = async () => {
      let wait = pollMs;
      try {
        wait = await poll();
      } catch (error) {
        log(`poll failed: ${error instanceof Error ? error.message : error}`);
        wait = 15_000;
      }
      if (!stopped) timer = setTimeout(loop, wait);
    };
    api.registerService({
      id: "grogoni-bridge-relay",
      start: () => {
        stopped = false;
        if (grogoni && config.gatewayToken) timer = setTimeout(loop, 1_000);
      },
      stop: () => {
        stopped = true;
        clearTimeout(timer);
      }
    });
  }
});
