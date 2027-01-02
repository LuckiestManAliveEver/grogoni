import { expect, test, type Page } from "@playwright/test";

/*
 * The market's surfaces and light (docs/frontend/market.md, "How it looks"). If anything in the 3D
 * world throws while it is built, the market quietly carries on without 3D, and every other market
 * spec still passes. These open it with each kind of catalogue and insist that the world is there.
 */
type Look = { px: number; detail: number; lit: boolean };
type MarketWindow = { market?: { W: { look?: () => Look } } };

const shop = {
  agentId: "grogoni.wambui",
  grogoniId: "grogoni.wambui",
  businessName: "Wambui Stores",
  presence: { status: "online", updatedAt: "2026-12-29T00:00:00.000Z" },
  products: [
    "Kabras Sugar",
    "Brookside Milk",
    "Bread Kingsmill",
    "Colgate",
    "Jembe",
    "Tomatoes"
  ].map((name, index) => ({
    id: `look-${index}`,
    name,
    unit: "unit",
    image: null,
    available: true,
    sellingPrice: 100 + index,
    shelf: null
  }))
};

async function openMarket(page: Page, storefronts: unknown[]) {
  const broken: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Error:|THREE|shader/u.test(message.text()))
      broken.push(message.text());
  });
  await page.addInitScript(() => localStorage.setItem("soko-hello", "1"));
  await page.route("**/public/storefronts?limit=50", (route) =>
    route.fulfill({ json: { storefronts } })
  );
  await page.goto("/market");
  await page.waitForFunction(
    () => (window as unknown as MarketWindow).market !== undefined,
    undefined,
    { timeout: 60_000 }
  );
  return broken;
}

/** The engine reads the graphics chip's name to tell whether there is one. */
const nameTheChip = (page: Page, chip: string) =>
  page.addInitScript((name) => {
    for (const type of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const read = type.prototype.getParameter;
      type.prototype.getParameter = function (parameter: number) {
        // UNMASKED_RENDERER_WEBGL
        return parameter === 0x9246 ? name : read.call(this, parameter);
      };
    }
  }, chip);

const look = (page: Page) =>
  page.evaluate(() => (window as unknown as MarketWindow).market?.W.look?.() ?? null);

test.describe.configure({ timeout: 240_000 });

for (const [name, storefronts] of [
  // No real shop: the plaza's own stalls.
  ["the built-in stalls", []],
  // Real shops: the plaza has no stalls at all, which once broke the whole world.
  ["real shops and no stalls", [shop]]
] as const) {
  test(`the 3D market is built and lit with ${name}`, async ({ page }) => {
    const broken = await openMarket(page, [...storefronts]);
    await expect(page.locator("#said")).not.toContainText("3D is not available");
    await expect.poll(async () => (await look(page))?.lit, { timeout: 60_000 }).toBe(true);
    expect(broken).toEqual([]);
  });
}

test("without a graphics chip the market starts plain, and is still lit", async ({ page }) => {
  await nameTheChip(page, "Google SwiftShader");
  const broken = await openMarket(page, [shop]);
  expect(await look(page)).toEqual({ px: 1, detail: -1, lit: true });
  expect(broken).toEqual([]);
});

for (const [name, density, floor] of [
  ["a laptop screen", 1, 0.85],
  ["a phone screen", 2, 1.6]
] as const) {
  test.describe(name, () => {
    // A small window: the test machine may have to draw every dot without a graphics chip.
    test.use({
      deviceScaleFactor: density,
      viewport: { width: 480 / density, height: 400 / density }
    });
    test("a slow device gives up relief, a little sharpness, then patterns", async ({ page }) => {
      await nameTheChip(page, "Some Weak Chip");
      // Hold every frame back, as a weak device would, and note each quality the market settles on.
      await page.addInitScript(() => {
        const frame = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback) =>
          frame((time) => {
            const until = performance.now() + 70;
            while (performance.now() < until);
            callback(time);
          });
      });
      await openMarket(page, [shop]);
      const seen: string[] = [];
      await expect
        .poll(
          async () => {
            const now = await look(page);
            const step = `${now?.detail}@${now?.px}`;
            if (now && seen.at(-1) !== step) seen.push(step);
            return step;
          },
          { timeout: 150_000, intervals: [200] }
        )
        .toBe(`-1@${floor}`);
      expect(seen.slice(-3)).toEqual([`0@${density}`, `0@${floor}`, `-1@${floor}`]);
      // Inside a shop the price cards are small: the screen gets every dot back.
      await page.evaluate(() =>
        (window as unknown as { market: { command(text: string): void } }).market.command(
          "Wambui Stores"
        )
      );
      await expect.poll(async () => (await look(page))?.px, { timeout: 60_000 }).toBe(density);
    });
  });
}
