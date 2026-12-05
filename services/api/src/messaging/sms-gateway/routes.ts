import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SmsSimUsage } from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2/cp2-error.js";
import { sendCp2Error } from "../../cp2/route-helpers.js";
import { readSessionCookie, type Cp2Store } from "../../cp2/store.js";
import type { SmsActor, SmsGatewayService } from "./service.js";
import { smsWebhookLimits, SmsWebhookError } from "./webhook.js";

type Body = Record<string, unknown>;

/**
 * Android SMS Gateway companion routes (docs/messaging/android-sms-gateway/api.md). Every
 * management route is limited to the shop owner; connecting a gateway, enabling incoming sync,
 * rotating secrets and granting agents SMS authority also need a PIN proven in the last 15 min.
 */
export function registerSmsGatewayRoutes(
  app: FastifyInstance,
  store: Cp2Store,
  service: SmsGatewayService
): void {
  const owner = (
    request: FastifyRequest,
    businessId: unknown,
    options: { highRisk?: boolean } = {}
  ): SmsActor & { businessId: string } => {
    const id = requiredString(businessId, "businessId", 120);
    const actor = store.authorizeSmsGatewayActor({
      sessionId: readSessionCookie(request.headers.cookie),
      businessId: id,
      permission: "business:write",
      highRisk: options.highRisk === true
    });
    if (store.shopOwnerAccountId(id) !== actor.accountId) {
      throw new Cp2Error(403, "permission_denied", "Only the shop owner manages the SMS phone.");
    }
    return { ...actor, businessId: id };
  };

  const handle =
    <R>(
      work: (
        request: FastifyRequest<{
          Body: Body;
          Params: Record<string, string>;
          Querystring: Record<string, string>;
        }>
      ) => Promise<R>
    ) =>
    async (
      request: FastifyRequest<{
        Body: Body;
        Params: Record<string, string>;
        Querystring: Record<string, string>;
      }>,
      reply: FastifyReply
    ) => {
      try {
        reply.header("cache-control", "no-store");
        return await work(request);
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    };

  app.get(
    "/v1/sms-gateway/status",
    handle(async (request) => {
      const actor = owner(request, request.query.businessId);
      return service.status(actor);
    })
  );

  app.post(
    "/v1/sms-gateway/connections",
    handle(async (request) => {
      const body = request.body ?? {};
      const actor = owner(request, body.businessId, { highRisk: true });
      const mode = body.mode === "cloud" ? "cloud" : body.mode === "private" ? "private" : null;
      if (mode === null)
        throw new Cp2Error(400, "sms_gateway_mode_invalid", "Choose private or cloud mode.");
      const cloud = body.cloudCredentials as Body | undefined;
      return service.startConnection(actor, {
        mode,
        businessId: actor.businessId,
        disclosureAccepted: body.disclosureAccepted === true,
        ...(cloud === undefined
          ? {}
          : {
              cloudCredentials: {
                login: requiredString(cloud.login, "login", 64),
                password: requiredString(cloud.password, "password", 128)
              }
            })
      });
    })
  );

  app.post(
    "/v1/sms-gateway/pairings/:pairingId/poll",
    handle(async (request) => {
      const actor = owner(request, request.body?.businessId);
      return service.pollPairing(
        actor,
        requiredString(request.params.pairingId, "pairingId", 64),
        requiredString(request.body?.pairingToken, "pairingToken", 128)
      );
    })
  );

  app.post(
    "/v1/sms-gateway/pairings/:pairingId/code",
    handle(async (request) => {
      const actor = owner(request, request.body?.businessId);
      return service.refreshPairingCode(
        actor,
        requiredString(request.params.pairingId, "pairingId", 64),
        requiredString(request.body?.pairingToken, "pairingToken", 128)
      );
    })
  );

  app.patch(
    "/v1/sms-gateway/connection/preferences",
    handle(async (request) => {
      const body = request.body ?? {};
      const actor = owner(request, body.businessId, { highRisk: body.incomingEnabled === true });
      return service.updatePreferences(actor, {
        ...(typeof body.outgoingEnabled === "boolean"
          ? { outgoingEnabled: body.outgoingEnabled }
          : {}),
        ...(typeof body.incomingEnabled === "boolean"
          ? { incomingEnabled: body.incomingEnabled }
          : {}),
        ...(Array.isArray(body.allowedSenders)
          ? {
              allowedSenders: body.allowedSenders.map((value) =>
                requiredString(value, "allowedSenders", 32)
              )
            }
          : {}),
        ...(typeof body.retentionDays === "number" ? { retentionDays: body.retentionDays } : {})
      });
    })
  );

  app.put(
    "/v1/sms-gateway/connection/devices/:deviceId/preferred",
    handle(async (request) => {
      const actor = owner(request, request.body?.businessId);
      return service.setPreferredDevice(
        actor,
        requiredString(request.params.deviceId, "deviceId", 64)
      );
    })
  );

  app.put(
    "/v1/sms-gateway/connection/devices/:deviceId/sims/:simNumber",
    handle(async (request) => {
      const actor = owner(request, request.body?.businessId);
      const simNumber = Number.parseInt(request.params.simNumber ?? "", 10);
      const usage = request.body?.usage;
      if (usage !== "business" && usage !== "personal" && usage !== null) {
        throw new Cp2Error(400, "sms_sim_usage_invalid", "Mark the SIM as business or personal.");
      }
      return service.setSimUsage(
        actor,
        requiredString(request.params.deviceId, "deviceId", 64),
        simNumber,
        usage as SmsSimUsage | null
      );
    })
  );

  app.post(
    "/v1/sms-gateway/connection/rotate",
    handle(async (request) =>
      service.rotateWebhookSecrets(owner(request, request.body?.businessId, { highRisk: true }))
    )
  );

  app.delete(
    "/v1/sms-gateway/connection",
    handle(async (request) => {
      await service.disconnect(owner(request, request.query.businessId));
      return { disconnected: true };
    })
  );

  app.post(
    "/v1/sms-gateway/connection/agent-stop",
    handle(async (request) =>
      service.setAgentEmergencyStop(
        owner(request, request.body?.businessId),
        request.body?.stopped !== false
      )
    )
  );

  app.get(
    "/v1/sms-gateway/agent-grants",
    handle(async (request) => ({
      grants: await service.listAgentGrants(owner(request, request.query.businessId))
    }))
  );

  app.post(
    "/v1/sms-gateway/agent-grants",
    handle(async (request) => {
      const body = request.body ?? {};
      const actor = owner(request, body.businessId, { highRisk: true });
      const list = (value: unknown, label: string) => {
        if (value === undefined) return [];
        if (!Array.isArray(value))
          throw new Cp2Error(400, "validation_failed", `${label} must be a list.`);
        return value;
      };
      const number = (value: unknown, fallback: number) =>
        typeof value === "number" ? value : fallback;
      return service.createAgentGrant(actor, {
        businessId: actor.businessId,
        agentId: requiredString(body.agentId, "agentId", 120),
        categories: list(body.categories, "categories").map((value) =>
          requiredString(value, "category", 40)
        ),
        contacts: list(body.contacts, "contacts").map((value) =>
          requiredString(value, "contact", 32)
        ),
        conversationIds: list(body.conversationIds, "conversationIds").map((value) =>
          requiredString(value, "conversationId", 120)
        ),
        simNumbers: list(body.simNumbers, "simNumbers").map((value) => Number(value)),
        maxPerHour: number(body.maxPerHour, 10),
        maxPerDay: number(body.maxPerDay, 50),
        maxSegmentsPerMessage: number(body.maxSegmentsPerMessage, 2),
        maxSegmentsPerDay: number(body.maxSegmentsPerDay, 100),
        estimatedCostPerSegmentKes:
          typeof body.estimatedCostPerSegmentKes === "number"
            ? body.estimatedCostPerSegmentKes
            : null,
        maxEstimatedSpendPerDayKes:
          typeof body.maxEstimatedSpendPerDayKes === "number"
            ? body.maxEstimatedSpendPerDayKes
            : null,
        canReadConversations: body.canReadConversations === true,
        expiresInDays: number(body.expiresInDays, 30)
      });
    })
  );

  app.delete(
    "/v1/sms-gateway/agent-grants/:grantId",
    handle(async (request) => {
      await service.revokeAgentGrant(
        owner(request, request.query.businessId),
        requiredString(request.params.grantId, "grantId", 64)
      );
      return { revoked: true };
    })
  );

  app.post(
    "/v1/sms-gateway/dispatches/:dispatchId/cancel",
    handle(async (request) => {
      const row = await service.cancelDispatch(
        owner(request, request.body?.businessId),
        requiredString(request.params.dispatchId, "dispatchId", 64)
      );
      return { id: row.id, state: row.state };
    })
  );

  app.post(
    "/v1/sms-gateway/dispatches/:dispatchId/resolve",
    handle(async (request) => {
      const decision = request.body?.decision;
      if (decision !== "retry" && decision !== "mark_failed") {
        throw new Cp2Error(400, "sms_decision_invalid", "Choose retry or mark as failed.");
      }
      const row = await service.resolveUncertain(
        owner(request, request.body?.businessId),
        requiredString(request.params.dispatchId, "dispatchId", 64),
        decision
      );
      return { id: row.id, state: row.state };
    })
  );

  app.get(
    "/v1/sms-gateway/metrics",
    handle(async (request) => {
      owner(request, request.query.businessId);
      return { latency: service.latency.summary() };
    })
  );

  app.get(
    "/v1/sms-gateway/audit",
    handle(async (request) => ({
      events: await service.auditTrail(owner(request, request.query.businessId))
    }))
  );

  // Webhooks from the phone. Authenticated by a per-connection 256-bit URL token and, in private
  // mode, an HMAC signature over the exact bytes. No cookies, no session.
  void app.register(async (webhook) => {
    webhook.removeContentTypeParser("application/json");
    webhook.addContentTypeParser(
      "application/json",
      { parseAs: "buffer", bodyLimit: smsWebhookLimits.maxBodyBytes },
      (_request, body, done) => done(null, body)
    );
    webhook.post(
      "/v1/sms-gateway/webhooks/:token",
      { bodyLimit: smsWebhookLimits.maxBodyBytes },
      async (request: FastifyRequest<{ Params: { token: string }; Body: Buffer }>, reply) => {
        try {
          if (!Buffer.isBuffer(request.body)) {
            return reply.code(415).send({ code: "webhook_content_type" });
          }
          const result = await service.handleWebhook({
            token: request.params.token,
            headers: request.headers,
            rawBody: request.body
          });
          return reply.code(200).send(result);
        } catch (error) {
          if (error instanceof SmsWebhookError) {
            request.log.warn(
              { event: "sms_gateway.webhook_rejected", code: error.code },
              "SMS gateway webhook rejected."
            );
            // 4xx other than 429 stops upstream retries of a forged or malformed event.
            return reply.code(error.statusCode).send({ code: error.code });
          }
          return sendCp2Error(reply, error);
        }
      }
    );
  });
}

function requiredString(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new Cp2Error(400, "validation_failed", `${label} is required.`);
  }
  return value.trim();
}
