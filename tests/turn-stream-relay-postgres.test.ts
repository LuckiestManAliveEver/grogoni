import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import type { AgentTurnStreamEvent } from "@grogoni/shared-types";
import { createCp2Store } from "../services/api/src/cp2/store";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";
import {
  readAgentTurnPreview,
  sessionCanReadAccountTurns
} from "../services/api/src/edge-agent-turns";
import { edgeTurnStreamResponse } from "../services/api/src/edge-turn-stream";
import { TurnStreamHub } from "../services/api/src/inference/turn-stream";

/**
 * Phase 2 (docs/performance/streaming-protocol.md) on PostgreSQL through the real Edge pipeline:
 * a streamed reply is checkpointed to its agent_chat_turns row while the model still answers, a
 * stream served by another isolate (a fresh TurnStreamHub here) relays it with the production
 * queries, another account reads nothing, and the turn's end closes the stream and clears the row.
 * Needs migration 145.
 */

const model = vi.hoisted(() => ({
  /** Resolves the model call once the test has looked at the mid-turn state. */
  release: null as null | (() => void),
  streamed: null as null | (() => void),
  reply: "Tuna sukari kilo mbili."
}));

vi.mock("../services/api/src/edge-store-dependencies", async (original) => {
  const { turnStreamHub: hub, currentTurnId: turnIdNow } =
    await import("../services/api/src/inference/turn-stream");
  return {
    ...(await original<Record<string, unknown>>()),
    createEdgeStoreDependencies: () => ({
      platformDefaultRuntime: {
        agentId: "builtin:shopkeeper:v1",
        agentName: "Shopkeeper",
        agentRuntimeAdapterId: "grogoni",
        modelId: "smollm2-360m",
        executionTarget: "local"
      },
      modelRuntimeAdapterResolver: ({ modelId }: { modelId: string }) => ({
        provider: "fixture-streaming-model",
        executionTarget: "local",
        canRun: async () => ({ available: true, errorCode: null, message: null }),
        healthCheck: async () => ({
          available: true,
          modelId,
          provider: "fixture-streaming-model",
          executionTarget: "local",
          latencyMs: 1,
          responsePreview: "GROGONI_MODEL_OK",
          errorCode: null,
          message: null,
          retryable: false
        }),
        generate: async ({ context }: { context: { accountId?: string } }) => {
          const raw = JSON.stringify({ type: "response", message: model.reply });
          // Exactly what the OpenRouter adapter does with each streamed delta.
          const publisher = hub.replyPublisher(context.accountId, turnIdNow());
          if (publisher !== null) {
            const half = Math.floor(raw.length / 2);
            publisher.raw(raw.slice(0, half));
            await new Promise((resolve) => setTimeout(resolve, 300));
            publisher.raw(raw.slice(half));
          }
          model.streamed?.();
          await new Promise<void>((resolve) => (model.release = resolve));
          return {
            text: raw,
            modelId,
            provider: "fixture-streaming-model",
            executionTarget: "local",
            latencyMs: 1
          };
        }
      })
    })
  };
});

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

