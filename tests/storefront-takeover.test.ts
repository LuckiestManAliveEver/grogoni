/**
 * Nichukue (mockup 3, docs/commerce/live-storefront.md): the owner sees a live storefront chat,
 * takes it over so the helper stops answering that customer, replies as the shop, and hands it
 * back. A take-over lapses by itself after a quiet spell.
 */
import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import {
  storefrontCallSilenceMs,
  storefrontTakeoverIdleMs
} from "../services/api/src/cp2/domains/messaging/store";
import type { RuntimeModelProvider } from "../packages/shared-types/src";

type App = ReturnType<typeof buildApi>;

describe("Nichukue: taking over a storefront chat", () => {
  it("pauses the helper for that customer only, until handed back or quiet", async () => {
    let replies = 0;
    const provider: RuntimeModelProvider = {
      name: "takeover-test",
      async complete() {
        replies += 1;
        return {
          provider: "takeover-test",
          status: "available",
          outputText: JSON.stringify({ type: "response", message: "Ndiyo, tuko nazo." }),
          durationMs: 1,
          errorCode: null,
          metadata: {}
        };
      }
    } as RuntimeModelProvider;
    const store = createCp2Store({ runtimeModelProvider: provider });
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app, "254700000711", "Duka la Live", "7101");
    const shop = owner.business.grogoniId;
    const guest = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "visitor-711", displayName: null }
    );
    const other = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "visitor-712", displayName: null }
    );
    const ask = (token: string, body: string) =>
      post<{ agentReply: { body: string } | null }>(app, `/public/storefronts/${shop}/messages`, {
        capabilityToken: token,
        body,
        attachmentNames: []
      });

    expect((await ask(guest.capabilityToken, "Mna unga wa ngano?")).agentReply).toMatchObject({
      body: "Ndiyo, tuko nazo."
    });

    // The chat shows as live, with the helper answering.
    const live = await get<
      { conversationId: string; takeover: { active: boolean }; messages: { author: string }[] }[]
    >(app, `/businesses/${owner.business.id}/storefront/live`, owner.cookie);
    expect(live.map((chat) => chat.conversationId)).toEqual([guest.conversationId]);
    expect(live[0]!.takeover.active).toBe(false);
    expect(live[0]!.messages.map((message) => message.author)).toEqual(["customer", "agent"]);

    // Nichukue: the helper stays quiet for this customer, not for others.
    const url = `/businesses/${owner.business.id}/storefront/conversations/${guest.conversationId}/takeover`;
    const taken = await send<{ active: boolean; lapsesAt: string | null }>(
      app,
      "PUT",
      url,
      owner.cookie
    );
    expect(taken.active).toBe(true);
    const before = replies;
    expect((await ask(guest.capabilityToken, "Mnaleta Kasarani?")).agentReply).toBeNull();
    expect(replies).toBe(before);
    expect((await ask(other.capabilityToken, "Mna sukari?")).agentReply).not.toBeNull();

    // The owner answers as the shop, and the customer sees it from the shop.
    await post(
      app,
      "/v1/messages",
      {
        conversationId: guest.conversationId,
        clientMessageId: "owner-takeover-711",
        content: { type: "text", text: "Ndiyo, leo jioni." }
      },
      owner.cookie
    );
    const afterReply = await get<
      { conversationId: string; messages: { author: string; body: string }[] }[]
    >(app, `/businesses/${owner.business.id}/storefront/live`, owner.cookie);
    expect(
      afterReply.find((chat) => chat.conversationId === guest.conversationId)!.messages.at(-1)
    ).toMatchObject({ author: "shop", body: "Ndiyo, leo jioni." });

    // Rudisha: handed back, the helper answers again.
    expect(await send<{ active: boolean }>(app, "DELETE", url, owner.cookie)).toMatchObject({
      active: false
    });
    expect((await ask(guest.capabilityToken, "Asante!")).agentReply).not.toBeNull();

    // A take-over left alone lapses after the quiet spell.
    await send(app, "PUT", url, owner.cookie);
    const later = new Date(Date.now() + storefrontTakeoverIdleMs + 60_000);
    expect(
      (
        store as unknown as {
          messagingDomain: { storefrontTakenOver: (id: string, now: Date) => boolean };
        }
      ).messagingDomain.storefrontTakenOver(guest.conversationId, later)
    ).toBe(false);

    // Only people at this shop who may write to customers.
    const stranger = await createOwnerBusiness(app, "254700000713", "Duka Lingine", "7103");
    const refused = await app.inject({
      method: "PUT",
      url,
      headers: { cookie: stranger.cookie }
    });
    expect(refused.statusCode).toBe(403);
    await app.close();
  });
});

