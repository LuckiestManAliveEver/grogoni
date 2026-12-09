import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentTurnStreamEvent } from "@grogoni/shared-types";

import type { AgentTurnPreview } from "../services/api/src/edge-agent-turns";
import { edgeTurnStreamResponse, turnStreamHeaders } from "../services/api/src/edge-turn-stream";
import { requestLocalStreamPrefix, TurnStreamHub } from "../services/api/src/inference/turn-stream";

/**
 * Phase 2 of docs/performance/implementation-checklist.md. On the Edge API an agent turn runs in
 * the isolate that accepted its message, and GET /v1/ai/turn-stream/:turnId may be served by
 * another one. Two TurnStreamHub instances stand in for the two isolates; the "row" is what the
 * running isolate's checkpoint sink wrote (agent_chat_turns.preview_text in production).
 */

const account = "acct-1";
const turn = "turn-abcdef12";

/** One worker isolate whose hub checkpoints into a row, as edge-domain-routes.ts wires it. */
function workerIsolate(intervalMs = 0) {
  const row: AgentTurnPreview = { status: "running", text: "", seq: 0 };
  const writes: string[] = [];
  const hub = new TurnStreamHub();
  hub.setCheckpointSink(async ({ accountId, turnId, text }) => {
    // writeAgentTurnPreview only touches that account's running turn.
    if (accountId !== account || turnId !== turn || row.status !== "running") return;
    writes.push(text);
    row.text = text;
    row.seq += 1;
  }, intervalMs);
  return { hub, row, writes };
}

/** Reads SSE frames from a Response as they arrive. */
function reader(response: Response) {
  const events: AgentTurnStreamEvent[] = [];
  const frames: string[] = [];
  let ended = false;
  const done = (async () => {
    const body = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        frames.push(frame);
        if (frame.startsWith("data: ")) events.push(JSON.parse(frame.slice(6)));
        boundary = buffer.indexOf("\n\n");
      }
    }
    ended = true;
  })();
  /** The preview a client builds from these events (agent-turn-companion.ts). */
  const preview = () => {
    let text = "";
    for (const event of events) {
      if (event.type === "text") text += event.text;
      if (event.type === "reset") text = "";
    }
    return text;
  };
  return { events, frames, preview, done, isEnded: () => ended };
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

afterEach(() => {
  vi.useRealTimers();
});

