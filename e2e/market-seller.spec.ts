import { expect as baseExpect, test, type Page } from "@playwright/test";

/*
 * The seller's side of the market (docs/frontend/market.md, "Selling"): a shopkeeper opens the app
 * behind their own counter, answers a market order, adds stock by saying it, and steps out to shop.
 * Every change is recorded here, so the test sees exactly what Grogoni was asked to do, and that
 * nothing was asked before the shopkeeper said yes.
 */
const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 300_000 });

const shop = { id: "kwa-mama", grogoniId: "grogoni.kwa-mama", name: "Kwa Mama Wanjiru" };
const now = new Date().toISOString();
const product = (
  id: string,
  name: string,
  quantity: number,
  sellingPrice: number,
  shelf: string | null = null
) => ({
  id,
  businessId: shop.id,
  name,
  sku: null,
  unit: "each",
  quantity,
  buyingPrice: null,
  sellingPrice,
  ...(shelf === null ? {} : { fieldValues: { rafu: shelf } }),
  createdAt: now,
  updatedAt: now
});
const products = [
  product("p1", "Kabras Sugar", 4, 340, "Sukari na unga"),
  product("p2", "Brookside Milk", 1, 70, "Breakfast"),
  product("p3", "Jembe", 9, 650)
];

async function openAsShopkeeper(page: Page) {
  const writes: Array<{ method: string; path: string; body: unknown }> = [];
  page.on("pageerror", (error) => console.error(error.message));
  await page.route("http://127.0.0.1:4000/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (method !== "GET" && path.startsWith(`/businesses/${shop.id}`)) {
      writes.push({ method, path, body: request.postDataJSON() });
      if (path.endsWith("/runtime/turns"))
        return json({
          session: { id: "s1", turnCount: 3 },
          turn: { response: "Done. 1 product is in your shop: Mchele." }
        });
      return json({});
    }
    if (method === "POST" && path === "/v1/messages") {
      const body = request.postDataJSON() as { agent?: { message: string } };
      writes.push({ method, path, body });
      if (body.agent === undefined) return json({ id: "m1" });
      const copies = body.agent.message.startsWith("copy");
      return json({
        id: "m1",
        conversationId: "my-chat",
        agentMessage: {
          id: "a1",
          conversationId: "my-chat",
          content: copies
            ? {
                type: "confirmation",
                confirmationToken: "t1",
                prompt:
                  "Copy 1 product from Duka Bora: Mchele. Tap Confirm to add them to your shop.",
                approvalScope: {
                  businessId: shop.id,
                  runtimeSessionId: "s1",
                  conversationId: "my-chat"
                }
              }
            : {
                type: "text",
                text: "1 shop in the marketplace:\n• Duka Bora: 1 product, can be copied"
              }
        },
        runtime: { session: { id: "s1", turnCount: 1 } },
        processing: { correlationId: "m1", status: "completed", errorCode: null, retryable: false }
      });
    }
    if (path === "/session" || path === "/auth/bootstrap")
      return json({
        account: { id: "keeper-account" },
        user: { id: "keeper-user", displayName: "Wanjiru", language: "en" },
        session: { id: "keeper-session", expiresAt: "2099-01-01T00:00:00Z" }
      });
    if (path === "/roles/check") return json({ allowed: true });
    if (path === "/auth/oauth/providers") return json({ providers: [] });
    if (path === "/v1/marketplace-intro") return json({ completedAt: "2026-10-01T00:00:00Z" });
    if (path === "/v1/conversations") return json({ conversations: [] });
    // The market model needs more than this fixture gives: the engine reads stock by its rules.
    if (path === "/v1/market/generate") return json({ code: "auth_required" }, 401);
    if (path === "/public/storefronts")
      return json({
        storefronts: [
          {
            agentId: shop.grogoniId,
            businessName: shop.name,
            shelves: ["Breakfast", "Sukari na unga"],
            products: products.map((p) => ({
              id: p.id,
              name: p.name,
              unit: "unit",
              available: true,
              sellingPrice: p.sellingPrice,
              shelf: p.id === "p1" ? "Sukari na unga" : p.id === "p2" ? "Breakfast" : null
            }))
          }
        ]
      });
    const base = `/businesses/${shop.id}`;
    if (path === `${base}/products`) return json(products);
    if (path === `${base}/products/fields`)
      return json({
        businessId: shop.id,
        fields: [
          {
            id: "rafu",
            label: "Rafu",
            inputType: "select",
            required: false,
            options: ["Breakfast", "Sukari na unga"]
          }
        ],
        updatedAt: now
      });
    if (path === `${base}/invoices`)
      return json([
        {
          id: "i1",
          status: "confirmed",
          confirmedAt: now,
          total: 4250,
          items: [{ productName: "Kabras Sugar", quantity: 8 }]
        }
      ]);
    if (path === `${base}/storefront/orders`)
      return json([
        {
          id: "o1",
          businessId: shop.id,
          conversationId: "order-chat",
          customerName: "Akinyi Otieno",
          phone: "+254700811811",
          note: "Ordered in the market. Boda delivery.",
          status: "requested",
          items: [
            { productId: "p1", productName: "Kabras Sugar", unit: "each", quantity: 2 },
            { productId: "p2", productName: "Brookside Milk", unit: "each", quantity: 2 }
          ],
          createdAt: now,
          updatedAt: now
        }
      ]);
    if (path === `${base}/storefront/live`) return json([]);
    if (path === `${base}/storefront/wants`)
      return json([{ words: "unga wa ngano", shoppers: 3, lastAskedAt: now }]);
    if (path === `${base}/presence`) return json({ businessId: shop.id, status: "online" });
    return json({ message: `The test does not provide ${method} ${path}.` }, 404);
  });
  await page.addInitScript((active) => {
    localStorage.setItem("grogoni.marketplace-intro.completed.v1", "true");
    localStorage.setItem("soko-hello", "1");
    localStorage.setItem(
      "grogoni.chatFirst.activeBusiness",
      JSON.stringify({ ...active, language: "en", role: "owner" })
    );
  }, shop);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("#who")).toHaveText(/You · seller/u, { timeout: 60_000 });
  return writes;
}

