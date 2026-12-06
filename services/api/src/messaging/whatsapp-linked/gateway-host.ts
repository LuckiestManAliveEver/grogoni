import type { FastifyInstance } from "fastify";

import { Cp2Error } from "../../cp2/cp2-error.js";
import { parseRequestBody, parseString } from "../../cp2/route-helpers.js";
import type { Cp2Store } from "../../cp2/store.js";
import { linkedMediaRejectedText } from "./connector.js";
import { parseLinkedDeviceAcks } from "./device-outbox.js";
import { LinkedMediaRejected, validateLinkedMedia, type LinkedDownloadedMedia } from "./media.js";
import {
  openClawAccountId,
  openClawChatJid,
  openClawLinkedMedia,
  openClawMessageText,
  openClawTarget,
  verifyOpenClawSignature,
  type OpenClawInboundPayload
} from "./openclaw-driver.js";

/**
 * WhatsApp through OpenClaw on a host that runs no connector process - Supabase Edge, or any API
 * with WHATSAPP_LINKED_ENABLED unset (docs/messaging/openclaw-whatsapp.md, "Relay mode").
 *
 * Nothing here holds a socket or a timer. The grogoni-bridge plugin polls
 * (`POST /internal/whatsapp-linked/gateway/poll`): it reports which accounts are linked and gets
 * back, per shop, whether to start a QR login or log out, and the sends it may perform now from
 * the durable device outbox. It acknowledges each send, posts QR images and inbound messages.
 * Every gateway request is signed with OPENCLAW_BRIDGE_SECRET. The gateway only makes outbound
 * calls, so it can stay on a private network.
 */

/** The claim identity of the gateway in the device outbox. */
const gatewayClaimant = "gateway:openclaw";
/** A QR is shown this long; WhatsApp rotates it about every 20 s, the bridge posts each one. */
const qrLifetimeMs = 60_000;
/** Check-ins refresh at most this often, so an idle poll loop does not write every few seconds. */
const checkInMs = 60_000;

type Store = Cp2Store & { flush?: () => Promise<void> };

interface GatewayAccount {
  accountId: string;
  linked: boolean;
  connected: boolean;
}

/**
 * The owner-facing half: the same calls the server connector answers (routes.ts), backed by the
 * store, so the web app shows one WhatsApp screen whichever host runs it.
 */
export class LinkedGatewayHost {
  constructor(private readonly store: Cp2Store) {}

  status(businessId: string, ownerId: string) {
    this.store.validateLinkedWhatsAppOwner(businessId, ownerId);
    const record = this.store
      .linkedWhatsAppGatewayRecords()
      .find((item) => item.businessId === businessId && item.ownerId === ownerId);
    const state = record?.state ?? "DISCONNECTED";
    const qrAt = record?.qrAt ? Date.parse(record.qrAt) : NaN;
    const qrLive = state === "PAIRING" && record?.qr && Date.now() - qrAt < qrLifetimeMs;
    return {
      enabled: true,
      state: state === "PAIRING" && !record?.link ? "DISCONNECTED" : state,
      pairingCode: qrLive ? record!.qr : null,
      expiresAt: qrLive ? new Date(qrAt + qrLifetimeMs).toISOString() : null,
      scopes: this.store.linkedWhatsAppRelayScopes(businessId, ownerId),
      automationAvailable: false,
      mode: "gateway" as const
    };
  }

  async connect(businessId: string, ownerId: string, _phone?: string): Promise<void> {
    void _phone; // OpenClaw links by QR; the number is not needed.
    this.store.requestLinkedWhatsAppGatewayLink({ businessId, ownerId });
    await (this.store as Store).flush?.();
  }

  async approve(...args: [string, string, string, string, boolean]): Promise<void> {
    void args;
    // The conversation the route created is the approval; the gateway reads it on ingest.
    await (this.store as Store).flush?.();
  }

  async revoke(businessId: string, ownerId: string, chat: string): Promise<void> {
    this.store.revokeLinkedWhatsAppDeviceChat({ businessId, ownerId, chat });
    await (this.store as Store).flush?.();
  }

  async disconnect(businessId: string, ownerId: string): Promise<void> {
    for (const scope of this.store.linkedWhatsAppRelayScopes(businessId, ownerId))
      this.store.revokeLinkedWhatsAppDeviceChat({ businessId, ownerId, chat: scope.chat });
    this.store.requestLinkedWhatsAppGatewayLogout({ businessId, ownerId });
    await (this.store as Store).flush?.();
  }

