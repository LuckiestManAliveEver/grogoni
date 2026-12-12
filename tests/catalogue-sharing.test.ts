import { describe, expect, it } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { seedCatalogue } from "../services/api/src/cp2/domains/catalogue-sharing/seed-catalogue";

interface CreateBusinessResponse {
  business: {
    id: string;
    name: string;
    language: string;
    grogoniId: string;
  };
}

interface ProductResponse {
  id: string;
  businessId: string;
  name: string;
  sku: string | null;
  unit: string;
  quantity: number;
  buyingPrice: number | null;
  sellingPrice: number | null;
  aliases?: string[];
}

interface ShareableCatalogueSummaryResponse {
  businessId: string;
  grogoniId: string;
  businessName: string;
  productCount: number;
  updatedAt: string;
}

interface ShareableCatalogueProductResponse {
  id: string;
  name: string;
  unit: string;
  sellingPrice: number | null;
  image: string | null;
}

describe("catalogue sharing", () => {
  it("only lists shops that opted their catalogue in to sharing, excluding private/unshared/self", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const buyer = await createOwnerBusiness(app, "254700000101", "Buyer shop");
    const sharer = await createOwnerBusiness(app, "254700000102", "Sharer shop");
    const nonSharer = await createOwnerBusiness(app, "254700000103", "Non-sharer shop");

    await postJson(
      app,
      `/businesses/${sharer.business.id}/products`,
      { name: "Maize flour", unit: "kg", quantity: 10, buyingPrice: 80, sellingPrice: 120 },
      sharer.sessionCookie
    );
    await postJson(
      app,
      `/businesses/${nonSharer.business.id}/products`,
      { name: "Rice", unit: "kg", quantity: 10, buyingPrice: 90, sellingPrice: 140 },
      nonSharer.sessionCookie
    );

    await patchJson(
      app,
      `/businesses/${sharer.business.id}/presence`,
      { status: "online", catalogueShareable: true },
      sharer.sessionCookie
    );

    const listing = await getJson<ShareableCatalogueSummaryResponse[]>(
      app,
      `/businesses/${buyer.business.id}/catalogue-marketplace/shops`,
      buyer.sessionCookie
    );
    expect(listing).toEqual([
      expect.objectContaining({ businessId: "dataset:kenyan-commerce-v1", productCount: 713 }),
      {
        businessId: sharer.business.id,
        grogoniId: sharer.business.grogoniId,
        businessName: "Sharer shop",
        productCount: 1,
        updatedAt: expect.any(String)
      }
    ]);

    await app.close();
  });

  it("exposes only the narrow product projection and never a non-shareable shop's catalogue", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const buyer = await createOwnerBusiness(app, "254700000201", "Buyer shop");
    const sharer = await createOwnerBusiness(app, "254700000202", "Sharer shop");

    const sourceProduct = await postJson<ProductResponse>(
      app,
      `/businesses/${sharer.business.id}/products`,
      {
        name: "Tilapia pack",
        sku: "SHARER-SKU-1",
        unit: "box",
        quantity: 5,
        buyingPrice: 350,
        sellingPrice: 500,
        aliases: ["samaki"]
      },
      sharer.sessionCookie
    );

    const beforeOptIn = await app.inject({
      method: "GET",
      url: `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${sharer.business.id}/products`,
      headers: { cookie: buyer.sessionCookie }
    });
    expect(beforeOptIn.statusCode).toBe(404);

    await patchJson(
      app,
      `/businesses/${sharer.business.id}/presence`,
      { status: "online", catalogueShareable: true },
      sharer.sessionCookie
    );

    const products = await getJson<ShareableCatalogueProductResponse[]>(
      app,
      `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${sharer.business.id}/products`,
      buyer.sessionCookie
    );
    expect(products).toEqual([
      {
        id: sourceProduct.id,
        name: "Tilapia pack",
        unit: "box",
        sellingPrice: 500,
        image: null,
        group: "food",
        pack: null
      }
    ]);
    expect(products[0]).not.toHaveProperty("sku");
    expect(products[0]).not.toHaveProperty("buyingPrice");
    expect(products[0]).not.toHaveProperty("aliases");

    await app.close();
  });

  it("duplicates selected products into the caller's own catalogue without touching the source", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const buyer = await createOwnerBusiness(app, "254700000301", "Buyer shop");
    const sharer = await createOwnerBusiness(app, "254700000302", "Sharer shop");

    const sourceProduct = await postJson<ProductResponse>(
      app,
      `/businesses/${sharer.business.id}/products`,
      {
        name: "Cooking oil 5L",
        unit: "bottle",
        quantity: 20,
        buyingPrice: 900,
        sellingPrice: 1200,
        aliases: ["mafuta"]
      },
      sharer.sessionCookie
    );
    await patchJson(
      app,
      `/businesses/${sharer.business.id}/presence`,
      { status: "online", catalogueShareable: true },
      sharer.sessionCookie
    );

    const duplicated = await postJson<ProductResponse[]>(
      app,
      `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${sharer.business.id}/duplicate`,
      { productIds: [sourceProduct.id] },
      buyer.sessionCookie
    );

    expect(duplicated).toHaveLength(1);
    expect(duplicated[0]).toMatchObject({
      businessId: buyer.business.id,
      name: "Cooking oil 5L",
      unit: "bottle",
      quantity: 0,
      buyingPrice: null,
      sellingPrice: 1200,
      aliases: ["mafuta"]
    });
    expect(duplicated[0]!.id).not.toBe(sourceProduct.id);

    // "Copy their prices too" off: the copy starts with no price (the owner sets their own).
    const second = await postJson<ProductResponse>(
      app,
      `/businesses/${sharer.business.id}/products`,
      { name: "Sabuni ya kufulia 800g", unit: "bar", quantity: 4, sellingPrice: 150 },
      sharer.sessionCookie
    );
    const listed = await getJson<ShareableCatalogueProductResponse[]>(
      app,
      `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${sharer.business.id}/products`,
      buyer.sessionCookie
    );
    expect(listed.find((item) => item.id === second.id)).toMatchObject({
      group: "cleaning",
      pack: "800 g"
    });
    const withoutPrices = await postJson<ProductResponse[]>(
      app,
      `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${sharer.business.id}/duplicate`,
      { productIds: [second.id], copyPrices: false },
      buyer.sessionCookie
    );
    expect(withoutPrices[0]).toMatchObject({ name: "Sabuni ya kufulia 800g", sellingPrice: null });

    const buyerProducts = await getJson<ProductResponse[]>(
      app,
      `/businesses/${buyer.business.id}/products`,
      buyer.sessionCookie
    );
    expect(buyerProducts).toHaveLength(2);

    const sourceStillIntact = await getJson<ProductResponse[]>(
      app,
      `/businesses/${sharer.business.id}/products`,
      sharer.sessionCookie
    );
    expect(sourceStillIntact).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: sourceProduct.id,
          buyingPrice: 900,
          sellingPrice: 1200,
          quantity: 20
        })
      ])
    );

    await app.close();
  });

  it("rejects duplication from a shop that has not opted in, and requires product:write on the target", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const buyer = await createOwnerBusiness(app, "254700000401", "Buyer shop");
    const nonSharer = await createOwnerBusiness(app, "254700000402", "Non-sharer shop");

    const sourceProduct = await postJson<ProductResponse>(
      app,
      `/businesses/${nonSharer.business.id}/products`,
      { name: "Sugar", unit: "kg", quantity: 10, sellingPrice: 150 },
      nonSharer.sessionCookie
    );

    const rejected = await app.inject({
      method: "POST",
      url: `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${nonSharer.business.id}/duplicate`,
      headers: { "content-type": "application/json", cookie: buyer.sessionCookie },
      payload: JSON.stringify({ productIds: [sourceProduct.id] })
    });
    expect(rejected.statusCode).toBe(404);

    await patchJson(
      app,
      `/businesses/${nonSharer.business.id}/presence`,
      { status: "online", catalogueShareable: true },
      nonSharer.sessionCookie
    );

    const unauthorized = await app.inject({
      method: "POST",
      url: `/businesses/${buyer.business.id}/catalogue-marketplace/shops/${nonSharer.business.id}/duplicate`,
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ productIds: [sourceProduct.id] })
    });
    expect(unauthorized.statusCode).toBe(401);

    await app.close();
  });

  it("backfills catalogueShareable to false when restoring a snapshot taken before the field existed", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const owner = await createOwnerBusiness(app, "254700000601", "Legacy shop");
    // Simulate a Postgres row persisted before catalogueShareable existed: a status toggle
    // (setShopPresence) always wrote the field going forward, so strip it back off to reproduce
    // the pre-migration shape the jsonb column actually held.
    await patchJson(
      app,
      `/businesses/${owner.business.id}/presence`,
      { status: "online" },
      owner.sessionCookie
    );
    const legacySnapshot = store.snapshot();
    const legacyPresence = legacySnapshot.shopPresences?.find(
      (presence) => presence.businessId === owner.business.id
    );
    expect(legacyPresence).toBeDefined();
    delete (legacyPresence as { catalogueShareable?: boolean }).catalogueShareable;

    store.hydrateSnapshot(legacySnapshot);

    const restored = await getJson<{ status: string; catalogueShareable: boolean }>(
      app,
      `/businesses/${owner.business.id}/presence`,
      owner.sessionCookie
    );
    expect(restored.catalogueShareable).toBe(false);

    await app.close();
  });

  it("lets the owner opt the shop out of marketplace ads and keeps the choice across other saves", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const owner = await createOwnerBusiness(app, "254700000701", "Ads shop");
    const outsider = await createOwnerBusiness(app, "254700000702", "Other shop");
    const path = `/businesses/${owner.business.id}/presence`;
    const initial = await getJson<{ marketplacePromotion?: boolean }>(
      app,
      path,
      owner.sessionCookie
    );
    expect(initial.marketplacePromotion).toBeUndefined(); // absent means taking part
    const optedOut = await patchJson<{ marketplacePromotion?: boolean }>(
      app,
      path,
      { status: "online", marketplacePromotion: false },
      owner.sessionCookie
    );
    expect(optedOut.marketplacePromotion).toBe(false);
    // The Edge ads query reads this field from the stored record.
    expect(
      store.snapshot().shopPresences?.find((item) => item.businessId === owner.business.id)
        ?.marketplacePromotion
    ).toBe(false);
    const unrelated = await patchJson<{ marketplacePromotion?: boolean }>(
      app,
      path,
      { status: "offline" },
      owner.sessionCookie
    );
    expect(unrelated.marketplacePromotion).toBe(false);
    const invalid = await app.inject({
      method: "PATCH",
      url: path,
      headers: { "content-type": "application/json", cookie: owner.sessionCookie },
      payload: JSON.stringify({ status: "online", marketplacePromotion: "no" })
    });
    expect(invalid.statusCode).toBe(400);
    const forbidden = await app.inject({
      method: "PATCH",
      url: path,
      headers: { "content-type": "application/json", cookie: outsider.sessionCookie },
      payload: JSON.stringify({ status: "online", marketplacePromotion: true })
    });
    expect(forbidden.statusCode).toBe(403);
    await app.close();
  });

  it("rejects toggling catalogue sharing for a caller with no membership on that shop", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });

    const owner = await createOwnerBusiness(app, "254700000501", "Owner shop");
    const outsider = await createOwnerBusiness(app, "254700000502", "Outsider shop");

    const forbidden = await app.inject({
      method: "PATCH",
      url: `/businesses/${owner.business.id}/presence`,
      headers: { "content-type": "application/json", cookie: outsider.sessionCookie },
      payload: JSON.stringify({ status: "online", catalogueShareable: true })
    });
    expect(forbidden.statusCode).toBe(403);

    const unaffected = await getJson<{ status: string; catalogueShareable: boolean }>(
      app,
      `/businesses/${owner.business.id}/presence`,
      owner.sessionCookie
    );
    expect(unaffected.catalogueShareable).toBe(false);

    await app.close();
  });

  it("Omba: asks a shop to share its list, once per asking shop, and never shares by itself", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const asker = await createOwnerBusiness(app, "254700000131", "Mama Njeri Duka");
    const asked = await createOwnerBusiness(app, "254700000132", "Baraka Wholesale");
    const address = `${asked.business.grogoniId.replace(/^grogoni\./u, "")}@grogoni.com`;

    const sent = await postJson<{ status: string; businessId: string; businessName: string }>(
      app,
      `/businesses/${asker.business.id}/catalogue-marketplace/requests`,
      { recipient: address },
      asker.sessionCookie
    );
    expect(sent).toEqual({
      status: "sent",
      businessId: asked.business.id,
      businessName: "Baraka Wholesale"
    });
    // Asking again refreshes the same notice instead of adding another.
    await postJson(
      app,
      `/businesses/${asker.business.id}/catalogue-marketplace/requests`,
      { recipient: asked.business.grogoniId },
      asker.sessionCookie
    );
    const inbox = await getJson<{
      notifications: { type: string; title: string; sourceId: string | null; severity: string }[];
    }>(app, `/businesses/${asked.business.id}/notifications`, asked.sessionCookie);
    const requests = inbox.notifications.filter((item) => item.type === "catalogue_share_request");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ sourceId: asker.business.id, severity: "info" });
    expect(requests[0]!.title).toContain("Mama Njeri Duka");
    // Nothing is shared until the owner turns it on.
    const shops = await getJson<ShareableCatalogueSummaryResponse[]>(
      app,
      `/businesses/${asker.business.id}/catalogue-marketplace/shops`,
      asker.sessionCookie
    );
    expect(shops.some((shop) => shop.businessId === asked.business.id)).toBe(false);

    await patchJson(
      app,
      `/businesses/${asked.business.id}/presence`,
      { status: "online", catalogueShareable: true },
      asked.sessionCookie
    );
    const already = await postJson<{ status: string }>(
      app,
      `/businesses/${asker.business.id}/catalogue-marketplace/requests`,
      { recipient: address },
      asker.sessionCookie
    );
    expect(already.status).toBe("already_shared");

    const unknown = await app.inject({
      method: "POST",
      url: `/businesses/${asker.business.id}/catalogue-marketplace/requests`,
      headers: { ...jsonHeaders(), cookie: asker.sessionCookie },
      payload: JSON.stringify({ recipient: "no-such-shop@grogoni.com" })
    });
    expect(unknown.statusCode).toBe(404);
    const self = await app.inject({
      method: "POST",
      url: `/businesses/${asker.business.id}/catalogue-marketplace/requests`,
      headers: { ...jsonHeaders(), cookie: asker.sessionCookie },
      payload: JSON.stringify({ recipient: asker.business.grogoniId })
    });
    expect(self.statusCode).toBe(400);

    await app.close();
  });

  it("shows a usual price on the market list once three shops price the same item", async () => {
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const item = seedCatalogue.products[0]!;
    const shops = await Promise.all(
      ["254700000141", "254700000142", "254700000143", "254700000144"].map((phone, index) =>
        createOwnerBusiness(app, phone, `Duka ${index + 1}`)
      )
    );
    const priceFor = async (shop: (typeof shops)[number], price: number) => {
      const [copy] = await postJson<ProductResponse[]>(
        app,
        `/businesses/${shop.business.id}/catalogue-marketplace/shops/dataset%3Akenyan-commerce-v1/duplicate`,
        { productIds: [item.id] },
        shop.sessionCookie
      );
      await patchJson(
        app,
        `/businesses/${shop.business.id}/products/${copy!.id}`,
        {
          name: copy!.name,
          unit: copy!.unit,
          quantity: copy!.quantity,
          buyingPrice: null,
          sellingPrice: price
        },
        shop.sessionCookie
      );
    };
    const usual = async () =>
      (
        await getJson<(ShareableCatalogueProductResponse & { usualPrice?: unknown })[]>(
          app,
          `/businesses/${shops[3]!.business.id}/catalogue-marketplace/shops/dataset%3Akenyan-commerce-v1/products?search=${encodeURIComponent(item.name)}&limit=5`,
          shops[3]!.sessionCookie
        )
      ).find((product) => product.id === item.id)?.usualPrice;

    await priceFor(shops[0]!, 100);
    await priceFor(shops[1]!, 120);
    expect(await usual()).toBeNull();
    await priceFor(shops[2]!, 200);
    // Middle half of 100, 120, 200: 110 to 160.
    expect(await usual()).toEqual({ low: 110, high: 160, shops: 3 });

    await app.close();
  });
});

