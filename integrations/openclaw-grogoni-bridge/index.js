// OpenClaw plugin: WhatsApp transport for Grogoni. See docs/messaging/openclaw-whatsapp.md.
/* global Buffer, AbortSignal */
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";

import { inboundPayload, sendParams, signBody } from "./bridge.js";

const maxBodyBytes = 24 * 1024 * 1024;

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

    // Claim every message on a Grogoni account so OpenClaw's agent never answers it.
    api.on("before_dispatch", async (event, ctx) => {
      const payload = inboundPayload(event, ctx, prefix);
      if (payload === null) return undefined;
      const body = JSON.stringify(payload);
      try {
        const response = await fetch(config.inboundUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-grogoni-signature": signBody(config.secret, body)
          },
          body,
          signal: AbortSignal.timeout(15_000)
        });
        if (!response.ok) api.logger?.warn?.(`grogoni inbound refused: ${response.status}`);
      } catch (error) {
        api.logger?.warn?.(
          `grogoni inbound failed: ${error instanceof Error ? error.message : error}`
        );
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
  }
});
