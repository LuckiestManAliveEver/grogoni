import { createHmac, timingSafeEqual } from "node:crypto";

import type { LinkedDriver, LinkedInbound, LinkedSocket } from "./connector.js";

/**
 * WhatsApp through an OpenClaw gateway (docs/messaging/openclaw-whatsapp.md).
 *
 * OpenClaw owns the WhatsApp Web session (its Baileys-based channel); Grogoni keeps everything
 * else - approvals, scopes, journals, the agent. The gateway runs the grogoni-bridge plugin
 * (integrations/openclaw-grogoni-bridge), which:
 *   - claims every inbound WhatsApp message in `before_dispatch`, so OpenClaw's own agent never
 *     answers, and posts it here (`POST /internal/whatsapp-linked/openclaw/inbound`, HMAC-signed);
 *   - exposes `POST /grogoni/send` (Gateway auth) that dispatches the Gateway `send` method.
 * Login, status and logout use the bundled admin-http-rpc plugin (`POST /api/v1/admin/rpc`),
 * because those methods need operator.admin.
 *
 * One OpenClaw WhatsApp account per business: `grogoni-<businessId>`. The gateway config must
 * declare that account with `dmPolicy: "open"`, `allowFrom: ["*"]`, so Grogoni's own contact
 * approvals decide who is heard. Inbound media, groups and read receipts are not bridged yet.
 */

export interface OpenClawDriverOptions {
  /** Gateway base URL, e.g. http://127.0.0.1:18789. Keep it on loopback or a private network. */
  gatewayUrl: string;
  /** The gateway's shared token (gateway.auth.token). */
  gatewayToken: string;
  fetch?: typeof fetch;
  /** QR login wait per attempt; the connector's pairing window is 120 s. */
  loginWaitMs?: number;
}

/** What the bridge posts for each inbound WhatsApp message. */
export interface OpenClawInboundPayload {
  accountId: string;
  messageId: string;
  senderId: string;
  conversationId?: string;
  text: string;
  timestamp?: number;
  isGroup?: boolean;
  replyToId?: string;
}

/** Marker stored as the connector's `auth`: the session itself lives in OpenClaw. */
const authMarker = (accountId: string) => JSON.stringify({ provider: "openclaw", accountId });

export function openClawAccountId(businessId: string): string {
  return `grogoni-${businessId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`.slice(0, 64);
}

/** OpenClaw addresses WhatsApp DMs by E.164 and groups by JID; Grogoni keys chats by JID. */
export function openClawChatJid(id: string, isGroup = false): string | null {
  const value = id.trim().replace(/^whatsapp:/i, "");
  if (value.includes("@")) return value;
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length < 5) return null;
  return `${digits}@${isGroup ? "g.us" : "s.whatsapp.net"}`;
}

export function openClawTarget(chat: string): string {
  const match = /^([0-9]{5,20})@s\.whatsapp\.net$/.exec(chat);
  return match ? `+${match[1]}` : chat;
}

