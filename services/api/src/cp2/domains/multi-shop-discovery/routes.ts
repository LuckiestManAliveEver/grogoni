import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Cp2Store } from "../../store.js";
import { parseRequestBody, parseString, sendCp2Error } from "../../route-helpers.js";
import type { MultiShopQuery, MultiShopCartItem } from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2-error.js";
import { readSessionCookie } from "../../store.js";
import { MultiShopDiscoveryDomain } from "./store.js";

export async function registerMultiShopDiscoveryRoutes(fastify: FastifyInstance, store: Cp2Store) {
  const domain = new MultiShopDiscoveryDomain(store);

  fastify.post<{ Body: unknown }>(
    "/buy/multi-shop/discover",
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      try {
        const sessionId = readSessionCookie(request.headers.cookie);
        if (!sessionId) {
          const error = new Cp2Error(401, "unauthenticated", "Authentication required");
          return sendCp2Error(reply, error);
        }

        const body = parseRequestBody(request.body);
        const query = parseString(body.query, "query");

        const priceMinVal = body.priceMin;
        const priceMaxVal = body.priceMax;
        const maxResultsVal = body.maxResults;
        const sortByVal = body.sortBy;

        const multiShopQuery: MultiShopQuery = {
          query,
          maxResults:
            typeof maxResultsVal === "number"
              ? maxResultsVal
              : typeof maxResultsVal === "string"
                ? parseInt(maxResultsVal, 10)
                : 10
        };

        if (typeof priceMinVal === "number") multiShopQuery.priceMin = priceMinVal;
        else if (typeof priceMinVal === "string")
          multiShopQuery.priceMin = parseInt(priceMinVal, 10);

        if (typeof priceMaxVal === "number") multiShopQuery.priceMax = priceMaxVal;
        else if (typeof priceMaxVal === "string")
          multiShopQuery.priceMax = parseInt(priceMaxVal, 10);

        if (typeof sortByVal === "string")
          multiShopQuery.sortBy = sortByVal as
            "price_asc" | "price_desc" | "rating" | "delivery_time";

        const result = domain.discoverProducts({
          sessionId,
          query: multiShopQuery
        });

        const shops = domain.getShopsFromResults({
          sessionId,
          results: result.results
        });

        return reply.send({
          discovery: result,
          activeShops: shops
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  fastify.post<{ Body: unknown }>(
    "/buy/multi-shop/cart",
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      try {
        const sessionId = readSessionCookie(request.headers.cookie);
        if (!sessionId) {
          const error = new Cp2Error(401, "unauthenticated", "Authentication required");
          return sendCp2Error(reply, error);
        }

        const body = parseRequestBody(request.body);
        const items = body.items;

        if (!Array.isArray(items)) {
          const error = new Cp2Error(400, "invalid_items", "items must be an array");
          return sendCp2Error(reply, error);
        }

        const cartSummary = domain.createMultiShopCart({
          sessionId,
          items: items as MultiShopCartItem[]
        });

        return reply.send(cartSummary);
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  fastify.get<{ Params: { shopId: string } }>(
    "/buy/multi-shop/shops/:shopId",
    async (request: FastifyRequest<{ Params: { shopId: string } }>, reply) => {
      try {
        const sessionId = readSessionCookie(request.headers.cookie);
        if (!sessionId) {
          const error = new Cp2Error(401, "unauthenticated", "Authentication required");
          return sendCp2Error(reply, error);
        }

        const shopId = parseString(request.params.shopId, "shopId");
        const shop = domain.getShopContext({ sessionId, shopId });

        if (!shop) {
          const error = new Cp2Error(404, "shop_not_found", "Shop not found");
          return sendCp2Error(reply, error);
        }

        return reply.send(shop);
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
}
