import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { shelfOrder } from "../services/api/src/cp2/domains/market/shelf";
import { storefrontWantWords } from "../services/api/src/cp2/domains/sales/store";
import { createCp2Store } from "../services/api/src/cp2/store";

/*
 * What the market's seller side (docs/frontend/market.md, "Selling") needs from the API: answering a
 * market order, the shop's shelves in its own order, and what shoppers asked for that the shop does
 * not list.
 */
type App = ReturnType<typeof buildApi>;

describe("answering a market order", () => {
  it("accepts or declines a request once, without confirming or charging anything", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await createOwnerBusiness(app, "254700000811", "Kwa Mama Wanjiru", "1811");
    const shop = owner.business.grogoniId;
    const sugar = await post<{ id: string }>(
      app,
      `/businesses/${owner.business.id}/products`,
      { name: "Kabras Sugar", sku: null, unit: "each", quantity: 12, sellingPrice: 340 },
      owner.cookie
    );
    const guest = await post<{ capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "market-visitor-811", displayName: null }
    );
    const place = () =>
      post<{ id: string; status: string; invoiceId: string }>(
        app,
        `/public/storefronts/${shop}/orders`,
        {
          capabilityToken: guest.capabilityToken,
          customerName: "Akinyi Otieno",
          phone: "+254700811811",
          note: "Ordered in the market. Pickup.",
          items: [{ productId: sugar.id, quantity: 2 }]
        }
      );
    const first = await place();
    const second = await place();
    expect(first.status).toBe("requested");

    const answer = (id: string, status: unknown, cookie: string | null = owner.cookie) =>
      app.inject({
        method: "PATCH",
        url: `/businesses/${owner.business.id}/storefront/orders/${id}`,
        headers: { "content-type": "application/json", ...(cookie === null ? {} : { cookie }) },
        payload: JSON.stringify({ status })
      });

    const accepted = await answer(first.id, "accepted");
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json<{ status: string }>().status).toBe("accepted");
    // Answered once: a second answer is refused, and so is any status but the two.
    expect((await answer(first.id, "rejected")).statusCode).toBe(409);
    expect((await answer(second.id, "completed")).statusCode).toBe(400);
    expect((await answer("no-such-order", "accepted")).statusCode).toBe(404);
    // Only the shop's people answer.
    expect([401, 403]).toContain((await answer(second.id, "accepted", null)).statusCode);
    const stranger = await createOwnerBusiness(app, "254700000812", "Another Shop", "1812");
    expect([403, 404]).toContain((await answer(second.id, "accepted", stranger.cookie)).statusCode);

    // The guest who ordered reads where each order stands, and only that; nobody else can.
    const readOrders = (token: string) =>
      app.inject({
        method: "GET",
        url: `/public/storefronts/${shop}/orders`,
        headers: { "x-grogoni-storefront-capability": token }
      });
    const own = (await readOrders(guest.capabilityToken)).json<{ orders: object[] }>().orders;
    expect(own).toHaveLength(2);
    expect(own).toContainEqual({
      id: first.id,
      status: "accepted",
      updatedAt: expect.any(String)
    });
    const neighbour = await post<{ capabilityToken: string }>(
      app,
      `/public/storefronts/${shop}/sessions`,
      { visitorId: "market-visitor-812", displayName: null }
    );
    expect((await readOrders(neighbour.capabilityToken)).json()).toEqual({ orders: [] });
    expect((await readOrders("not-a-token")).statusCode).toBe(401);

    const declined = await answer(second.id, "rejected");
    expect(declined.json<{ status: string }>().status).toBe("rejected");

    // Nothing was confirmed: the invoice is still a draft and the stock is untouched.
    const invoices = await get<Array<{ id: string; status: string; requestAnswer?: string }>>(
      app,
      `/businesses/${owner.business.id}/invoices`,
      owner.cookie
    );
    expect(invoices.find((invoice) => invoice.id === first.invoiceId)?.status).toBe("draft");
    // Both requests were answered, so neither is an order waiting for the shop.
    expect(invoices.map((invoice) => invoice.requestAnswer).sort()).toEqual([
      "accepted",
      "rejected"
    ]);
    const briefing = await get<{ newOrders: number; unconfirmedOrders: number }>(
      app,
      `/businesses/${owner.business.id}/briefing`,
      owner.cookie
    );
    expect(briefing).toMatchObject({ newOrders: 2, unconfirmedOrders: 0 });
    const products = await get<Array<{ id: string; quantity: number }>>(
      app,
      `/businesses/${owner.business.id}/products`,
      owner.cookie
    );
    expect(products.find((product) => product.id === sugar.id)?.quantity).toBe(12);
    await app.close();
  });
});

