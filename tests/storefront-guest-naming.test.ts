import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";

type App = ReturnType<typeof buildApi>;
type Conversation = { id: string; title: string | null };
type Customer = { id: string; name: string; phone: string | null };

describe("a shop-link guest who checks out is named in the owner's inbox", () => {
  it("names the conversation and customer from checkout, once, without overriding the owner", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await createOwnerBusiness(app, "254700000701", "Naming Shop", "1701");
    const shop = owner.business.grogoniId;
    const product = await post<{ id: string }>(
      app,
      `/businesses/${owner.business.id}/products`,
      { name: "Rice", sku: "RICE-701", unit: "kg", quantity: 10, sellingPrice: 200 },
      owner.cookie
    );
    const guest = await post<{ conversationId: string; capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "browser-visitor-701", displayName: null }
    );

    expect((await conversation(app, owner.cookie, guest.conversationId)).title).toBe(
      "Naming Shop storefront customer"
    );
    const checkout = (customerName: string, phone: string) =>
      post(app, `/public/storefronts/${shop}/orders`, {
        capabilityToken: guest.capabilityToken,
        customerName,
        phone,
        note: null,
        items: [{ productId: product.id, quantity: 1 }]
      });

    await checkout("Amina Wanjiru", "+254700111222");
    expect((await conversation(app, owner.cookie, guest.conversationId)).title).toBe(
      "Amina Wanjiru"
    );
    const customers = await customerList(app, owner);
    expect(customers).toEqual([
      expect.objectContaining({ name: "Amina Wanjiru", phone: "+254700111222" })
    ]);

    // A later checkout under a corrected name follows it; the first phone stays.
    await checkout("Amina W.", "+254700999999");
    expect((await conversation(app, owner.cookie, guest.conversationId)).title).toBe("Amina W.");
    expect(await customerList(app, owner)).toEqual([
      expect.objectContaining({ name: "Amina W.", phone: "+254700111222" })
    ]);

    // Once the owner renames the chat, checkout leaves their name alone.
    const renamed = await app.inject({
      method: "PATCH",
      url: `/v1/conversations/${guest.conversationId}`,
      headers: { "content-type": "application/json", cookie: owner.cookie },
      payload: JSON.stringify({ title: "Amina (Westlands)" })
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    await checkout("Someone Else", "+254700000000");
    expect((await conversation(app, owner.cookie, guest.conversationId)).title).toBe(
      "Amina (Westlands)"
    );
    await app.close();
  });
});

async function conversation(app: App, cookie: string, id: string): Promise<Conversation> {
  const response = await app.inject({
    method: "GET",
    url: "/v1/conversations",
    headers: { cookie }
  });
  expect(response.statusCode, response.body).toBe(200);
  const found = response
    .json<{ conversations: Conversation[] }>()
    .conversations.find((item) => item.id === id);
  expect(found).toBeDefined();
  return found as Conversation;
}

async function customerList(app: App, owner: { business: { id: string }; cookie: string }) {
  const response = await app.inject({
    method: "GET",
    url: `/businesses/${owner.business.id}/customers`,
    headers: { cookie: owner.cookie }
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<Customer[]>();
}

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