describe("turn stream relay across isolates", () => {
  it("relays a turn running in another isolate from its checkpoints, then ends with done", async () => {
    vi.useFakeTimers();
    const worker = workerIsolate();
    const streamHub = new TurnStreamHub();
    let reads = 0;
    const controller = new AbortController();
    const response = edgeTurnStreamResponse({
      signal: controller.signal,
      accountId: account,
      turnId: turn,
      hub: streamHub,
      readPreview: async () => {
        reads += 1;
        return { ...worker.row };
      },
      sessionValid: async () => true,
      pollMs: 100
    });
    expect(Object.fromEntries(response.headers)).toMatchObject(turnStreamHeaders);
    const client = reader(response);

    worker.hub.publish(account, turn, { type: "text", text: "Habari, " });
    await tick(100);
    expect(client.preview()).toBe("Habari, ");
    worker.hub.publish(account, turn, { type: "text", text: "tuna sukari." });
    await tick(100);
    expect(client.preview()).toBe("Habari, tuna sukari.");
    // An unchanged checkpoint sends nothing new.
    const count = client.events.length;
    await tick(300);
    expect(client.events.length).toBe(count);

    worker.row.status = "completed";
    await tick(100);
    await client.done;
    expect(client.events.at(-1)).toEqual({ type: "done" });
    expect(client.preview()).toBe("Habari, tuna sukari.");
    expect(reads).toBeGreaterThan(0);
  });

  it("sends every delta at once and reads no row when the turn runs in this isolate", async () => {
    vi.useFakeTimers();
    const hub = new TurnStreamHub();
    let reads = 0;
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub,
        readPreview: async () => {
          reads += 1;
          return null;
        },
        sessionValid: async () => true,
        pollMs: 100
      })
    );
    hub.publish(account, turn, { type: "text", text: "One" });
    hub.publish(account, turn, { type: "text", text: " two" });
    await tick(0);
    expect(client.events).toEqual([
      { type: "text", text: "One" },
      { type: "text", text: " two" }
    ]);
    await tick(500);
    expect(reads).toBe(0);
    hub.finish(account, turn);
    await client.done;
    expect(client.events.at(-1)).toEqual({ type: "done" });
  });

  it("replays the whole text to a late or reconnecting subscriber, and resets on a rewrite", async () => {
    vi.useFakeTimers();
    const worker = workerIsolate();
    worker.hub.publish(account, turn, { type: "text", text: "Already said" });
    const open = () =>
      reader(
        edgeTurnStreamResponse({
          signal: new AbortController().signal,
          accountId: account,
          turnId: turn,
          hub: new TurnStreamHub(),
          readPreview: async () => ({ ...worker.row }),
          sessionValid: async () => true,
          pollMs: 100
        })
      );
    const late = open();
    await tick(100);
    expect(late.events).toEqual([{ type: "text", text: "Already said" }]);

    // The model call failed and was retried: the preview was reset and says something else.
    worker.hub.publish(account, turn, { type: "reset" });
    worker.hub.publish(account, turn, { type: "text", text: "Retried" });
    await tick(100);
    expect(late.events.slice(1)).toEqual([{ type: "reset" }, { type: "text", text: "Retried" }]);
    const again = open();
    await tick(100);
    expect(again.events).toEqual([{ type: "text", text: "Retried" }]);
  });

  it("never relays a pending row's leftover text from an earlier run", async () => {
    vi.useFakeTimers();
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub: new TurnStreamHub(),
        readPreview: async () => ({ status: "pending", text: "stale words", seq: 4 }),
        sessionValid: async () => true,
        pollMs: 100
      })
    );
    await tick(1_000);
    expect(client.events).toEqual([]);
  });

  it("stops within the reauthorization interval once the session ends", async () => {
    vi.useFakeTimers();
    let valid = true;
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub: new TurnStreamHub(),
        readPreview: async () => ({ status: "running", text: "secret", seq: 1 }),
        sessionValid: async () => valid,
        pollMs: 100,
        reauthorizeEveryMs: 1_000
      })
    );
    await tick(100);
    expect(client.preview()).toBe("secret");
    valid = false;
    await tick(1_100);
    await client.done;
    expect(client.events.some((event) => event.type === "done")).toBe(false);
  });

  it("ends without done after its duration so the client reconnects, with heartbeats meanwhile", async () => {
    vi.useFakeTimers();
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub: new TurnStreamHub(),
        readPreview: async () => ({ status: "running", text: "", seq: 0 }),
        sessionValid: async () => true,
        pollMs: 100,
        heartbeatMs: 1_000,
        durationMs: 3_000
      })
    );
    await tick(3_200);
    await client.done;
    expect(client.frames.filter((frame) => frame === ": heartbeat").length).toBeGreaterThanOrEqual(
      2
    );
    expect(client.events.some((event) => event.type === "done")).toBe(false);
  });

  it("gives up on a turn whose message was never accepted", async () => {
    vi.useFakeTimers();
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub: new TurnStreamHub(),
        readPreview: async () => null,
        sessionValid: async () => true,
        pollMs: 100,
        missingRowMs: 1_000
      })
    );
    await tick(1_200);
    await client.done;
    expect(client.isEnded()).toBe(true);
  });

  it("keeps serving this isolate's hub when the row cannot be read (migration 145 not applied)", async () => {
    vi.useFakeTimers();
    const hub = new TurnStreamHub();
    const client = reader(
      edgeTurnStreamResponse({
        signal: new AbortController().signal,
        accountId: account,
        turnId: turn,
        hub,
        readPreview: async () => {
          throw Object.assign(new Error('column "preview_text" does not exist'), {
            code: "42703"
          });
        },
        sessionValid: async () => true,
        pollMs: 100
      })
    );
    await tick(300);
    expect(client.isEnded()).toBe(false);
    hub.publish(account, turn, { type: "text", text: "Still here" });
    await tick(0);
    expect(client.preview()).toBe("Still here");
  });

  it("stops promptly when the client disconnects", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let reads = 0;
    const client = reader(
      edgeTurnStreamResponse({
        signal: controller.signal,
        accountId: account,
        turnId: turn,
        hub: new TurnStreamHub(),
        readPreview: async () => {
          reads += 1;
          return { status: "running", text: "", seq: 0 };
        },
        sessionValid: async () => true,
        pollMs: 100
      })
    );
    await tick(250);
    controller.abort();
    await client.done;
    const after = reads;
    await tick(1_000);
    expect(reads).toBe(after);
  });
});

