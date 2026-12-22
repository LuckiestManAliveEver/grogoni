import type { FastifyInstance } from "fastify";

import { parseRequestBody, parseString, sendCp2Error } from "../../route-helpers.js";
import { readSessionCookie, type Cp2Store } from "../../store.js";
import { parseMarketPrompt, parseMarketPurpose } from "./shared.js";

/** POST /v1/market/generate: the 3D market's model, for a signed-in shopper or shopkeeper. */
export function registerMarketRoutes(app: FastifyInstance, store: Cp2Store): void {
  app.post<{ Body: unknown }>("/v1/market/generate", async (request, reply) => {
    try {
      const body = parseRequestBody(request.body);
      return await store.generateMarketJson({
        sessionId: readSessionCookie(request.headers.cookie),
        purpose: parseMarketPurpose(parseString(body.purpose, "purpose")),
        prompt: parseMarketPrompt(parseString(body.prompt, "prompt"))
      });
    } catch (error) {
      return sendCp2Error(reply, error);
    }
  });
}
