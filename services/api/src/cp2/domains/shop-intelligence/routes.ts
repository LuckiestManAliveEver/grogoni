import type { FastifyInstance, FastifyRequest } from "fastify";
import { readSessionCookie, type Cp2Store } from "../../store.js";
import { sendCp2Error, type BusinessParams } from "../../route-helpers.js";

export function registerShopIntelligenceRoutes(app: FastifyInstance, store: Cp2Store): void {
  app.get(
    "/businesses/:businessId/shop-intelligence/policy",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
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
        const body =
          typeof request.body === "object" && request.body !== null
            ? (request.body as Record<string, unknown>)
            : {};
        reply.header("cache-control", "no-store");
        return store.setShopIntelligencePolicy({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          monthlyBudgetMinor: body.monthlyBudgetMinor
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
}
