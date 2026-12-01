import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import { createCp2Store } from "../services/api/src/cp2/store";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import { createEdgeDomainRoutes } from "../services/api/src/edge-domain-routes";
import {
  claimAgentTurn,
  deferTurnOverBusinessBacklog,
  enqueueAgentTurn,
  nextQueuedBusinessTurn,
  type AgentTurnBusinessLimits
} from "../services/api/src/edge-agent-turns";

/**
 * Stopping a running reply and per-business limits on the shared agent queue
 * (docs/performance/agent-execution.md), on PostgreSQL through the real Edge pipeline.
 * Formerly the header of the streaming test:
 * a streamed reply is checkpointed to its agent_chat_turns row while the model still answers, a
 * stream served by another isolate (a fresh TurnStreamHub here) relays it with the production
 * queries, another account reads nothing, and the turn's end closes the stream and clears the row.
 * Needs migration 145.
 */

const model = vi.hoisted(() => ({
  /** Resolves the model call once the test has looked at the mid-turn state. */
  release: null as null | (() => void),
  streamed: null as null | (() => void),
  /** False: the model answers at once instead of waiting for `release`. */
  hold: true,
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
          if (model.hold) await new Promise<void>((resolve) => (model.release = resolve));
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
  /** Another isolate: its own worker, which is not running this process's turns. */
  const otherIsolate = () =>
    createEdgeDomainRoutes({ transaction, approvalTransaction: independent });
  return { pool, edge, owner, stranger, businessId, chat, call, independent, otherIsolate };
}

const limits = (overrides: Partial<AgentTurnBusinessLimits> = {}): AgentTurnBusinessLimits => ({
  concurrency: 2,
  backlog: 3,
  exempt: [],
  ...overrides
});

describe.skipIf(!databaseUrl)("Stopping an agent reply on PostgreSQL", () => {
  it("stops a reply while the model answers: nothing is saved and the poll says cancelled", async () => {
    const t = await setup();
    try {
      const streamed = new Promise<void>((resolve) => (model.streamed = resolve));
      const sent = await t.call("/v1/messages", "POST", {
        conversationId: t.chat.id,
        clientMessageId: randomUUID(),
        content: { type: "text", text: "Una sukari?" },
        agent: { businessId: t.businessId, message: "Una sukari?" }
      });
      const accepted = await sent.json();
      const turnId = accepted.processing.turnId as string;
      await streamed;

      // Another account cannot stop it.
      const strangerCancel = await t.edge.routes(
        new Request(`https://grogoni.com/v1/agent-turns/${turnId}/cancel`, {
          method: "POST",
          headers: { cookie: `grogoni_session=${t.stranger.session.id}` }
        }),
        `/v1/agent-turns/${turnId}/cancel`
      );
      expect(strangerCancel?.status).toBe(404);

      const cancelled = await t.call(`/v1/agent-turns/${turnId}/cancel`, "POST");
      expect(cancelled.response.status).toBe(200);
      expect((await cancelled.json()).processing).toMatchObject({
        status: "failed",
        errorCode: "AGENT_TURN_CANCELLED",
        retryable: false
      });
      // The model answers after the stop: its reply must not be saved.
      model.release?.();
      await t.edge.settled();

      const polled = await t.call(`/v1/agent-turns/${turnId}`, "GET");
      expect((await polled.json()).processing.errorCode).toBe("AGENT_TURN_CANCELLED");
      const replies = await t.pool.query(
        "select count(*)::int as n from cp2_conversation_messages where record->>'conversationId' = $1 and record->>'author' = 'agent'",
        [t.chat.id]
      );
      expect(replies.rows[0].n).toBe(0);

      // Stopping again, or after the turn ended, changes nothing.
      const again = await t.call(`/v1/agent-turns/${turnId}/cancel`, "POST");
      expect((await again.json()).processing.errorCode).toBe("AGENT_TURN_CANCELLED");
    } finally {
      model.release?.();
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);

  it("stops a reply running in another isolate: its final commit is fenced out", async () => {
    const t = await setup();
    try {
      const streamed = new Promise<void>((resolve) => (model.streamed = resolve));
      const sent = await t.call("/v1/messages", "POST", {
        conversationId: t.chat.id,
        clientMessageId: randomUUID(),
        content: { type: "text", text: "Nipe bei ya mchele" },
        agent: { businessId: t.businessId, message: "Nipe bei ya mchele" }
      });
      const turnId = (await sent.json()).processing.turnId as string;
      await streamed;
      const elsewhere = await t.otherIsolate();
      const path = `/v1/agent-turns/${turnId}/cancel`;
      const cancelled = await elsewhere.routes(
        new Request(`https://grogoni.com${path}`, {
          method: "POST",
          headers: { cookie: `grogoni_session=${t.owner.session.id}` }
        }),
        path
      );
      expect((await cancelled!.json()).processing.errorCode).toBe("AGENT_TURN_CANCELLED");
      // The running isolate never heard of the cancel; its model answers and it tries to commit.
      model.release?.();
      await t.edge.settled();
      const replies = await t.pool.query(
        "select count(*)::int as n from cp2_conversation_messages where record->>'conversationId' = $1 and record->>'author' = 'agent'",
        [t.chat.id]
      );
      expect(replies.rows[0].n).toBe(0);
      const row = (
        await t.pool.query("select status, error_code from agent_chat_turns where id = $1", [
          turnId
        ])
      ).rows[0];
      expect(row).toEqual({ status: "failed", error_code: "AGENT_TURN_CANCELLED" });
      await elsewhere.settled();
    } finally {
      model.release?.();
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);

  it("answers the finished reply when the stop comes too late", async () => {
    const t = await setup();
    try {
      model.hold = false;
      const sent = await t.call("/v1/messages", "POST", {
        conversationId: t.chat.id,
        clientMessageId: randomUUID(),
        content: { type: "text", text: "Habari, una unga?" },
        agent: { businessId: t.businessId, message: "Habari, una unga?" }
      });
      const turnId = (await sent.json()).processing.turnId as string;
      // The model answers at once; wait for the reply to commit.
      await t.edge.settled();
      const late = await t.call(`/v1/agent-turns/${turnId}/cancel`, "POST");
      const body = await late.json();
      expect(body.processing.status).toBe("completed");
      expect(body.agentMessage).toBeDefined();
    } finally {
      model.hold = true;
      model.release?.();
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);
});

describe.skipIf(!databaseUrl)("Per-business limits on the agent queue on PostgreSQL", () => {
  async function queueTurns(
    t: Awaited<ReturnType<typeof setup>>,
    businessId: string,
    count: number
  ) {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const conversationId = `limits-${randomUUID()}`;
      const turn = await enqueueAgentTurn(t.pool, {
        messageId: `limits-message-${randomUUID()}`,
        conversationId,
        accountId: t.owner.account.id,
        businessId,
        sessionId: null,
        request: {
          conversationId,
          clientMessageId: randomUUID(),
          content: {},
          businessId,
          message: "x"
        },
        streamTurnId: null
      });
      ids.push(turn.id);
    }
    return ids;
  }

  it("runs at most `concurrency` turns of a business at once, even when claims race", async () => {
    const t = await setup();
    try {
      const businessId = `limits-business-${randomUUID()}`;
      const ids = await queueTurns(t, businessId, 6);
      // Six isolates claim six different turns of one business at the same moment.
      const claimed = await Promise.all(
        ids.map((id) => t.independent((db) => claimAgentTurn(db, id, 30_000, limits())))
      );
      expect(claimed.filter((turn) => turn !== null)).toHaveLength(2);
      // Another business is not held back by this one.
      const other = await queueTurns(t, `limits-other-${randomUUID()}`, 1);
      expect(
        await t.independent((db) => claimAgentTurn(db, other[0]!, 30_000, limits()))
      ).not.toBeNull();
      // The oldest waiting turn is the one to start when a slot frees.
      const waiting = ids.filter((_, index) => claimed[index] === null);
      expect(await nextQueuedBusinessTurn(t.pool, businessId)).toBe(waiting[0]);
      // Without limits (the Node API, tests) nothing is capped.
      expect(await t.independent((db) => claimAgentTurn(db, waiting[0]!))).not.toBeNull();
    } finally {
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);

  it("never caps an exempt business", async () => {
    const t = await setup();
    try {
      const businessId = `limits-exempt-${randomUUID()}`;
      const ids = await queueTurns(t, businessId, 4);
      const claimed = await Promise.all(
        ids.map((id) =>
          t.independent((db) => claimAgentTurn(db, id, 30_000, limits({ exempt: [businessId] })))
        )
      );
      expect(claimed.every((turn) => turn !== null)).toBe(true);
      expect(
        await deferTurnOverBusinessBacklog(
          t.pool,
          (await queueTurns(t, businessId, 1))[0]!,
          limits({ exempt: [businessId] })
        )
      ).toBe(false);
    } finally {
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);

  it("defers a turn past the backlog as busy and retryable, leaving earlier turns queued", async () => {
    const t = await setup();
    try {
      const fresh = `limits-backlog-fresh-${randomUUID()}`;
      const kept = await queueTurns(t, fresh, 3);
      expect(await deferTurnOverBusinessBacklog(t.pool, kept[2]!, limits())).toBe(false);
      const fourth = await queueTurns(t, fresh, 1);
      expect(await deferTurnOverBusinessBacklog(t.pool, fourth[0]!, limits())).toBe(true);
      const row = (
        await t.pool.query(
          "select status, error_code, retryable from agent_chat_turns where id = $1",
          [fourth[0]]
        )
      ).rows[0];
      expect(row).toEqual({ status: "failed", error_code: "AGENT_TURNS_BUSY", retryable: true });
    } finally {
      await t.edge.settled();
      await t.pool.end();
    }
  }, 30_000);
});
