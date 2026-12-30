import { createRequire } from "node:module";
import { randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import { deleteLiveFixtureAccounts } from "../scripts/live-fixture-cleanup.mjs";
import { allocateOfflineSequences } from "../services/api/src/cp2/edge-snapshot-scope";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createCp2Store } from "../services/api/src/cp2/store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";

vi.mock("../services/api/src/edge-store-dependencies", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createEdgeStoreDependencies: () => ({})
}));

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

/**
 * Edge loads only the asking seller's shop, so every other shop has to come from the market
 * directory's SQL (services/api/src/edge-market-directory.ts). Before it, no shop's shared list
 * was ever listed in production and every copy from a shop was refused as not found.
 */
describe.skipIf(!databaseUrl)("other shops through the Edge runtime on PostgreSQL", () => {
  const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : null!;
  // Names unique to this run: the test database can hold other shops.
  const run = String(randomInt(100_000, 999_999));
  const store = createCp2Store();
  const baseline = store.snapshot();
  const shop = (name: string) => {
    const owner = store.continueWithChannelPin({
      channel: "phone",
      destination: `+2547${String(randomInt(10_000_000, 99_999_999))}`,
      pin: "3927"
    });
    const scope = { sessionId: owner.session.id };
    const business = store.createBusiness({ ...scope, name, language: "en" }).business;
    return { owner, business, scope: { ...scope, businessId: business.id } };
  };
  const seller = shop(`Muuzaji ${run}`);
  const sharer = shop(`Mshiriki ${run}`);
  const open = shop(`Wazi ${run}`);
  const hidden = shop(`Siri ${run}`);
  const shops = [seller, sharer, open, hidden];
  const stock = (from: typeof seller, name: string, quantity: number, sellingPrice: number) =>
    store.createProduct({
      ...from.scope,
      product: { name: `${name} ${run}`, unit: "kg", quantity, sellingPrice }
    });
  const sugar = stock(sharer, "Sukari", 4, 170);
  const rice = stock(sharer, "Mchele", 0, 220);
  const honey = stock(open, "Asali", 3, 900);
  stock(open, "Imeisha", 0, 50);
  stock(hidden, "Siri", 9, 10);
  store.setShopPresence({ ...sharer.scope, status: "online", catalogueShareable: true });
  store.setShopPresence({ ...hidden.scope, status: "private" });

  async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
  const call = async (method: string, path: string, body?: unknown, as = seller) => {
    const { routes } = await createEdgeDomainRoutes({
      transaction,
      approvalTransaction: transaction
    });
    const response = (await routes(
      new Request(`https://grogoni.com${path}`, {
        method,
        headers: {
          cookie: `grogoni_session=${as.owner.session.id}`,
          "content-type": "application/json",
          origin: "https://grogoni.com"
        },
        ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) })
      }),
      path.split("?")[0]!
    ))!;
    return { status: response.status, body: await response.json() };
  };
  const base = `/businesses/${seller.business.id}/catalogue-marketplace/shops`;

  beforeAll(async () => {
    await transaction(async (client) => {
      const snapshot = store.snapshot();
      // This store numbers its sync changes from 1; other tests' rows may already hold those.
      await allocateOfflineSequences(client, snapshot, baseline, new Map());
      await saveTransactionalCp2Snapshot(client, snapshot, baseline);
    });
  });
  afterAll(async () => {
    await transaction((client) =>
      deleteLiveFixtureAccounts(client, {
        accountIds: shops.map((item) => item.owner.account.id),
        businessIds: shops.map((item) => item.business.id)
      })
    );
    await pool.end();
  });

  it("lists a sharing shop and its whole stock list, and no other shop's", async () => {
    const listed = await call("GET", `${base}?search=${run}`);
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ businessId: sharer.business.id, productCount: 2 })
    ]);
    const products = await call("GET", `${base}/${sharer.business.id}/products`);
    expect(products.body).toHaveLength(2);
    expect(products.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: sugar.id, sellingPrice: 170, unit: "kg" }),
        expect.objectContaining({ id: rice.id })
      ])
    );
    for (const other of [open, hidden])
      expect((await call("GET", `${base}/${other.business.id}/products`)).status).toBe(404);
  }, 60_000);

  it("copies a sharing shop's products once, and refuses any other shop's", async () => {
    const copy = () =>
      call("POST", `${base}/${sharer.business.id}/duplicate`, { productIds: [sugar.id, rice.id] });
    const first = await copy();
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toEqual([
      expect.objectContaining({
        businessId: seller.business.id,
        name: sugar.name,
        quantity: 0,
        sellingPrice: 170
      }),
      expect.objectContaining({ name: rice.name })
    ]);
    const second = await copy();
    expect(second.body.map((product: { id: string }) => product.id)).toEqual(
      first.body.map((product: { id: string }) => product.id)
    );
    const mine = await call("GET", `/businesses/${seller.business.id}/products`);
    expect(mine.body).toHaveLength(2);
    expect(
      (await call("POST", `${base}/${open.business.id}/duplicate`, { productIds: [honey.id] }))
        .status
    ).toBe(404);
    // A product of another shop never comes along under a sharing shop's ID.
    expect(
      (await call("POST", `${base}/${sharer.business.id}/duplicate`, { productIds: [honey.id] }))
        .status
    ).toBe(404);
  }, 60_000);

  it("answers the assistant's marketplace questions from every open shop", async () => {
    const ask = async (message: string) => {
      const { status, body } = await call(
        "POST",
        `/businesses/${seller.business.id}/runtime/turns`,
        {
          message
        }
      );
      expect(status, JSON.stringify(body)).toBeLessThan(300);
      return body.turn as { response: string; plan: { toolName: string; status: string } };
    };
    const found = await ask(`find asali ${run} in the marketplace`);
    expect(found.response).toContain(`Asali ${run}: KES 900, Wazi ${run}`);
    const one = await ask(`what does Wazi ${run} sell?`);
    expect(one.response).toContain("Asali");
    expect(one.response).not.toContain("Imeisha");
    expect((await ask(`what does Siri ${run} sell?`)).response).toContain("no shop called");
    expect((await ask(`copy products from Wazi ${run}`)).response).toContain("does not share");
    expect((await ask("list shops in the marketplace")).plan.toolName).toBe(
      "catalogue.marketplace.search"
    );
  }, 60_000);

  it("saves an answer from the Kazi screen in the chat that asked", async () => {
    // A shop that has copied nothing yet, so a copy has something to ask about.
    const request = (method: string, path: string, body?: unknown) =>
      call(method, path, body, open);
    const shopPath = `/businesses/${open.business.id}`;
    const ask = async (id: string) => {
      const message = `copy sukari ${run} from Mshiriki ${run}`;
      const accepted = await request("POST", "/v1/messages", {
        clientMessageId: `kazi-${run}-${id}`,
        content: { type: "text", text: message },
        agent: { businessId: open.business.id, message }
      });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      const chat = `/v1/conversations/${accepted.body.conversationId}`;
      const job = async () => {
        const { body } = await request("GET", `${shopPath}/runtime/jobs`);
        return body.jobs.find((item: { state: string }) => item.state === "waiting");
      };
      await vi.waitFor(async () => expect(await job()).toBeDefined(), {
        timeout: 20_000,
        interval: 250
      });
      return { chat, job: await job() };
    };
    const answers = async (chat: string) => {
      const { body } = await request("GET", chat);
      type Message = { author: string; clientMessageId: string; content: { text?: string } };
      return {
        requests: body.messages.filter(
          (message: { content: { type: string } }) => message.content.type === "confirmation"
        ),
        said: (body.messages as Message[])
          .filter((message) => message.clientMessageId.includes("settled-"))
          .map((message) => [message.author, message.content.text])
      };
    };
    const approval = (job: Record<string, unknown>) => ({
      runtimeSessionId: job.runtimeSessionId,
      conversationId: job.conversationId,
      confirmationToken: job.confirmationToken
    });

    const refused = await ask("refuse");
    const no = await request("POST", `${shopPath}/runtime/approvals/reject`, approval(refused.job));
    expect(no.status, JSON.stringify(no.body)).toBe(200);
    expect((await answers(refused.chat)).said).toEqual([["user", "Reject"]]);

    const allowed = await ask("allow");
    const yes = await request("POST", `${shopPath}/runtime/turns`, {
      ...approval(allowed.job),
      message: "confirm"
    });
    expect(yes.status, JSON.stringify(yes.body)).toBe(200);
    const after = await answers(allowed.chat);
    expect(after.said).toEqual([
      ["user", "Reject"],
      ["user", "Confirm"],
      ["agent", yes.body.turn.response]
    ]);
    expect(after.requests).toHaveLength(2);
    for (const asked of after.requests)
      expect(asked.content.answeredAt).toEqual(expect.any(String));
  }, 60_000);
});
