import { expect, test, type Page } from "@playwright/test";

/*
 * One assistant per shop and the market's (docs/frontend/my-assistant.md): "@shop" asks that shop's
 * assistant in the open chat, and "/tool" runs in the person's own shop.
 */
const account = { id: "tag-account", primaryAuthChannel: "phone", primaryAuthDestination: "+1" };
const chatId = "4b8e2f10-5c7d-4a3b-9e21-7f6d5c4b3a29";
const shop = {
  id: "duka-langu",
  grogoniId: "grogoni.duka1",
  name: "Duka Langu",
  role: "owner",
  language: "en"
};
const owned = {
  business: shop,
  membership: { role: "owner", businessId: shop.id, userId: "tag-user" }
};
const mama = { agentId: "grogoni.mama1", grogoniId: "grogoni.mama1", businessName: "Mama Mboga" };

async function openChat(page: Page, owner: boolean, earlier: Array<Record<string, unknown>> = []) {
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  const messages = [...earlier];
  const conversation = {
    id: chatId,
    accountId: account.id,
    conversationType: "DAEMON",
    kind: "personal",
    activeShopId: null,
    isPermanentDaemon: true,
    title: "My Assistant",
    hasHumanRecipient: false,
    createdAt: "2026-10-23T00:00:00Z",
    updatedAt: "2026-10-23T00:00:00Z",
    unreadCount: 0,
    lastMessage: null,
    participant: { id: "p", conversationId: chatId, role: "account", accountId: account.id }
  };
  await page.route("http://127.0.0.1:4000/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "POST") {
      const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
      sent.push({ path, body });
      if (path === "/v1/messages") {
        const message = {
          ...body,
          id: `m-${messages.length + 1}`,
          idempotencyKey: `m-${messages.length + 1}`,
          author: body.author ?? "user",
          authorId: body.author === "agent" ? "agent" : "tag-user",
          status: "sent",
          createdAt: new Date().toISOString()
        };
        messages.push(message);
        return json(message);
      }
      if (path.endsWith("/runtime/turns")) {
        // As the API does: the request is marked answered, and the answer saved in the chat.
        const asked = messages[0]!;
        messages[0] = {
          ...asked,
          content: { ...(asked.content as object), answeredAt: new Date().toISOString() }
        };
        for (const [author, id, text] of [
          ["user", "settled-asked-1", "Confirm"],
          ["agent", "agent-reply-settled-asked-1", "Akinyi is now a customer."]
        ])
          messages.push({
            id: `m-${messages.length + 1}`,
            conversationId: chatId,
            clientMessageId: id,
            idempotencyKey: id,
            author,
            authorId: author === "agent" ? "agent" : "tag-user",
            content: { type: "text", text },
            status: "sent",
            createdAt: new Date().toISOString()
          });
        return json({
          session: { id: "r-1", turnCount: 2 },
          turn: {
            status: "completed",
            response: "Akinyi is now a customer.",
            plan: { toolName: "customer.create", confirmationToken: null }
          }
        });
      }
      if (path.endsWith("/runtime/sessions"))
        return json({ id: "r-1", businessId: shop.id, conversationId: chatId, status: "active" });
      if (path.endsWith("/sessions")) return json({ capabilityToken: "token" });
      if (path.endsWith("/messages")) return json({ agentReply: { body: "Yes, 200 a bag." } });
    }
    if (path === "/session" || path === "/auth/bootstrap")
      return json({
        account,
        user: { id: "tag-user", displayName: "Amina", language: "en" },
        session: { id: "tag-session", expiresAt: "2099-01-01T00:00:00Z" }
      });
    if (path === "/v1/session/context")
      return json({
        accountId: account.id,
        mode: owner ? "seller" : "marketplace",
        activeShopId: owner ? shop.id : null,
        activeSurface: "messenger",
        conversationId: chatId,
        shops: owner ? [owned] : [],
        sessionVersion: 1
      });
    if (path === "/businesses") return json({ businesses: owner ? [owned] : [] });
    if (path === "/v1/conversations") return json({ conversations: [conversation] });
    if (path === `/v1/conversations/${chatId}`)
      return json({ conversation, participants: [], messages, channels: [], typing: [] });
    if (path === "/public/storefronts")
      return json({
        storefronts: [{ ...mama, presence: { status: "online", updatedAt: "" }, products: [] }]
      });
    if (path === "/roles/check") return json({ allowed: true });
    if (path === "/health" || path === "/health/ready") return json({ ok: true });
    if (path === "/auth/oauth/providers") return json({ providers: [] });
    if (path === "/v1/marketplace-intro") return json({ completedAt: "2026-10-01T00:00:00Z" });
    if (path === "/v1/e2ee/devices") return json({ id: "d", accountId: account.id });
    return json({ code: "fixture_unavailable", message: "Not in this fixture." }, 404);
  });
  await page.addInitScript(() =>
    localStorage.setItem("grogoni.marketplace-intro.completed.v1", "true")
  );
  await page.goto(`${owner ? "/workspace" : "/marketplace"}/conversations/${chatId}`);
  return sent;
}

