/**
 * HTTP surface for shop pages (docs/commerce/shop-pages.md). The owner's shelf lives under the
 * business; the page itself is public at /public/pages/:token, read-only and never cached.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readSessionCookie, type Cp2Store } from "../../store.js";
import { sendCp2Error, type BusinessParams } from "../../route-helpers.js";

type PageParams = BusinessParams & { pageId: string };

export function registerShopPageRoutes(app: FastifyInstance, store: Cp2Store): void {
  app.get(
    "/businesses/:businessId/pages",
    async (request: FastifyRequest<{ Params: BusinessParams }>, reply) => {
      try {
        return store.listShopPages({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.post(
    "/businesses/:businessId/pages",
    async (
      request: FastifyRequest<{ Params: BusinessParams; Body: { kind?: unknown } | undefined }>,
      reply
    ) => {
      try {
        return store.createShopPage({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          kind: request.body?.kind
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.post(
    "/businesses/:businessId/pages/:pageId/link",
    async (request: FastifyRequest<{ Params: PageParams }>, reply) => {
      try {
        return store.renewShopPageLink({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          pageId: request.params.pageId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.delete(
    "/businesses/:businessId/pages/:pageId/link",
    async (request: FastifyRequest<{ Params: PageParams }>, reply) => {
      try {
        return store.stopSharingShopPage({
          sessionId: readSessionCookie(request.headers.cookie),
          businessId: request.params.businessId,
          pageId: request.params.pageId
        });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.post(
    "/public/pages/:token/open",
    async (request: FastifyRequest<{ Params: { token: string } }>, reply) => {
      try {
        return store.recordShopPageOpen({ token: request.params.token });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );

  app.get(
    "/public/pages/:token",
    async (request: FastifyRequest<{ Params: { token: string } }>, reply) => {
      try {
        reply.header("cache-control", "no-store");
        return store.getPublicShopPage({ token: request.params.token });
      } catch (error) {
        return sendCp2Error(reply, error);
      }
    }
  );
}