  async groups(...args: [string, string]): Promise<Array<{ chat: string; name: string }>> {
    void args;
    throw new Cp2Error(
      501,
      "whatsapp_groups_unavailable",
      "Group lists are not available through the WhatsApp gateway yet. Enter the group ID."
    );
  }
}

/** Raw-body JSON routes signed by the bridge (x-grogoni-signature). */
export function registerSignedBridgeRoutes(
  app: FastifyInstance,
  secret: string,
  routes: Record<
    string,
    (body: Record<string, unknown>) => Promise<{ code: number; body: unknown }>
  >
): void {
  // Inbound messages may carry one inline attachment (5 MB, base64).
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      "application/json",
      { parseAs: "string", bodyLimit: 8 * 1024 * 1024 },
      (_request, body, done) => done(null, body)
    );
    for (const [path, handle] of Object.entries(routes))
      scope.post<{ Body: string }>(path, async (request, reply) => {
        reply.header("cache-control", "no-store");
        const raw = typeof request.body === "string" ? request.body : "";
        const header = request.headers["x-grogoni-signature"];
        if (
          !verifyOpenClawSignature({
            secret,
            header: Array.isArray(header) ? header[0] : header,
            body: raw
          })
        )
          return reply.code(401).send({ error: "unauthorized" });
        let body: Record<string, unknown>;
        try {
          body = parseRequestBody(JSON.parse(raw) as unknown);
        } catch {
          return reply.code(400).send({ error: "invalid_body" });
        }
        try {
          const result = await handle(body);
          return reply.code(result.code).send(result.body);
        } catch (error) {
          if (error instanceof Cp2Error)
            return reply.code(error.statusCode).send({ error: error.code });
          throw error;
        }
      });
  });
}

/** Parses the bridge's inbound message body. */
export function parseOpenClawInbound(body: Record<string, unknown>): OpenClawInboundPayload {
  return {
    accountId: parseString(body.accountId, "accountId"),
    messageId: parseString(body.messageId, "messageId"),
    senderId: parseString(body.senderId, "senderId"),
    text: typeof body.text === "string" ? body.text : "",
    ...(typeof body.conversationId === "string" ? { conversationId: body.conversationId } : {}),
    ...(typeof body.timestamp === "number" ? { timestamp: body.timestamp } : {}),
    ...(body.isGroup === true ? { isGroup: true } : {}),
    ...(typeof body.replyToId === "string" ? { replyToId: body.replyToId } : {}),
    ...(Array.isArray(body.media) ? { media: parseInboundMedia(body.media) } : {})
  };
}

function parseInboundMedia(value: unknown[]): NonNullable<OpenClawInboundPayload["media"]> {
  const media: NonNullable<OpenClawInboundPayload["media"]> = [];
  for (const item of value.slice(0, 1)) {
    if (!item || typeof item !== "object") continue;
    const { data, sha256, size, contentType, fileName } = item as Record<string, unknown>;
    if (
      typeof data !== "string" ||
      typeof sha256 !== "string" ||
      typeof contentType !== "string" ||
      typeof size !== "number" ||
      !Number.isSafeInteger(size)
    )
      continue;
    media.push({
      data,
      sha256,
      size,
      contentType: contentType.slice(0, 128),
      ...(typeof fileName === "string" ? { fileName: fileName.slice(0, 200) } : {})
    });
  }
  return media;
}