describe("a storefront customer's hands-free call", () => {
  it("shows the owner a customer on a call, until it ends or goes silent", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app, "254700000721", "Duka la Simu", "7201");
    const shop = owner.business.grogoniId;
    const guest = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "visitor-721", displayName: null }
    );
    const call = (state: string, token = guest.capabilityToken) =>
      app.inject({
        method: "POST",
        url: `/public/storefronts/${shop}/call`,
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ capabilityToken: token, state })
      });
    const live = () =>
      get<{ conversationId: string; call: { active: boolean; startedAt: string | null } }[]>(
        app,
        `/businesses/${owner.business.id}/storefront/live`,
        owner.cookie
      );

    // Nothing said yet: not live.
    expect(await live()).toEqual([]);
    const started = await call("start");
    expect(started.statusCode, started.body).toBe(200);
    expect(started.json()).toMatchObject({ active: true });
    // On a call before saying anything: live, and marked as a call.
    expect(await live()).toEqual([
      expect.objectContaining({
        conversationId: guest.conversationId,
        call: { active: true, startedAt: expect.any(String) }
      })
    ]);
    expect((await call("ping")).json()).toMatchObject({ active: true });

    // No ping for 45 seconds: over (a closed tab or lost signal).
    const domain = (
      store as unknown as {
        messagingDomain: {
          listLiveStorefrontConversations: (input: {
            sessionId: string | null;
            businessId: string;
            now: Date;
          }) => { call: { active: boolean } }[];
        };
      }
    ).messagingDomain;
    const sessionId = decodeURIComponent(owner.cookie.split("=")[1] ?? "");
    expect(
      domain.listLiveStorefrontConversations({
        sessionId,
        businessId: owner.business.id,
        now: new Date(Date.now() + storefrontCallSilenceMs + 5_000)
      })
    ).toEqual([]);

    expect((await call("end")).json()).toEqual({ active: false, startedAt: null });
    expect(await live()).toEqual([]);

    expect((await call("dial")).statusCode).toBe(400);
    expect((await call("start", "not-a-real-token")).statusCode).toBe(401);
    await app.close();
  });
});

async function createOwnerBusiness(app: App, destination: string, name: string, pin: string) {
  const signup = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ method: "phone", contact: destination, pin })
  });
  expect(signup.statusCode, signup.body).toBe(200);
  const header = signup.headers["set-cookie"];
  const cookie = String(Array.isArray(header) ? header[0] : header).split(";")[0] ?? "";
  const result = await post<{ business: { id: string; grogoniId: string } }>(
    app,
    "/businesses",
    { name, language: "en" },
    cookie
  );
  return { business: result.business, cookie };
}

async function post<T = unknown>(
  app: App,
  url: string,
  payload: unknown,
  cookie?: string
): Promise<T> {
  const response = await app.inject({
    method: "POST",
    url,
    headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
    payload: JSON.stringify(payload)
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}

async function get<T>(app: App, url: string, cookie: string): Promise<T> {
  const response = await app.inject({ method: "GET", url, headers: { cookie } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}

async function send<T = unknown>(
  app: App,
  method: "PUT" | "DELETE",
  url: string,
  cookie: string
): Promise<T> {
  const response = await app.inject({ method, url, headers: { cookie } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}