async function say(page: Page, words: string) {
  const cmd = page.locator("#cmd");
  if (!(await cmd.isVisible())) await page.keyboard.press("Escape");
  await cmd.fill(words);
  await cmd.press("Enter");
}

const chip = (page: Page, name: string | RegExp) =>
  page.locator("#chips").getByRole("button", { name });

test("a shopkeeper opens behind their counter and answers a market order", async ({ page }) => {
  const writes = await openAsShopkeeper(page);
  const said = page.locator("#said");
  await expect(said).toContainText("1 order is waiting for you");
  // The lowest first.
  await expect(said).toContainText("Brookside Milk is running low: 1 left");
  await expect(page.locator("#cartBtn")).toHaveText("Today KSh 4,250");

  await chip(page, "Orders (1)").click();
  await expect(said).toContainText("Order from Akinyi Otieno");
  await expect(said).toContainText("You have only 1 Brookside Milk");
  await expect(said).toContainText("Nothing is paid here");
  await expect(page.locator("#card")).toContainText("only 1 left");
  // How they get it, and whom to call.
  await expect(page.locator("#card")).toContainText("Boda; agree the fee");
  await expect(page.locator("#card").getByRole("link", { name: "+254700811811" })).toHaveAttribute(
    "href",
    "tel:+254700811811"
  );
  expect(writes).toEqual([]);

  await chip(page, "Accept").click();
  await expect(said).toContainText("Shall I tell Akinyi Otieno");
  // Accepted, not promised as ready: only the shop knows when it is packed.
  await expect(said).toContainText("Let us agree the delivery fee, the time and how you pay.");
  await expect(said).not.toContainText("ready");
  expect(writes).toEqual([
    {
      method: "PATCH",
      path: `/businesses/${shop.id}/storefront/orders/o1`,
      body: { status: "accepted" }
    }
  ]);
  await chip(page, "Yes, send it").click();
  await expect(said).toContainText("Sent to Akinyi Otieno");
  expect(writes[1]).toMatchObject({
    method: "POST",
    path: "/v1/messages",
    body: { conversationId: "order-chat", content: { type: "text" } }
  });
});

