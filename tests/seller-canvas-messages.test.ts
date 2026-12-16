import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ConversationMessageSummary, GrogoniSessionContext } from "@grogoni/shared-types";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

// The seller canvas's turns (docs/frontend/frontend.md, "Seller canvas"): the owner's client posts
// today's summary ("seller-today", PR 2), helpers' jobs ("seller-job", PR 3) and the shop and
// settings cards ("seller-menu", PR 4) into the home conversation.

describe("seller canvas messages", () => {
  it("accept today's summary once per shop and day, in seller mode for the active shop only", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const cookie = await signUp(app, "254700000191");
    const shop = await send<{ business: { id: string } }>(
      app,
      "POST",
      "/businesses",
      { name: "Mama Wanjiru Duka", language: "en" },
      cookie
    );
    const shopId = shop.json.business.id;
    const context = (
      await send<GrogoniSessionContext>(app, "GET", "/v1/session/context", null, cookie)
    ).json;
    const message = (day: string) => ({
      conversationId: context.conversationId,
      clientMessageId: `seller-today-${shopId}-${day}`,
      author: "agent",
      content: { type: "seller-today", shopId, day }
    });

    const marketplace = await send(app, "POST", "/v1/messages", message("2026-12-15"), cookie);
    expect(marketplace.status).toBe(403);
    expect(marketplace.json).toMatchObject({ code: "seller_context_required" });

    const seller = await send(
      app,
      "PATCH",
      "/v1/session/context",
      {
        mode: "seller",
        activeShopId: shopId,
        activeSurface: "owner-controls",
        expectedSessionVersion: context.sessionVersion
      },
      cookie
    );
    expect(seller.status).toBe(200);

    const first = await send<ConversationMessageSummary>(
      app,
      "POST",
      "/v1/messages",
      message("2026-12-15"),
      cookie
    );
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({
      author: "agent",
      content: { type: "seller-today", shopId, day: "2026-12-15" }
    });
    const again = await send<ConversationMessageSummary>(
      app,
      "POST",
      "/v1/messages",
      message("2026-12-15"),
      cookie
    );
    expect(again.json.id).toBe(first.json.id);

    for (const day of ["2026-02-30", "15-12-2026", "today"]) {
      const invalid = await send(app, "POST", "/v1/messages", message(day), cookie);
      expect(invalid.status).toBe(400);
      expect(invalid.json).toMatchObject({ code: "message_content_invalid" });
    }

    const stranger = await signUp(app, "254700000192");
    const strangerContext = (
      await send<GrogoniSessionContext>(app, "GET", "/v1/session/context", null, stranger)
    ).json;
    const foreign = await send(
      app,
      "POST",
      "/v1/messages",
      { ...message("2026-12-15"), conversationId: strangerContext.conversationId },
      stranger
    );
    expect(foreign.status).toBeGreaterThanOrEqual(403);
    await app.close();
  });

  it("accept a helper's job by turn id under the same rule, once per job", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const cookie = await signUp(app, "254700000193");
    const shop = await send<{ business: { id: string } }>(
      app,
      "POST",
      "/businesses",
      { name: "Duka la Kamau", language: "en" },
      cookie
    );
    const shopId = shop.json.business.id;
    const context = (
      await send<GrogoniSessionContext>(app, "GET", "/v1/session/context", null, cookie)
    ).json;
    const job = (turnId: string) => ({
      conversationId: context.conversationId,
      clientMessageId: `seller-job-${turnId || "blank"}`,
      author: "agent",
      content: { type: "seller-job", shopId, turnId }
    });

    const marketplace = await send(app, "POST", "/v1/messages", job("turn-1"), cookie);
    expect(marketplace.status).toBe(403);
    expect(marketplace.json).toMatchObject({ code: "seller_context_required" });

    await send(
      app,
      "PATCH",
      "/v1/session/context",
      {
        mode: "seller",
        activeShopId: shopId,
        activeSurface: "owner-controls",
        expectedSessionVersion: context.sessionVersion
      },
      cookie
    );
    const first = await send<ConversationMessageSummary>(
      app,
      "POST",
      "/v1/messages",
      job("turn-1"),
      cookie
    );
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({
      author: "agent",
      content: { type: "seller-job", shopId, turnId: "turn-1" }
    });
    const again = await send<ConversationMessageSummary>(
      app,
      "POST",
      "/v1/messages",
      job("turn-1"),
      cookie
    );
    expect(again.json.id).toBe(first.json.id);

    const blank = await send(app, "POST", "/v1/messages", job(""), cookie);
    expect(blank.status).toBe(400);

    // PRs 4 and 4b: the shop, settings and messages cards, under the same rule; no other menu.
    const menu = (name: string) => ({
      conversationId: context.conversationId,
      clientMessageId: `seller-menu-${name}-ask-1`,
      author: "agent",
      content: { type: "seller-menu", shopId, menu: name }
    });
    for (const name of ["shop", "settings", "messages", "session"]) {
      const card = await send<ConversationMessageSummary>(
        app,
        "POST",
        "/v1/messages",
        menu(name),
        cookie
      );
      expect(card.status).toBe(200);
      expect(card.json.content).toEqual({ type: "seller-menu", shopId, menu: name });
    }
    const unknown = await send(app, "POST", "/v1/messages", menu("reports"), cookie);
    expect(unknown.status).toBe(400);

    // PR 8: the history card; a name of at most 80 characters and a real date.
    const history = (name: string, since: string) => ({
      conversationId: context.conversationId,
      clientMessageId: `seller-history-${name.length}-${since}`,
      author: "agent",
      content: { type: "seller-history", shopId, name, since }
    });
    const asked = await send<ConversationMessageSummary>(
      app,
      "POST",
      "/v1/messages",
      history("Kamau", "2026-12-01T00:00:00.000Z"),
      cookie
    );
    expect(asked.status).toBe(200);
    expect(asked.json.content).toMatchObject({ type: "seller-history", name: "Kamau" });
    for (const [name, since] of [
      ["", "2026-12-01T00:00:00.000Z"],
      ["x".repeat(81), "2026-12-01T00:00:00.000Z"],
      ["Kamau", "this month"]
    ] as const)
      expect((await send(app, "POST", "/v1/messages", history(name, since), cookie)).status).toBe(
        400
      );
    await app.close();
  });
});

async function signUp(app: FastifyInstance, contact: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ method: "phone", contact, pin: "3927" })
  });
  const header = response.headers["set-cookie"];
  const cookie = Array.isArray(header) ? header[0] : header;
  if (cookie === undefined) throw new Error("Session cookie missing");
  return cookie.split(";", 1)[0] ?? cookie;
}

async function send<T = unknown>(
  app: FastifyInstance,
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload: unknown,
  cookie: string
): Promise<{ status: number; json: T }> {
  const response = await app.inject({
    method,
    url,
    headers: {
      cookie,
      ...(payload === null ? {} : { "content-type": "application/json" })
    },
    ...(payload === null ? {} : { payload: JSON.stringify(payload) })
  });
  return { status: response.statusCode, json: response.json<T>() };
}