async function setup() {
  const pool = new Pool({ connectionString: databaseUrl, max: 12 });
  const transactionsOpen = { count: 0 };
  /** The production request transaction: lock_timeout 10s and the shared store lock. */
  async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    transactionsOpen.count += 1;
    try {
      await client.query("begin");
      await client.query("set local lock_timeout = '10s'");
      await client.query(
        "select pg_advisory_xact_lock_shared(hashtext('grogoni.cp2.normalized_store'))"
      );
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      transactionsOpen.count -= 1;
      client.release();
    }
  }
  /** The production record transaction: no store lock. */
  async function independent<T>(work: (client: PoolClient) => Promise<T>) {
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
  const store = createCp2Store();
  const baseline = store.snapshot();
  const stranger = store.continueWithChannelPin({
    channel: "email",
    destination: `edge-stream-stranger-${randomUUID()}@example.invalid`,
    pin: "3927"
  });
  const owner = store.continueWithChannelPin({
    channel: "email",
    destination: `edge-async-${randomUUID()}@example.invalid`,
    pin: "3927"
  });
  const businessId = store.createBusiness({
    sessionId: owner.session.id,
    name: `Synthetic async turns ${randomUUID()}`,
    language: "en",
    phoneNumber: `+25471${Date.now().toString().slice(-7)}`,
    phoneCountry: "KE"
  }).business.id;
  const chat = store.createConversation({
    sessionId: owner.session.id,
    kind: "personal",
    activeShopId: businessId
  }).conversation;
  await transaction((client) => saveTransactionalCp2Snapshot(client, store.snapshot(), baseline));
  const edge = await createEdgeDomainRoutes({ transaction, approvalTransaction: independent });
  const call = async (
    path: string,
    method: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ) => {
    const started = Date.now();
    const response = await edge.routes(
      new Request(`https://grogoni.com${path}`, {
        method,
        headers: {
          cookie: `grogoni_session=${owner.session.id}`,
          "content-type": "application/json",
          ...extraHeaders
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      // The Edge entry routes on the pathname; the query (e.g. ?waitMs=) stays on the request.
      path.split("?")[0]!
    );
    if (response === null) throw new Error(`No route for ${method} ${path}`);
    return { response, ms: Date.now() - started, json: () => response.clone().json() };
  };
  return { pool, edge, owner, stranger, businessId, chat, call, independent };
}

async function collect(response: Response, until: (events: AgentTurnStreamEvent[]) => boolean) {
  const events: AgentTurnStreamEvent[] = [];
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (frame.startsWith("data: ")) events.push(JSON.parse(frame.slice(6)));
      boundary = buffer.indexOf("\n\n");
    }
    if (until(events)) break;
  }
  await reader.cancel().catch(() => {});
  return events;
}

const textOf = (events: AgentTurnStreamEvent[]) =>
  events.reduce(
    (text, event) =>
      event.type === "text" ? text + event.text : event.type === "reset" ? "" : text,
    ""
  );

describe.skipIf(!databaseUrl)("Agent reply streaming across Edge isolates on PostgreSQL", () => {
  it("checkpoints the streamed reply, relays it from another isolate, and ends with the turn", async () => {
    const t = await setup();
    try {
      const streamTurnId = `stream-${randomUUID()}`;
      const streamed = new Promise<void>((resolve) => (model.streamed = resolve));
      const sent = await t.call(
        "/v1/messages",
        "POST",
        {
          conversationId: t.chat.id,
          clientMessageId: randomUUID(),
          content: { type: "text", text: "Una sukari?" },
          agent: { businessId: t.businessId, message: "Una sukari?" }
        },
        { "x-grogoni-turn-id": streamTurnId }
      );
      expect(sent.response.status, await sent.response.clone().text()).toBe(200);
      expect((await sent.json()).processing.status).toBe("pending");
      await streamed;
      // The worker isolate's hub wrote its checkpoint to the row while the model still answers.
      await new Promise((resolve) => setTimeout(resolve, 400));
      const row = await t.independent((db) =>
        readAgentTurnPreview(db, t.owner.account.id, streamTurnId)
      );
      expect(row).toMatchObject({ status: "running", text: model.reply });
      expect(row!.seq).toBeGreaterThan(0);
      // Scoped to the account: the same stream id names nothing for another one.
      expect(
        await t.independent((db) => readAgentTurnPreview(db, t.stranger.account.id, streamTurnId))
      ).toBeNull();
      expect(
        await t.independent((db) =>
          sessionCanReadAccountTurns(db, t.stranger.session.id, t.owner.account.id)
        )
      ).toBe(false);

      // Another isolate: its hub never saw this turn; it relays from the row.
      const otherIsolate = new TurnStreamHub();
      const relayed = edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: t.owner.account.id,
        turnId: streamTurnId,
        hub: otherIsolate,
        readPreview: () =>
          t.independent((db) => readAgentTurnPreview(db, t.owner.account.id, streamTurnId)),
        sessionValid: () =>
          t.independent((db) =>
            sessionCanReadAccountTurns(db, t.owner.session.id, t.owner.account.id)
          ),
        pollMs: 50
      });
      // The production route in this isolate sends the same text from its own hub.
      const routed = await t.call(`/v1/ai/turn-stream/${streamTurnId}`, "GET");
      expect(routed.response.headers.get("content-type")).toBe("text/event-stream");
      const relayedEvents = collect(relayed, (events) => events.some((e) => e.type === "done"));
      const routedEvents = collect(routed.response, (events) =>
        events.some((e) => e.type === "done")
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      model.release?.();
      const [fromRow, fromHub] = await Promise.all([relayedEvents, routedEvents]);
      expect(textOf(fromRow)).toBe(model.reply);
      expect(fromRow.at(-1)).toEqual({ type: "done" });
      expect(textOf(fromHub)).toBe(model.reply);
      expect(fromHub.at(-1)).toEqual({ type: "done" });

      await t.edge.settled();
      const finished = await t.independent((db) =>
        readAgentTurnPreview(db, t.owner.account.id, streamTurnId)
      );
      expect(finished).toMatchObject({ status: "completed", text: "" });
    } finally {
      model.release?.();
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);

  it("refuses a stream to a session that is not signed in", async () => {
    const t = await setup();
    try {
      const path = `/v1/ai/turn-stream/stream-${randomUUID()}`;
      const response = await t.edge.routes(
        new Request(`https://grogoni.com${path}`, {
          headers: { cookie: "grogoni_session=00000000-0000-4000-8000-000000000000" }
        }),
        path
      );
      expect(response?.status).toBe(401);
    } finally {
      await t.edge.settled();
      await t.pool.end();
    }
  });
});