/** The gateway-facing half, registered only on relay hosts. */
export function registerLinkedGatewayRelayRoutes(
  app: FastifyInstance,
  store: Cp2Store,
  secret: string
): void {
  const flush = () => (store as Store).flush?.();
  const business = (accountId: unknown) => {
    if (typeof accountId !== "string") return undefined;
    return store
      .linkedWhatsAppGatewayRecords()
      .find((record) => openClawAccountId(record.businessId) === accountId);
  };

  registerSignedBridgeRoutes(app, secret, {
    "/internal/whatsapp-linked/gateway/poll": async (body) => {
      const accounts = parseAccounts(body.accounts);
      const now = new Date();
      const tasks = [];
      for (const record of store.linkedWhatsAppGatewayRecords(now)) {
        const accountId = openClawAccountId(record.businessId);
        const account = accounts.get(accountId);
        if (record.logout) {
          if (account?.linked) tasks.push({ accountId, logout: true });
          else store.clearLinkedWhatsAppGatewayLogout(record.businessId, now);
          continue;
        }
        const state = account?.connected
          ? "CONNECTED"
          : account?.linked
            ? "RECONNECTING"
            : record.link
              ? "PAIRING"
              : record.state === "CONNECTED" || record.state === "RECONNECTING"
                ? "AUTH_REQUIRED"
                : (record.state ?? "DISCONNECTED");
        const status = store.linkedWhatsAppDeviceStatus(record.businessId, record.ownerId, now);
        const seen = status.deviceSeenAt ? Date.parse(status.deviceSeenAt) : 0;
        if (state !== record.state || now.getTime() - seen >= checkInMs)
          store.recordLinkedWhatsAppDeviceState({
            businessId: record.businessId,
            ownerId: record.ownerId,
            state,
            host: "openclaw",
            now
          });
        if (state === "PAIRING") {
          tasks.push({ accountId, link: true });
          continue;
        }
        if (state !== "CONNECTED") continue;
        const pulled = await store.pullLinkedWhatsAppDeviceOutbox({
          businessId: record.businessId,
          ownerId: record.ownerId,
          claimant: gatewayClaimant,
          now
        });
        tasks.push({
          accountId,
          sends: pulled.sends.map((send) => ({ ...send, to: openClawTarget(send.chat) })),
          receipts: pulled.receipts,
          more: pulled.more
        });
      }
      await flush();
      return { code: 200, body: { tasks } };
    },
    "/internal/whatsapp-linked/gateway/qr": async (body) => {
      const record = business(body.accountId);
      const qr = typeof body.qr === "string" ? body.qr : "";
      if (!record || !/^data:image\/png;base64,[A-Za-z0-9+/=]{1,200000}$/.test(qr))
        return { code: 404, body: { error: "not_pending" } };
      if (!store.recordLinkedWhatsAppGatewayQr({ businessId: record.businessId, qr }))
        return { code: 404, body: { error: "not_pending" } };
      await flush();
      return { code: 202, body: { accepted: true } };
    },
    "/internal/whatsapp-linked/gateway/ack": async (body) => {
      const record = business(body.accountId);
      const acks = parseLinkedDeviceAcks(body.results);
      if (!record || !acks) return { code: 400, body: { error: "invalid_ack" } };
      const result = store.acknowledgeLinkedWhatsAppDeviceOutbox({
        businessId: record.businessId,
        ownerId: record.ownerId,
        acks
      });
      await flush();
      return { code: 200, body: result };
    },
    "/internal/whatsapp-linked/openclaw/inbound": async (body) => {
      const payload = parseOpenClawInbound(body);
      const record = business(payload.accountId);
      if (!record || record.state !== "CONNECTED")
        return { code: 409, body: { error: "not_held" } };
      const chat = openClawChatJid(payload.conversationId ?? payload.senderId, payload.isGroup);
      const sender = openClawChatJid(payload.senderId);
      const attachment = payload.media?.[0];
      if (!chat || !sender || (!payload.text.trim() && !attachment) || payload.text.length > 4000)
        return { code: 202, body: { accepted: false } };
      const described = attachment ? openClawLinkedMedia(payload.messageId, attachment) : undefined;
      let media: LinkedDownloadedMedia[] = [];
      if (attachment && described)
        try {
          media = [validateLinkedMedia(described, Buffer.from(attachment.data, "base64"))];
        } catch (error) {
          if (!(error instanceof LinkedMediaRejected)) throw error;
        }
      const message = {
        id: payload.messageId,
        chat,
        sender,
        text:
          attachment && media.length === 0
            ? `${payload.text}\n${linkedMediaRejectedText}`.trim()
            : openClawMessageText(payload.text, described),
        timestamp: new Date(payload.timestamp ?? Date.now()).toISOString(),
        ...(payload.replyToId ? { replyTo: payload.replyToId } : {})
      };
      if (store.hasLinkedWhatsAppMessage(record.businessId, record.ownerId, message))
        return { code: 202, body: { accepted: true, duplicate: true } };
      try {
        await store.ingestLinkedWhatsAppMessage({
          businessId: record.businessId,
          ownerId: record.ownerId,
          ...message,
          ...(media.length ? { media } : {})
        });
      } catch (error) {
        // A chat the owner has not approved: dropped, like the connector's own filter.
        if (error instanceof Cp2Error && error.code === "conversation_channel_not_found")
          return { code: 202, body: { accepted: false } };
        throw error;
      }
      await flush();
      return { code: 202, body: { accepted: true } };
    }
  });
}

function parseAccounts(value: unknown): Map<string, GatewayAccount> {
  const accounts = new Map<string, GatewayAccount>();
  if (!Array.isArray(value)) return accounts;
  for (const item of value.slice(0, 1000)) {
    if (!item || typeof item !== "object") continue;
    const { accountId, linked, connected } = item as Record<string, unknown>;
    if (typeof accountId !== "string" || accountId.length > 64) continue;
    accounts.set(accountId, { accountId, linked: linked === true, connected: connected === true });
  }
  return accounts;
}
