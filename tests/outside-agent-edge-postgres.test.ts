import { createRequire } from "node:module";
import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import type { AgentJobSummary } from "../packages/shared-types/src";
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
 * Production runs every request in a new isolate that loads only part of the database, so an
 * outside agent's order has to load its seller when it is asked for and again, from nothing but
 * the approval token, when the owner allows it (docs/agents/agents-working-for-you.md).
 */
describe.skipIf(!databaseUrl)("an outside agent's requests through Edge on PostgreSQL", () => {
  const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : null!;
  const run = String(randomInt(100_000, 999_999));
  const store = createCp2Store();
  const baseline = store.snapshot();
  const shop = (name: string) => {
    const owner = store.continueWithChannelPin({
      channel: "phone",
      destination: `+2547${String(randomInt(10_000_000, 99_999_999))}`,
      pin: "3927"
    });
    const business = store.createBusiness({
      sessionId: owner.session.id,
      name,
      language: "en"
    }).business;
    return { owner, business };
  };
  const buyer = shop(`Mnunuzi ${run}`);
  const seller = shop(`Muuzaji ${run}`);
  const flour = store.createProduct({
    sessionId: seller.owner.session.id,
    businessId: seller.business.id,
    product: { name: `Unga ${run}`, unit: "pack", quantity: 9, sellingPrice: 210 }
  });
  store.setShopPresence({
    sessionId: seller.owner.session.id,
    businessId: seller.business.id,
    status: "online"
  });
  store.createCustomer({
    sessionId: buyer.owner.session.id,
    businessId: buyer.business.id,
    customer: { name: "Wanjiku", phone: `+2547${String(randomInt(10_000_000, 99_999_999))}` }
  });
  const chat = store.createConversation({
    sessionId: buyer.owner.session.id,
    activeShopId: buyer.business.id,
    kind: "storefront"
  }).conversation;
  const { accessToken } = store.createMcpAccessToken({
    sessionId: buyer.owner.session.id,
    name: "Muse",
    scopes: ["mcp:read", "mcp:act"],
    shopId: buyer.business.id
  });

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
  const request = async (path: string, headers: Record<string, string>, body?: unknown) => {
    const { routes } = await createEdgeDomainRoutes({
      transaction,
      approvalTransaction: transaction
    });
    const response = (await routes(
      new Request(`https://grogoni.com${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      path
    ))!;
    return { response, body: await response.json() };
  };
  let mcpSession = "";
  const tool = async (name: string, args: Record<string, unknown>) => {
    const { body } = await request(
      "/mcp",
      { authorization: `Bearer ${accessToken}`, "mcp-session-id": mcpSession },
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    );
    expect(body.result, JSON.stringify(body)).toBeDefined();
    return body.result as { isError: boolean; structuredContent: Record<string, unknown> };
  };
  const owner = {
    cookie: `grogoni_session=${buyer.owner.session.id}`,
    origin: "https://grogoni.com"
  };
  const waiting = async (turnId: unknown) => {
    const { body } = await request(`/businesses/${buyer.business.id}/runtime/jobs`, owner);
    return (body.jobs as AgentJobSummary[]).find((job) => job.turnId === turnId);
  };
  const allow = (job: AgentJobSummary) =>
    request(`/businesses/${buyer.business.id}/runtime/turns`, owner, {
      runtimeSessionId: job.runtimeSessionId,
      message: "confirm",
      confirmationToken: job.confirmationToken
    });
  const count = async (sql: string, id: string) =>
    Number((await pool.query(sql, [id])).rows[0]!.count);

  beforeAll(async () => {
    await transaction(async (client) => {
      const snapshot = store.snapshot();
      await allocateOfflineSequences(client, snapshot, baseline, new Map());
      await saveTransactionalCp2Snapshot(client, snapshot, baseline);
    });
    const { response } = await request(
      "/mcp",
      { authorization: `Bearer ${accessToken}` },
      {
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "Muse", version: "1" }
        }
      }
    );
    mcpSession = response.headers.get("mcp-session-id") ?? "";
  });
  afterAll(async () => {
    await transaction(async (client) => {
      // The order's rows, which the shared fixture cleanup does not cover, children first.
      for (const sql of [
        "delete from payments where business_id = $1",
        "delete from invoice_items where invoice_id in (select id from invoices where business_id = $1)",
        "delete from invoices where business_id = $1",
        "delete from invoice_number_counters where business_id = $1",
        "delete from inventory_movements where business_id = $1"
      ])
        await client.query(sql, [seller.business.id]);
      await deleteLiveFixtureAccounts(client, {
        accountIds: [buyer.owner.account.id, seller.owner.account.id],
        businessIds: [buyer.business.id, seller.business.id]
      });
    });
    await pool.end();
  });

  it("orders from another shop only after the owner allows it", async () => {
    const args = {
      idempotencyKey: `edge-order-${randomUUID()}`,
      items: [
        {
          sourceKind: "catalogue",
          sourceId: seller.business.grogoniId,
          sourceLabel: seller.business.name,
          title: flour.name,
          quantity: 2,
          agentId: seller.business.grogoniId,
          productId: flour.id,
          statusBroadcastId: null,
          productCaptureItemId: null
        }
      ]
    };
    const orders = () =>
      count("select count(*) from public.buy_orders where business_id = $1", seller.business.id);
    const asked = await tool("grogoni.prepare_checkout", args);
    expect(asked.structuredContent).toMatchObject({ status: "waiting_for_owner" });
    expect(await orders()).toBe(0);
    const job = (await waiting(asked.structuredContent.requestId))!;
    expect(job).toMatchObject({ state: "waiting", outsideAgent: "Muse" });
    expect(job.response).toContain(flour.name);

    const allowed = await allow(job);
    expect(allowed.body.turn?.status, allowed.body.turn?.response).toBe("completed");
    expect(await orders()).toBe(1);
    // The same call again reports the first request, from a fresh isolate.
    expect((await tool("grogoni.prepare_checkout", args)).structuredContent).toMatchObject({
      status: "done",
      requestId: job.turnId
    });
    expect(await orders()).toBe(1);
  }, 60_000);

  it("sends a message only after the owner allows it", async () => {
    const asked = await tool("grogoni.send_message", {
      conversationId: chat.id,
      text: "Your flour is ready",
      idempotencyKey: `edge-message-${randomUUID()}`
    });
    expect(asked.structuredContent).toMatchObject({ status: "waiting_for_owner" });
    const messages = () =>
      count(
        "select count(*) from public.cp2_conversation_messages where record->>'conversationId' = $1",
        chat.id
      );
    expect(await messages()).toBe(0);
    const requestId = asked.structuredContent.requestId;
    const job = (await waiting(requestId))!;
    expect(job.response).toContain("“Your flour is ready”");
    const allowed = await allow(job);
    expect(allowed.body.turn?.status, allowed.body.turn?.response).toBe("completed");
    expect(await messages()).toBe(1);
    const status = await tool("grogoni.get_request_status", {
      shopId: buyer.business.id,
      requestId
    });
    expect(status.structuredContent).toMatchObject({ status: "done" });
  }, 60_000);

  it("tells the agent when an allowed message could not be delivered", async () => {
    const asked = await tool("grogoni.runtime_turn", {
      shopId: buyer.business.id,
      message: "message Wanjiku that your flour is ready"
    });
    expect(asked.structuredContent).toMatchObject({
      approval: { status: "waiting_for_owner" },
      turn: { plan: { toolName: "messaging.send", confirmationToken: null } }
    });
    const { requestId } = asked.structuredContent.approval as { requestId: string };
    // Wanjiku has a phone number but no linked channel, so the shop cannot reach them.
    await allow((await waiting(requestId))!);
    const status = await tool("grogoni.get_request_status", {
      shopId: buyer.business.id,
      requestId
    });
    expect(status.structuredContent).toMatchObject({ status: "not_done" });
  }, 60_000);
});