/** Verifies `x-grogoni-signature: t=<unix seconds>,v1=<hex hmac-sha256(secret, "t.body")>`. */
export function verifyOpenClawSignature(input: {
  secret: string;
  header: string | undefined;
  body: string;
  now?: number;
  toleranceSeconds?: number;
}): boolean {
  const parts = new Map(
    (input.header ?? "").split(",").map((part) => {
      const index = part.indexOf("=");
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()] as const;
    })
  );
  const timestamp = Number(parts.get("t"));
  const signature = parts.get("v1") ?? "";
  if (!Number.isInteger(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(now - timestamp) > (input.toleranceSeconds ?? 300)) return false;
  const expected = createHmac("sha256", input.secret).update(`${timestamp}.${input.body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

interface Listener {
  businessId: string;
  inbound: (message: LinkedInbound) => void;
  state: (state: "open" | "close", reason?: "revoked" | "restart" | "retry" | "auth") => void;
  save: (auth: string) => void;
  linked: boolean;
}

export class OpenClawLinkedDriver implements LinkedDriver {
  private readonly listeners = new Map<string, Listener>();
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: OpenClawDriverOptions) {
    this.fetcher = options.fetch ?? fetch;
  }

  /** Hands one bridged message to the socket that serves its account. False when none does. */
  deliver(payload: OpenClawInboundPayload): boolean {
    const listener = this.listeners.get(payload.accountId);
    if (listener === undefined || !listener.linked) return false;
    const chat = openClawChatJid(payload.conversationId ?? payload.senderId, payload.isGroup);
    const sender = openClawChatJid(payload.senderId);
    if (chat === null || sender === null) return false;
    listener.inbound({
      id: payload.messageId,
      chat,
      sender,
      text: payload.text,
      timestamp: new Date(payload.timestamp ?? Date.now()).toISOString(),
      fromMe: false,
      mentioned: false,
      ...(payload.replyToId ? { replyTo: payload.replyToId } : {})
    });
    return true;
  }

  async open(input: Parameters<LinkedDriver["open"]>[0]): Promise<LinkedSocket> {
    if (!input.businessId) throw new Error("openclaw_business_required");
    const accountId = openClawAccountId(input.businessId);
    const listener: Listener = {
      businessId: input.businessId,
      inbound: input.inbound,
      state: input.state,
      save: input.save,
      linked: false
    };
    this.listeners.set(accountId, listener);
    let closed = false;
    const markLinked = () => {
      if (closed || listener.linked) return;
      listener.linked = true;
      input.save(authMarker(accountId));
      input.state("open");
    };

    if (input.auth !== null) {
      // A stored session: ask the gateway whether the account is still linked.
      void this.status(accountId)
        .then((status) => {
          if (closed) return;
          if (status.linked) markLinked();
          else input.state("close", "auth");
        })
        .catch(() => {
          if (!closed) input.state("close", "retry");
        });
    }

    const socket: LinkedSocket = {
      pairingCode: async () => {
        // OpenClaw links by QR, not by phone code: the "code" is the QR image as a data URL.
        const start = await this.admin<{
          qrDataUrl?: string;
          sessionKey?: string;
          connected?: boolean;
        }>("web.login.start", { channel: "whatsapp", accountId, force: true });
        if (start.connected) {
          markLinked();
          return "";
        }
        if (!start.qrDataUrl) throw new Error("openclaw_login_unavailable");
        void this.admin<{ connected?: boolean }>("web.login.wait", {
          channel: "whatsapp",
          accountId,
          timeoutMs: this.options.loginWaitMs ?? 110_000,
          ...(start.sessionKey ? { sessionKey: start.sessionKey } : {}),
          currentQrDataUrl: start.qrDataUrl
        })
          .then((result) => {
            if (result.connected) markLinked();
          })
          .catch(() => undefined);
        return start.qrDataUrl;
      },
      send: async (chat, text, messageId, media, quote) => {
        const response = await this.request("/grogoni/send", {
          channel: "whatsapp",
          accountId,
          to: openClawTarget(chat),
          message: text,
          idempotencyKey: messageId,
          ...(quote?.id ? { replyToId: quote.id } : {}),
          ...(media
            ? {
                buffer: media.bytes.toString("base64"),
                contentType: media.mimeType,
                filename: media.filename,
                ...(media.category === "audio" ? { asVoice: true } : {})
              }
            : {})
        });
        const result = (response as { result?: { messageId?: unknown } }).result;
        return typeof result?.messageId === "string" ? result.messageId : messageId;
      },
      close: () => {
        closed = true;
        if (this.listeners.get(accountId) === listener) this.listeners.delete(accountId);
      },
      logout: async () => {
        await this.admin("channels.logout", { channel: "whatsapp", accountId });
        socket.close();
      }
    };
    return socket;
  }

  private async status(accountId: string): Promise<{ linked: boolean }> {
    const result = await this.admin<{
      channelAccounts?: Record<string, Array<{ accountId: string; linked?: boolean }>>;
    }>("channels.status", { channel: "whatsapp" });
    const account = result.channelAccounts?.whatsapp?.find((item) => item.accountId === accountId);
    return { linked: account?.linked === true };
  }

  private async admin<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const response = (await this.request("/api/v1/admin/rpc", { method, params })) as {
      ok?: boolean;
      payload?: T;
      error?: { code?: string; message?: string };
    };
    if (response.ok !== true)
      throw new Error(`openclaw_${method}_failed:${response.error?.code ?? "unknown"}`);
    return response.payload as T;
  }

  private async request(path: string, body: Record<string, unknown>): Promise<unknown> {
    const response = await this.fetcher(new URL(path, this.options.gatewayUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.options.gatewayToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000)
    });
    if (!response.ok) throw new Error(`openclaw_http_${response.status}`);
    return response.json();
  }
}

/** The driver configured from the environment, or one that refuses to open when unconfigured. */
export function openClawLinkedDriverFromEnvironment(
  environment: Record<string, string | undefined> = process.env
): OpenClawLinkedDriver | LinkedDriver {
  const gatewayUrl = environment.OPENCLAW_GATEWAY_URL?.trim() ?? "";
  const gatewayToken = environment.OPENCLAW_GATEWAY_TOKEN?.trim() ?? "";
  if (!gatewayUrl || !gatewayToken)
    return {
      open: async () => {
        throw new Error("openclaw_not_configured");
      }
    };
  return new OpenClawLinkedDriver({ gatewayUrl, gatewayToken });
}