test("a shopkeeper adds stock by saying it, and nothing is added before yes", async ({ page }) => {
  const writes = await openAsShopkeeper(page);
  const said = page.locator("#said");
  await say(
    page,
    "nina Kabras sukari kilo mbili kumi na mbili mia tatu arobaini kila moja weka kwenye rafu ya sukari na unga"
  );
  // Asked in Kiswahili, answered in Kiswahili.
  await expect(said).toContainText("Niongeze kwenye duka lako?");
  const card = page.locator("#card");
  await expect(card).toContainText("Kabras Sukari 2 kg");
  await expect(card).toContainText("KSh 340 kila moja");
  await expect(card).toContainText("12");
  await expect(card).toContainText("Sukari na unga");
  expect(writes).toEqual([]);

  await say(page, "bei ni mia tatu hamsini");
  await expect(card).toContainText("KSh 350 kila moja");
  await chip(page, "Ndiyo, ongeza").click();
  await expect(said).toContainText("Nimeongeza: Kabras Sukari 2 kg, KSh 350 kila moja, 12 stoo");
  // The shop already has the shelf, so only the good is written.
  expect(writes).toEqual([
    {
      method: "POST",
      path: `/businesses/${shop.id}/products`,
      body: {
        name: "Kabras Sukari 2 kg",
        sku: null,
        unit: "each",
        quantity: 12,
        sellingPrice: 350,
        fieldValues: { rafu: "Sukari na unga" }
      }
    }
  ]);

  // A good with no price said is not added: the market asks for it.
  await say(page, "I have 10 Brookside milk");
  await expect(said).toContainText("Tell me its price");
  await expect(chip(page, "Yes, add it")).toHaveCount(0);
});

test("today's count, shelves, and stepping out to shop", async ({ page }) => {
  await openAsShopkeeper(page);
  await page.locator("#cartBtn").click();
  const sheet = page.locator("#duka");
  await expect(sheet).toContainText("Today's count");
  await expect(sheet).toContainText("KSh 4,250");
  await expect(sheet).toContainText("unga wa ngano");
  await expect(sheet).toContainText("Money taken outside Grogoni is not counted");
  await page.keyboard.press("Escape");

  await say(page, "rafu zangu");
  await expect(sheet).toContainText("Breakfast");
  await expect(sheet).toContainText("Sukari na unga");
  await expect(sheet).toContainText("Bila rafu · 1");
  await page.keyboard.press("Escape");

  await say(page, "go shopping");
  await expect(page.locator("#said")).toContainText('Say "my shop" to go back');
  await expect(page.locator("#who")).not.toHaveText(/seller/u);
  await say(page, "my shop");
  await expect(page.locator("#who")).toHaveText(/You · seller/u);
});

test("a shopkeeper talks to their assistant, and a copy waits for a tap", async ({ page }) => {
  const writes = await openAsShopkeeper(page);
  const said = page.locator("#said");
  await expect(said).toContainText("1 order is waiting for you");
  await chip(page, "Talk to my assistant").click();
  // The chip also turns the microphone on; a test browser has no speech service to listen with, so
  // what is said is typed here, which takes the same path.
  await expect(chip(page, "Back to my shop")).toBeVisible();

  await say(page, "which shops are there");
  // Read aloud, so a list is said as sentences.
  await expect(said).toHaveText("1 shop in the marketplace: Duka Bora: 1 product, can be copied.");
  await say(page, "copy rice from Duka Bora");
  await expect(said).toContainText("Copy 1 product from Duka Bora");
  await say(page, "yes");
  await expect(said).toContainText("on the screen");
  const sent = () => writes.filter((write) => write.path === "/v1/messages");
  // Said in the person's own chat with their assistant, where every message is saved.
  expect(sent().map((write) => write.body)).toMatchObject([
    { content: { text: "which shops are there" }, agent: { businessId: shop.id } },
    {
      conversationId: "my-chat",
      content: { text: "copy rice from Duka Bora" },
      agent: { runtimeSessionId: "s1" }
    }
  ]);
  await chip(page, "Confirm").click();
  await expect(said).toContainText("Done. 1 product is in your shop");
  expect(writes.find((write) => write.path.endsWith("/runtime/turns"))?.body).toEqual({
    runtimeSessionId: "s1",
    conversationId: "my-chat",
    message: "confirm",
    confirmationToken: "t1"
  });
  await expect.poll(() => sent().length).toBe(4);
  expect(sent()[2]?.body).toMatchObject({ clientMessageId: "settled-a1" });
  expect(sent()[3]?.body).toMatchObject({
    author: "agent",
    content: { text: "Done. 1 product is in your shop: Mchele." }
  });

  // From the counter itself, without opening the assistant first.
  await say(page, "back to my shop");
  await expect(said).toContainText("Welcome to your shop");
  await say(page, "list products from the marketplace");
  await expect(said).toContainText("1 shop in the marketplace");
});
