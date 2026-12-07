import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

type App = ReturnType<typeof buildApi>;
type ConversationMessage = { id: string; author: string; body: string; createdAt: string };

describe("shop replies reach the shop-link guest", () => {
  it("returns the guest's own conversation, with the shop's inbox replies marked as the shop", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app, "254700000601", "Reply Shop", "1601");
    const shop = owner.business.grogoniId;
    const guest = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "browser-visitor-601", displayName: null }
    );

    await post(app, `/public/storefronts/${shop}/messages`, {
      capabilityToken: guest.capabilityToken,
      body: "Is anyone there?",
      attachmentNames: []
    });
    const before = await read(app, shop, guest.capabilityToken);
    expect(before.messages.at(0)).toMatchObject({
      author: "customer",
      body: "Is anyone there?"
    });
    expect(before.messages.some((message) => message.author === "shop")).toBe(false);

    // The owner answers from their inbox, in the conversation the guest's session is bound to.
    await post(
      app,
      "/v1/messages",
      {
        conversationId: guest.conversationId,
        clientMessageId: "owner-reply-601",
        content: { type: "text", text: "Yes, we are open until 8." }
      },
      owner.cookie
    );

    const newest = before.messages.at(-1)?.createdAt ?? null;
    const after = await read(app, shop, guest.capabilityToken, newest);
    expect(after.messages).toEqual([
      expect.objectContaining({ author: "shop", body: "Yes, we are open until 8." })
    ]);
    await app.close();
  });

  it("reads nothing without a valid capability for that shop", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const first = await createOwnerBusiness(app, "254700000602", "First Shop", "1602");
    const second = await createOwnerBusiness(app, "254700000603", "Second Shop", "1603");
    const guest = await post<{ capabilityToken: string }>(
      app,
      `/public/storefronts/${first.business.grogoniId}/sessions`,
      { visitorId: "browser-visitor-602", displayName: null }
    );

    const otherShop = await readRaw(app, second.business.grogoniId, guest.capabilityToken);
    expect(otherShop.statusCode).toBe(401);
    const madeUp = await readRaw(app, first.business.grogoniId, "not-a-real-token");
    expect(madeUp.statusCode).toBe(401);
    const missing = await readRaw(app, first.business.grogoniId, null);
    expect(missing.statusCode).toBe(400);
    await app.close();
  });

  it("never shows one guest another guest's conversation", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app, "254700000604", "Busy Shop", "1604");
    const shop = owner.business.grogoniId;
    const amina = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "browser-visitor-604a", displayName: null }
    );
    const peter = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "browser-visitor-604b", displayName: null }
    );
    await post(
      app,
      "/v1/messages",
      {
        conversationId: amina.conversationId,
        clientMessageId: "owner-reply-604",
        content: { type: "text", text: "Amina, your order is packed." }
      },
      owner.cookie
    );

    const peters = await read(app, shop, peter.capabilityToken);
    expect(JSON.stringify(peters.messages)).not.toContain("Amina");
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

function readRaw(app: App, shop: string, token: string | null, after?: string | null) {
  return app.inject({
    method: "GET",
    url: `/public/storefronts/${shop}/conversation${after ? `?after=${encodeURIComponent(after)}` : ""}`,
    headers: token === null ? {} : { "x-grogoni-storefront-capability": token }
  });
}

async function read(app: App, shop: string, token: string, after?: string | null) {
  const response = await readRaw(app, shop, token, after);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers["cache-control"]).toBe("no-store");
  return response.json<{ messages: ConversationMessage[] }>();
}

function inject(app: App, url: string, payload: unknown, cookie?: string) {
  return app.inject({
    method: "POST",
    url,
    headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
    payload: JSON.stringify(payload)
  });
}

async function post<T = unknown>(
  app: App,
  url: string,
  payload: unknown,
  cookie?: string
): Promise<T> {
  const response = await inject(app, url, payload, cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}