describe("turn stream hub checkpoints", () => {
  it("writes at most once per interval per turn, always with the latest text", async () => {
    vi.useFakeTimers();
    const worker = workerIsolate(250);
    worker.hub.publish(account, turn, { type: "text", text: "a" });
    for (const piece of ["b", "c", "d", "e"]) {
      await tick(50);
      worker.hub.publish(account, turn, { type: "text", text: piece });
    }
    await tick(300);
    // The first delta goes at once; the next four collapse into one write 250 ms later.
    expect(worker.writes).toEqual(["a", "abcde"]);
  });

  it("flushes the final text immediately when the turn finishes", async () => {
    vi.useFakeTimers();
    const worker = workerIsolate(10_000);
    worker.hub.publish(account, turn, { type: "text", text: "Hello" });
    worker.hub.publish(account, turn, { type: "text", text: " world" });
    expect(worker.writes).toEqual(["Hello"]);
    worker.hub.finish(account, turn);
    expect(worker.writes).toEqual(["Hello", "Hello world"]);
  });

  it("records when this process published the first reply text, and nothing for watchers", () => {
    let clock = 1_000;
    const hub = new TurnStreamHub(() => clock);
    hub.subscribe(account, turn, () => {});
    expect(hub.snapshot(account, turn)).toMatchObject({ published: false, firstTextAt: null });
    clock = 1_450;
    hub.publish(account, turn, { type: "text", text: "x" });
    clock = 1_900;
    hub.publish(account, turn, { type: "text", text: "y" });
    expect(hub.snapshot(account, turn)).toMatchObject({
      published: true,
      text: "xy",
      firstTextAt: 1_450
    });
    expect(hub.snapshot("another-account", turn)).toBeNull();
  });

  it("writes nothing without a sink (the Node API)", async () => {
    vi.useFakeTimers();
    const hub = new TurnStreamHub();
    const sink = vi.fn(async () => {});
    hub.setCheckpointSink(sink);
    hub.setCheckpointSink(null);
    hub.publish(account, turn, { type: "text", text: "a" });
    await tick(1_000);
    expect(sink).not.toHaveBeenCalled();
  });

  it("never checkpoints a request-local stream (a voice call's daemon reply)", async () => {
    vi.useFakeTimers();
    const hub = new TurnStreamHub();
    const sink = vi.fn(async () => {});
    hub.setCheckpointSink(sink);
    const local = `${requestLocalStreamPrefix}daemon`;
    const received: AgentTurnStreamEvent[] = [];
    hub.subscribe(local, turn, (event) => received.push(event));
    hub.publish(local, turn, { type: "text", text: "Sawa." });
    hub.finish(local, turn);
    await tick(1_000);
    expect(sink).not.toHaveBeenCalled();
    expect(received).toEqual([{ type: "text", text: "Sawa." }, { type: "done" }]);
  });
});

describe("agent turn worker preview hooks", () => {
  const leaseToken = "11111111-1111-4111-8111-111111111111";
  const claimed = (createdAt: Date) => ({
    id: "22222222-2222-4222-8222-222222222222",
    message_id: "m1",
    conversation_id: "c1",
    account_id: account,
    business_id: "b1",
    session_id: null,
    request: {
      conversationId: "c1",
      clientMessageId: "cm1",
      content: {},
      businessId: "b1",
      message: "hi"
    },
    stream_turn_id: turn,
    status: "running",
    attempts: 1,
    max_attempts: 2,
    lease_token: leaseToken,
    lease_until: new Date(Date.now() + 30_000),
    result: null,
    error_code: null,
    retryable: null,
    created_at: createdAt,
    updated_at: createdAt
  });

  async function runOnce(attempt: () => Promise<void>) {
    const { createAgentTurnWorker } = await import("../services/api/src/edge-agent-turn-worker");
    const calls: string[] = [];
    const reports: Record<string, unknown>[] = [];
    const worker = createAgentTurnWorker({
      read: async () => null as never,
      queue: async (work) =>
        work({
          query: async (sql: string) =>
            (sql.includes("set status = 'running'")
              ? { rows: [claimed(new Date(Date.now() - 250))], rowCount: 1 }
              : { rows: [], rowCount: sql.includes("set status = 'failed'") ? 1 : 0 }) as never
        }),
      attempt,
      newLedger: () =>
        ({
          pending: null,
          liveCalls: 1,
          replayed: 0,
          mismatched: 0,
          callLive: async () => {}
        }) as never,
      report: (event) => reports.push(event),
      started: (record) => calls.push(`started:${record.streamTurnId}`),
      finished: (record, handedOver) => calls.push(`finished:${record.streamTurnId}:${handedOver}`),
      firstTextAt: () => Date.now()
    });
    worker.dispatch("22222222-2222-4222-8222-222222222222");
    await worker.settled();
    return { calls, reports };
  }

  it("marks the run started and finished, and logs queue wait and first text", async () => {
    const { calls, reports } = await runOnce(async () => {});
    expect(calls).toEqual([`started:${turn}`, `finished:${turn}:false`]);
    const completed = reports.find((event) => event.event === "agent_turn_completed")!;
    expect(completed.queueWaitMs).toBeGreaterThanOrEqual(200);
    expect(typeof completed.firstTextMs).toBe("number");
    // Never message content.
    expect(JSON.stringify(completed)).not.toContain("hi");
  });

  it("reports a lease taken by another isolate as handed over, so its stream is not ended", async () => {
    const { AgentTurnLeaseLostError } = await import("../services/api/src/edge-agent-turns");
    const { calls, reports } = await runOnce(async () => {
      throw new AgentTurnLeaseLostError();
    });
    expect(calls).toEqual([`started:${turn}`, `finished:${turn}:true`]);
    expect(reports.map((event) => event.event)).toContain("agent_turn_lease_lost");
  });

  it("ends the stream of a failed run", async () => {
    const { calls, reports } = await runOnce(async () => {
      throw new Error("model unavailable");
    });
    expect(calls).toEqual([`started:${turn}`, `finished:${turn}:false`]);
    expect(reports.find((event) => event.event === "agent_turn_failed")).toMatchObject({
      queueWaitMs: expect.any(Number)
    });
  });
});
