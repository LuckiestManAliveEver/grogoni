import { expect as baseExpect, test, type Page } from "@playwright/test";

// Walks are animated in the 3D market, and slower on a CI runner than on a laptop.
const expect = baseExpect.configure({ timeout: 20_000 });

/*
 * The 3D market (docs/frontend/market.md) on a catalogue shaped like grogoni.com's (December 2026):
 * one general store of brand-named goods sold by the unit, plus a shop with no goods yet. Shoppers
 * ask the way they would at a duka ("sukari", "unga", "maziwa"), not by full product names.
 */
// The shopkeeper's own "Shelf" field, filled in for some goods (docs/frontend/market.md, "Shelves").
const shelves: Record<string, string> = {
  "Kabras Sugar": "Sukari na unga",
  "Upishi Maize Flour": "Sukari na unga",
  "Brookside Milk": "Breakfast",
  "Bread Kingsmill": "Breakfast",
  Jembe: "Shamba tools"
};

const product = (name: string, sellingPrice: number) => ({
  id: `real-${name.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`,
  name,
  unit: "unit",
  image: null,
  available: true,
  sellingPrice,
  shelf: shelves[name] ?? null
});

const goods = [
  ["Kabras Sugar", 340],
  ["Sugar", 530],
  ["Upishi Maize Flour", 415],
  ["Hodari Maize Flour", 115],
  ["Umi Wheat Flour", 320],
  ["Brookside Milk", 750],
  ["Fresha Milk", 505],
  ["Skala Body Milk Lotion", 80],
  ["Kensalt", 1235],
  ["Salit", 1205],
  ["Colgate", 645],
  ["Colgate Herbal", 1110],
  ["Bread Kingsmill", 270],
  ["Jembe", 850],
  // Live finds (grogoni.com, 22 Dec): a brand with a number word in it, processed goods named after
  // produce, and a knife and chewing gum named after fruit.
  ["Simba Mbili Curry Powder", 1190],
  ["Gulf Sugar", 265],
  ["Skala Carrot Body Lotion", 310],
  ["Sunfresh Tomato Sauce", 325],
  ["Madax Ground Black Pepper", 540],
  ["Kiwi Fruit Knife", 200],
  ["Wringleys Juicy Fruit", 50],
  ["Silky Care Carrot Glycerin", 150],
  ["Cayenne Pepper", 90],
  ["Tomatoes", 60],
  ["500g", 790],
  ["(unidentified item from original list)", 930]
] as const;
// The real store lists about 500 goods; only 36 fit its shelves, the rest are in the back room.
const filler = Array.from({ length: 60 }, (_, index) =>
  product(`Stationery item ${index + 1}`, 50)
);

const storefronts = {
  storefronts: [
    {
      agentId: "grogoni.grogoni",
      grogoniId: "grogoni.grogoni",
      businessName: "Grogoni Shop",
      pinned: true,
      presence: { status: "online", updatedAt: "2026-12-22T00:00:00.000Z" },
      products: [...filler, ...goods.map(([name, price]) => product(name, price))]
    },
    {
      agentId: "grogoni.kwa-jane-mitaboni",
      grogoniId: "grogoni.kwa-jane-mitaboni",
      businessName: "Kwa Jane Mitaboni",
      presence: { status: "online", updatedAt: "2026-12-22T00:00:00.000Z" },
      products: []
    }
  ]
};

// The 3D view walks between places, and each request waits for the walk to finish, as a shopper's
// would: these sessions take longer than the default 30 seconds.
test.describe.configure({ timeout: 300_000 });

async function openMarket(page: Page) {
  await page.addInitScript(() => localStorage.setItem("soko-hello", "1"));
  await page.route("**/public/storefronts?limit=50", (route) =>
    route.fulfill({ json: storefronts })
  );
  await page.route("**/v1/market/generate", (route) =>
    route.fulfill({ status: 401, json: { code: "auth_required" } })
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("#menuBtn")).toBeVisible({ timeout: 30_000 });
}

