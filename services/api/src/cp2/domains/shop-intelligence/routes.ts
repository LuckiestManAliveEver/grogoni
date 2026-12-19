import type { FastifyInstance, FastifyRequest } from "fastify";
import { Cp2Error } from "../../cp2-error.js";
import { readSessionCookie, type Cp2Store } from "../../store.js";
import { sendCp2Error, type BusinessParams } from "../../route-helpers.js";

export function registerShopIntelligenceRoutes(app: FastifyInstance, store: Cp2Store): void {
  app.get(
    "/businesses/:businessId/shop-intelligence/records",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        reply.header("cache-control", "no-store");
        return {
          records: await store.listShopIntelligenceFoundationRecords({
            sessionId: readSessionCookie(request.headers.cookie),
            businessId: request.params.businessId
          })
        };
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
  app.get(
    "/businesses/:businessId/shop-intelligence",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        reply.header("cache-control", "no-store");
        const input = {
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        };
        const policy = store.getShopIntelligencePolicy(input);
        const runtime = store.getAgentRuntime(input);
        return {
          businessId: input.businessId,
          agent: { id: runtime.agentId, name: runtime.identity.agentName },
          profileModel: { id: runtime.model.modelId, provider: runtime.model.provider },
          policy
        };
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
  app.get(
    "/businesses/:businessId/shop-intelligence/tasks",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        reply.header("cache-control", "no-store");
        return {
          tasks: store.listShopIntelligenceTaskDrafts({
            sessionId: readSessionCookie(request.headers.cookie),
            businessId: request.params.businessId
          })
        };
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
  app.post(
    "/businesses/:businessId/shop-intelligence/tasks",
    async (request: FastifyRequest<{ Params: BusinessParams; Body: unknown }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        const body =
          typeof request.body === "object" && request.body !== null
            ? (request.body as Record<string, unknown>)
            : {};
        reply.header("cache-control", "no-store");
        return reply.code(201).send(
          store.createShopIntelligenceTaskDraft({
            sessionId: readSessionCookie(request.headers.cookie),
            businessId: request.params.businessId,
            taskKey: body.taskKey,
            version: body.version,
            description: body.description,
            risk: body.risk,
            inputSchema: body.inputSchema,
            outputSchema: body.outputSchema
          })
        );
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
  app.get(
    "/businesses/:businessId/shop-intelligence/policy",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        reply.header("cache-control", "no-store");
        return store.getShopIntelligencePolicy({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
  app.put(
    "/businesses/:businessId/shop-intelligence/policy",
    async (request: FastifyRequest<{ Params: BusinessParams; Body: unknown }>, reply) => {
      try {
        requireShopIntelligenceEnabled();
        await store.assertShopIntelligenceOwner({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        const body =
          typeof request.body === "object" && request.body !== null
            ? (request.body as Record<string, unknown>)
            : {};
        reply.header("cache-control", "no-store");
        return store.setShopIntelligencePolicy({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          monthlyBudgetMinor: body.monthlyBudgetMinor,
          ...(body.automaticLearningAuthorized === undefined
            ? {}
            : { automaticLearningAuthorized: body.automaticLearningAuthorized })
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
}

function requireShopIntelligenceEnabled(): void {
  if (process.env.SHOP_INTELLIGENCE_ENABLED !== "true") {
    throw new Cp2Error(
      403,
      "SHOP_INTELLIGENCE_DISABLED",
      "Shop intelligence settings are disabled."
    );
  }
}
