import { expect, test } from "@playwright/test";

/* Android 11's stock WebView is Chrome 83: the inbox must open without what later versions added. */
test("the inbox opens on an old Android WebView", async ({ page }) => {
  await page.addInitScript(() => {
    const gone = (owner: object, ...names: string[]) =>
      names.forEach((name) => Reflect.deleteProperty(owner, name));
    gone(String.prototype, "replaceAll", "at");
    gone(Array.prototype, "at", "findLast", "findLastIndex", "toSorted", "toReversed", "with");
    gone(Object, "hasOwn", "groupBy");
    gone(Promise, "any", "withResolvers");
    gone(Crypto.prototype, "randomUUID");
    gone(AbortSignal, "any", "timeout");
    gone(globalThis, "structuredClone", "WeakRef");
  });
  await page.route("http://127.0.0.1:4000/**", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ code: "auth_required", message: "Sign in" })
    })
  );
  await page.goto("/workspace");
  await expect(page.getByText("Messages", { exact: true }).first()).toBeVisible({
    timeout: 20_000
  });
  await expect(page.getByText("Try again")).toHaveCount(0);
});