async function say(page: Page, words: string) {
  const cmd = page.locator("#cmd");
  // A sheet left open (the basket, the list) covers the type box; Escape closes it, as for a person.
  if (!(await cmd.isVisible())) await page.keyboard.press("Escape");
  await cmd.fill(words);
  await cmd.press("Enter");
}

/** Inside a shop once the walk there has ended: the 3D greeting, or the no-3D question. */
async function arrived(page: Page) {
  await expect(page.locator("#said")).toContainText(/Pick a section|Which section/u, {
    timeout: 60_000
  });
}

test("shoppers find real goods by everyday and Swahili names, and pick among kinds", async ({
  page
}) => {
  await openMarket(page);
  const said = page.locator("#said");

  // A shop with no goods yet is not shown; nameless rows are not goods.
  await expect(page.getByRole("button", { name: /Kwa Jane Mitaboni/u })).toHaveCount(0);

  // Real goods are never sorted into the plaza's stalls: the store is the only place, and its goods
  // are found by name.
  await expect(page.locator("#dots button")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Grogoni Shop/u }).first()).toBeVisible();

  // "Mbili" is the amount, not Simba Mbili Curry Powder.
  await say(page, "nataka sukari kilo mbili");
  await expect(said).toContainText("Kabras Sugar");
  await expect(said).toContainText("Ipi?");
  await expect(said).not.toContainText("Curry");
  await say(page, "kabras");
  await expect(said).toContainText("2 kabras sugar");

  // "Milk" is milk, not body lotion; a brand on its own lists all of that brand.
  await say(page, "maziwa");
  await expect(said).toContainText("Brookside Milk");
  await expect(said).not.toContainText("Lotion");
  await say(page, "colgate");
  await expect(said).toContainText("Colgate Herbal");

  // Goods beyond the 36 on the shelves are still found (the back room).
  await say(page, "unga");
  await expect(said).toContainText("Hodari Maize Flour");
  await say(page, "the cheapest");
  await expect(said).toContainText("Hodari Maize Flour: KSh 115 each");
  await expect(said).toContainText("How many?");

  // "Salt" is the salt (Kensalt), not the detergent that sounds like it.
  await say(page, "salt");
  await expect(said).toContainText("Kensalt");

  // Something the shop does not sell is said in the market, not sent to a chat a guest cannot read.
  await say(page, "panadol");
  await expect(said).toContainText('does not list "panadol"');

  await say(page, "basket");
  await expect(said).toContainText("2 kabras sugar");
  await expect(said).not.toContainText("curry");

  // A good the store does not sell is not stood in for by one that sounds like it.
  await say(page, "tomato juice");
  await expect(said).not.toContainText("Tomatoes:");
  // Navigation words are not goods: "back" is not Black Pepper.
  await say(page, "back");
  await expect(said).not.toContainText("Pepper");
});