describe("a shop's shelves in its own order", () => {
  it("keeps the shelf field's options in order and puts them on the storefront", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await createOwnerBusiness(app, "254700000821", "Shelf Order Shop", "1821");
    const save = (options: unknown) =>
      app.inject({
        method: "POST",
        url: `/businesses/${owner.business.id}/products/fields`,
        headers: { "content-type": "application/json", cookie: owner.cookie },
        payload: JSON.stringify({
          fields: [{ id: "rafu", label: "Rafu", inputType: "select", required: false, options }]
        })
      });
    const saved = await save(["Breakfast", " Sukari  na unga ", "breakfast", "Shamba tools"]);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<{ fields: Array<{ options?: string[] }> }>().fields[0]?.options).toEqual([
      "Breakfast",
      "Sukari na unga",
      "Shamba tools"
    ]);
    expect((await save(["x".repeat(35)])).statusCode).toBe(400);
    expect((await save(Array.from({ length: 41 }, (_, i) => `Rafu ${i}`))).statusCode).toBe(400);

    await post(
      app,
      `/businesses/${owner.business.id}/products`,
      { name: "Jembe", sku: null, unit: "each", quantity: 3, sellingPrice: 650 },
      owner.cookie
    );
    const listing = await app.inject({
      method: "GET",
      url: `/public/storefronts/${owner.business.grogoniId}`
    });
    expect(listing.statusCode, listing.body).toBe(200);
    expect(listing.json<{ shelves?: string[] }>().shelves).toEqual([
      "Breakfast",
      "Sukari na unga",
      "Shamba tools"
    ]);
    await app.close();
  });

  it("reads the order only from the shelf field", () => {
    const field = (label: string, options?: string[]) => ({
      id: label,
      label,
      inputType: "select" as const,
      required: false,
      ...(options ? { options } : {})
    });
    expect(shelfOrder([field("Colour", ["Red"]), field("Shelf", ["B", "A"])])).toEqual(["B", "A"]);
    expect(shelfOrder([field("Shelf")])).toEqual([]);
    expect(shelfOrder(undefined)).toEqual([]);
  });
});

describe("what shoppers asked for that the shop does not list", () => {
  it("counts each shopper once a day, caps a shopper, and never shows who asked", async () => {
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await createOwnerBusiness(app, "254700000831", "Wants Shop", "1831");
    const shop = owner.business.grogoniId;
    const shopper = (visitorId: string) =>
      post<{ capabilityToken: string }>(app, `/public/storefronts/${shop}/sessions`, {
        visitorId,
        displayName: null
      });
    const ask = (token: string, words: string) =>
      app.inject({
        method: "POST",
        url: `/public/storefronts/${shop}/wants`,
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ capabilityToken: token, words })
      });
    const a = await shopper("market-visitor-a");
    const b = await shopper("market-visitor-b");

    expect((await ask(a.capabilityToken, "Unga wa ngano?")).json()).toEqual({ recorded: true });
    expect((await ask(a.capabilityToken, "unga  wa ngano")).json()).toEqual({ recorded: false });
    expect((await ask(b.capabilityToken, "unga wa ngano")).json()).toEqual({ recorded: true });
    expect((await ask(b.capabilityToken, "mayai")).json()).toEqual({ recorded: true });
    expect((await ask(b.capabilityToken, "!!")).statusCode).toBe(400);
    expect((await ask("not-a-token", "mayai")).statusCode).toBeGreaterThanOrEqual(400);
    const list = () =>
      get<Array<{ words: string; shoppers: number; lastAskedAt: string }>>(
        app,
        `/businesses/${owner.business.id}/storefront/wants`,
        owner.cookie
      );
    const wants = await list();
    expect(wants[0]).toMatchObject({ words: "unga wa ngano", shoppers: 2 });
    expect(wants.find((want) => want.words === "mayai")?.shoppers).toBe(1);
    expect(JSON.stringify(wants)).not.toContain("market-visitor");

    // A shopper's 30 a day: after "unga wa ngano", 29 of the next 40 are kept.
    let kept = 0;
    for (let i = 0; i < 40; i += 1) {
      if ((await ask(a.capabilityToken, `thing ${i}`)).json<{ recorded: boolean }>().recorded) {
        kept += 1;
      }
    }
    expect(kept).toBe(29);
    expect((await list()).length).toBe(20);
    expect(Object.keys(wants[0]!).sort()).toEqual(["lastAskedAt", "shoppers", "words"]);

    const outsider = await app.inject({
      method: "GET",
      url: `/businesses/${owner.business.id}/storefront/wants`
    });
    expect([401, 403]).toContain(outsider.statusCode);
    await app.close();
  });

  it("keeps the words short and plain", () => {
    expect(storefrontWantWords("  Unga wa NGANO?! ")).toBe("unga wa ngano");
    expect(storefrontWantWords("12")).toBeNull();
    expect(storefrontWantWords("a".repeat(90))).toHaveLength(60);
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

async function get<T>(app: App, url: string, cookie: string): Promise<T> {
  const response = await app.inject({ method: "GET", url, headers: { cookie } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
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
