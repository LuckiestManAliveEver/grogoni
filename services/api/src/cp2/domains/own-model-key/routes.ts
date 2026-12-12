import type { FastifyInstance, FastifyRequest } from "fastify";
import type { OwnModelKeyInput } from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";
import { readSessionCookie, type Cp2Store } from "../../store.js";
import { sendCp2Error, type BusinessParams } from "../../route-helpers.js";

/** The owner's own model key (docs/agents/own-model-key.md). Owner only; the key is never returned. */
export function registerOwnModelKeyRoutes(app: FastifyInstance, store: Cp2Store): void {
  app.get(
    "/businesses/:businessId/own-model-key",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        return store.getOwnModelKey({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.put(
    "/businesses/:businessId/own-model-key",
    async (request: FastifyRequest<{ Params: BusinessParams; Body: unknown }>, reply) => {
      try {
        return await store.saveOwnModelKey({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          key: parseOwnModelKeyInput(request.body)
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  // What OpenRouter says the saved key has spent, and its limit (the spending cap).
  app.get(
    "/businesses/:businessId/own-model-key/spend",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        const response = await store.getOwnModelKeySpend({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
        reply.header("cache-control", "no-store");
        return response;
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.delete(
    "/businesses/:businessId/own-model-key",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        return store.removeOwnModelKey({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
}

function parseOwnModelKeyInput(body: unknown): OwnModelKeyInput {
  const value = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (typeof value.enabled !== "boolean")
    throw new Cp2Error(400, "own_model_key_invalid", "Say whether to use your key.");
  if (value.apiKey !== undefined && typeof value.apiKey !== "string")
    throw new Cp2Error(400, "own_model_key_invalid", "Paste the whole key, with no spaces.");
  return {
    enabled: value.enabled,
    ...(typeof value.apiKey === "string" ? { apiKey: value.apiKey } : {})
  };
}