test("a good with a plain name can be bought, and its order stays to be followed", async ({
  page
}) => {
  await openMarket(page);
  const shopPath = "**/public/storefronts/grogoni.grogoni";
  let answered = false;
  await page.route(`${shopPath}/sessions`, (route) =>
    route.fulfill({ json: { capabilityToken: "guest-token" } })
  );
  await page.route(`${shopPath}/orders`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { id: "abc123def456" } })
      : route.fulfill({
          json: { orders: answered ? [{ id: "abc123def456", status: "accepted" }] : [] }
        })
  );
  await page.route(`${shopPath}/conversation`, (route) =>
    route.fulfill({
      json: {
        messages: answered
          ? [{ author: "shop", body: "Come at four.", createdAt: "2099-01-01T00:00:00Z" }]
          : []
      }
    })
  );
  const said = page.locator("#said");
  // "Sugar" is one good's whole name and also every sugar: tapping it takes that one, with the amount.
  await say(page, "sugar two");
  await expect(said).toContainText("Which one?");
  const kinds = page.locator("#chips");
  if (await kinds.getByRole("button", { name: "More" }).isVisible())
    await kinds.getByRole("button", { name: "More" }).click();
  await kinds.getByRole("button", { name: "Sugar KSh 530", exact: true }).click();
  await expect(said).toContainText("Added 2 sugar. Basket is KSh 1,060.");
  // Two is what the basket holds: nothing here still says "1, Add to basket".
  const card = page.locator("#card");
  await page.locator("#chips").getByRole("button", { name: "Keep shopping" }).click();
  await say(page, "hodari");
  await expect(card.getByRole("button", { name: "Add to basket" })).toBeVisible();
  await say(page, "two");
  await expect(card).toContainText("In your basket: KSh 230");
  await expect(card.locator("output")).toHaveText("2");
  await expect(card.getByRole("button", { name: "Add to basket" })).toBeHidden();
  await card.getByRole("button", { name: "Less" }).click();
  await card.getByRole("button", { name: "Less" }).click();
  await expect(card.getByRole("button", { name: "Add to basket" })).toBeVisible();

  await page.locator("#cartBtn").click();
  const basket = page.locator("#cart");
  // No fee that no shop set.
  await expect(basket).toContainText("Boda, you agree the fee with the shop");
  await expect(basket).not.toContainText("KSh 150");
  await basket.getByRole("button", { name: "Send my order" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Asha");
  await page.getByRole("textbox", { name: "Phone" }).fill("0700000001");
  await page.getByRole("dialog").getByRole("button", { name: "Send my order" }).click();
  await expect(basket).toContainText("Grogoni Shop #ABC123");
  await expect(basket).toContainText("2 × Sugar");
  await expect(basket).toContainText("Waiting for the shop");

  // Still there after closing the app, now with the shop's answer.
  answered = true;
  await page.reload();
  await expect(page.locator("#menuBtn")).toBeVisible({ timeout: 30_000 });
  await say(page, "my orders");
  await expect(basket).toContainText("The shop accepted it");
  await expect(basket).toContainText("Come at four.");
});