test("a shopper tags a shop and its assistant answers in the chat", async ({ page }) => {
  const sent = await openChat(page, false);
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await box.fill("@mam");
  await page.getByRole("button", { name: /@mama_mboga/ }).click();
  await expect(box).toHaveValue("@mama_mboga ");
  await box.pressSequentially("do you have unga?");
  await expect(page.getByText("@mama_mboga will answer")).toBeVisible();
  await page.screenshot({ path: "test-results/shop-tag-composer.png" });
  await box.press("Enter");
  await expect(page.locator(".message.grogoniclaw").last()).toContainText(
    "Mama Mboga: Yes, 200 a bag.",
    { timeout: 20_000 }
  );
  await page.screenshot({ path: "test-results/shop-tag-answer.png" });
  const asked = sent.filter((item) => item.path === "/public/storefronts/grogoni.mama1/messages");
  expect(asked.map((item) => item.body.body)).toEqual(["do you have unga?"]);
  // The market's assistant was not asked as well, and both sides are saved in the chat.
  expect(sent.some((item) => item.path === "/v1/daemon/tasks")).toBe(false);
  const saved = sent.filter((item) => item.path === "/v1/messages");
  expect(saved.map((item) => (item.body.content as { text: string }).text)).toEqual([
    "@mama_mboga do you have unga?",
    "Mama Mboga: Yes, 200 a bag."
  ]);
});

test("a tool called without a shop is answered, not left hanging", async ({ page }) => {
  const sent = await openChat(page, false);
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await box.fill("/products_list sugar");
  await box.press("Enter");
  await expect(page.locator(".message.grogoniclaw").last()).toContainText("work inside a shop", {
    timeout: 20_000
  });
  expect(sent.some((item) => item.body.agent !== undefined)).toBe(false);
});

test("an owner's shop has one assistant, and a tag reaches it from the market", async ({
  page
}) => {
  const sent = await openChat(page, true);
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText("My Assistant")).toHaveCount(0);
  await expect(page.getByText("Marketplace assistant")).toHaveCount(0);
  await page.screenshot({ path: "test-results/shop-assistant.png" });
  await page.goto(`/marketplace/conversations/${chatId}`);
  await expect(box).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  await box.fill("@duka_langu /products_list sugar");
  await box.press("Enter");
  const turn = () => sent.find((item) => item.body.agent !== undefined);
  await expect.poll(() => turn()?.path, { timeout: 20_000 }).toBe("/v1/messages");
  expect(turn()!.body).toMatchObject({
    content: { text: "@duka_langu /products_list sugar" },
    agent: { businessId: shop.id, message: "/products_list sugar" }
  });
  expect(sent.some((item) => item.path.startsWith("/public/storefronts"))).toBe(false);
});

test("a change confirmed in the chat stays confirmed after a reload", async ({ page }) => {
  await openChat(page, true, [
    {
      id: "asked-1",
      conversationId: chatId,
      clientMessageId: "agent-reply-m-0",
      idempotencyKey: "agent-reply-m-0",
      author: "agent",
      authorId: "agent",
      status: "sent",
      createdAt: "2026-10-23T00:00:01Z",
      content: {
        type: "confirmation",
        confirmationToken: "t1",
        prompt: "Ready to create customer: Akinyi.",
        approvalScope: { businessId: shop.id, runtimeSessionId: "r-1", conversationId: chatId }
      }
    }
  ]);
  const confirm = page.getByRole("button", { name: "Confirm", exact: true });
  await confirm.click({ timeout: 30_000 });
  const outcome = page.locator(".message.grogoniclaw", { hasText: "Akinyi is now a customer." });
  await expect(outcome).toHaveCount(1, { timeout: 20_000 });
  await expect(confirm).toHaveCount(0);
  // From the server alone, as on another device.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("grogoni.device-only-messages")) localStorage.removeItem(key);
  });
  await page.reload();
  await expect(outcome).toHaveCount(1, { timeout: 30_000 });
  await expect(confirm).toHaveCount(0);
  await page.screenshot({ path: "test-results/confirmed-in-chat.png" });
});