async function createOwnerBusiness(
  app: ReturnType<typeof buildApi>,
  destination: string,
  businessName: string
): Promise<CreateBusinessResponse & { sessionCookie: string }> {
  const verifyResponse = await app.inject({
    method: "POST",
    url: "/auth/pin/signup",
    headers: jsonHeaders(),
    payload: JSON.stringify({
      method: "phone",
      contact: destination,
      pin: "3927"
    })
  });
  const sessionCookie = extractSessionCookie(verifyResponse.headers["set-cookie"]);
  const business = await postJson<CreateBusinessResponse>(
    app,
    "/businesses",
    { name: businessName, language: "en" },
    sessionCookie
  );

  return { ...business, sessionCookie };
}

async function postJson<TResponse>(
  app: ReturnType<typeof buildApi>,
  url: string,
  payload: unknown,
  cookie?: string
): Promise<TResponse> {
  const response = await app.inject({
    method: "POST",
    url,
    headers: { ...jsonHeaders(), ...(cookie === undefined ? {} : { cookie }) },
    payload: JSON.stringify(payload)
  });

  expect(response.statusCode).toBeGreaterThanOrEqual(200);
  expect(response.statusCode).toBeLessThan(300);
  return response.json<TResponse>();
}

async function patchJson<TResponse>(
  app: ReturnType<typeof buildApi>,
  url: string,
  payload: unknown,
  cookie: string
): Promise<TResponse> {
  const response = await app.inject({
    method: "PATCH",
    url,
    headers: { ...jsonHeaders(), cookie },
    payload: JSON.stringify(payload)
  });

  expect(response.statusCode).toBeGreaterThanOrEqual(200);
  expect(response.statusCode).toBeLessThan(300);
  return response.json<TResponse>();
}

async function getJson<TResponse>(
  app: ReturnType<typeof buildApi>,
  url: string,
  cookie: string
): Promise<TResponse> {
  const response = await app.inject({
    method: "GET",
    url,
    headers: { cookie }
  });

  expect(response.statusCode).toBeGreaterThanOrEqual(200);
  expect(response.statusCode).toBeLessThan(300);
  return response.json<TResponse>();
}

function jsonHeaders() {
  return { "content-type": "application/json" };
}

function extractSessionCookie(header: string | string[] | undefined): string {
  const raw = Array.isArray(header) ? header[0] : header;

  if (raw === undefined) {
    throw new Error("Missing session cookie");
  }

  return raw.split(";")[0] ?? raw;
}