test("someone new meets the market while sign-in is still settling", async ({ page }) => {
  let settle = () => {};
  const settled = new Promise<void>((resolve) => (settle = resolve));
  await page.route(/127\.0\.0\.1:4000|\/api\//u, async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/public/storefronts"))
      return route.fulfill({ json: storefronts });
    await settled;
    return route.fulfill({ status: 401, json: { code: "auth_required" } });
  });
  await page.goto("/");
  const welcome = page.locator("#hello");
  await expect(welcome).toContainText("Welcome to the market", { timeout: 30_000 });
  // Sell needs to know who is there: the tap waits for sign-in and is then carried out.
  await welcome.getByRole("button", { name: /^Sell/u }).click();
  await expect(page.locator("#menuBtn")).toBeVisible();
  settle();
  await expect(
    page.getByRole("heading", { name: /Your shop's name and your phone|Connect with your market/u })
  ).toBeVisible({ timeout: 30_000 });
});

test("everything for sale can be searched, named once, in the language chosen", async ({
  page
}) => {
  await openMarket(page);
  await page.locator("#menuBtn").click();
  await page.locator("#nav").getByRole("button", { name: "Kiswahili" }).click();
  await expect(page.locator("#menuBtn")).toHaveText("Menyu");
  await expect(page.locator("#send")).toHaveText("Tuma");
  await expect(page.locator("#who")).toHaveText("Mwenyeji");
  await expect(page.locator("#said")).toContainText("Niambie unachotaka");
  await page.locator("#nav").getByRole("button", { name: "Bidhaa zote" }).click();
  const list = page.locator("#list");
  await expect(list.getByRole("button", { name: "Ingia dukani" }).first()).toBeVisible();
  await list.getByRole("searchbox").fill("kabras");
  await expect(list.locator(".row:visible")).toHaveCount(1);
  await expect(list.locator(".row:visible")).toHaveText("Kabras SugarKSh 340 / mojaWeka");
  await list.getByRole("button", { name: "Weka Kabras Sugar" }).click();
  await expect(list.locator(".row:visible")).toContainText("1 kikapuni");
  await list.getByRole("searchbox").fill("no such thing");
  await expect(list).toContainText("Hakuna bidhaa kwa jina hilo.");
});

test("one shop: one arrow to it, and inside, the shopkeeper's own shelves in their order", async ({
  page
}) => {
  await openMarket(page);
  // A single place gets a single arrow, not "Previous" and "Next" both pointing at it.
  await expect(page.locator("#prev")).toBeHidden();
  await expect(page.locator("#next")).toHaveAccessibleName("Next: Grogoni Shop");

  await say(page, "visit grogoni shop");
  await arrived(page);
  // The shelves are the names the shopkeeper gave, in the order their goods are listed, then the
  // general shelf for goods without one; the arrow steps through them and round again.
  const seen: string[] = [];
  for (let step = 0; step < 4; step += 1) {
    const before = (await page.locator("#said").textContent()) ?? "";
    await page.locator("#next").click();
    await expect(page.locator("#said")).not.toHaveText(before);
    await expect(page.locator("#said")).toContainText(":");
    seen.push(((await page.locator("#said").textContent()) ?? "").split(":")[0]!.trim());
  }
  expect(seen).toEqual(["Sukari na unga", "Breakfast", "Shamba tools", "More goods"]);
});

test("a shopkeeper's way in: Sell opens shop setup, not a demo stall", async ({ page }) => {
  await openMarket(page);
  // Real shops: Sell never asks the built-in demo market's "design or take a ready stall". Someone
  // without a shop goes straight to opening one: the shop's name and phone, or first an account when
  // there is no session at all; a shopkeeper goes to their seller conversation (/sell).
  await page.locator("#chips").getByRole("button", { name: "Sell", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Your shop's name and your phone|Connect with your market/u })
  ).toBeVisible({
    timeout: 15_000
  });
  await expect(page.getByText("Take a ready stall")).toHaveCount(0);
  // Backing out of setup returns to the same market, not an empty page: the market stays mounted
  // under the setup and sign-in screens, so the engine keeps its world.
  await page
    .getByRole("button", {
      name: /^(Not now|Continue as guest|Continue to marketplace as guest)$/u
    })
    .click();
  await page.goto("/");
  await expect(page.locator("#menuBtn")).toBeVisible({ timeout: 30_000 });
  await say(page, "nataka kuuza");
  await expect(
    page.getByRole("heading", { name: /Your shop's name and your phone|Connect with your market/u })
  ).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole("button", {
      name: /^(Not now|Continue as guest|Continue to marketplace as guest)$/u
    })
    .click();
  // A guest's way out of sign-in opens the conversation panel over the market; its back button returns.
  const back = page.getByRole("button", { name: /Back to the market/u });
  if (await back.isVisible()) await back.click();
  await expect(page.locator("#menuBtn")).toBeVisible({ timeout: 15_000 });
  await say(page, "what do you sell");
  await expect(page.locator("#said")).toContainText("Shops here:");
  await page.goto("/");
  await expect(page.locator("#menuBtn")).toBeVisible({ timeout: 30_000 });
  await say(page, "nataka kuuza");
  await expect(
    page.getByRole("heading", { name: /Your shop's name and your phone|Connect with your market/u })
  ).toBeVisible({
    timeout: 15_000
  });
});

test("typed shelf steps and what the plaza sells", async ({ page }) => {
  await openMarket(page);
  await say(page, "what do you sell");
  await expect(page.locator("#said")).toContainText("Shops here: Grogoni Shop");
  await say(page, "visit grogoni shop");
  await arrived(page);
  // A lone "next" is the request itself (the next shelf), not a "then" between two requests.
  await say(page, "next");
  await expect(page.locator("#said")).toContainText("Sukari na unga:");
  await say(page, "next");
  await expect(page.locator("#said")).toContainText("Breakfast:");
});
