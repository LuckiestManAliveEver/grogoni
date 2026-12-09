import { AsyncLocalStorage } from "node:async_hooks";

import type { AgentTurnStreamEvent } from "@grogoni/shared-types";
import { createRuntimeReplyTextStream } from "@grogoni/tool-core";

/**
 * Per-turn reply streaming without touching the turn pipeline. A client that wants to watch a turn
 * sends `x-grogoni-turn-id` on the turn request (POST /v1/messages or /businesses/:id/runtime/turns);
 * app.ts runs the whole request inside `turnContext`, so any model adapter deep in the pipeline
 * can find the turn id with `currentTurnId()` and publish reply text to the hub. The client reads
 * it from GET /v1/ai/turn-stream/:turnId (server-sent events). The final, validated reply still
 * arrives in the turn response - the stream is a preview and is never persisted.
 *
 * Streams are keyed by (account, turn id), so one account can never read another's turn.
 * In-process by design, like the owner-node broker: the API runs as one authoritative writer.
 *
 * On the Edge API a turn runs in whichever isolate accepted its message, and the client's stream
 * request can land on another one. There a checkpoint sink (setCheckpointSink) copies each turn's
 * reply text so far to its agent_chat_turns row, at most every `intervalMs`, and the stream route
 * relays it from there (edge-turn-stream.ts, docs/performance/streaming-protocol.md).
 */
export const turnContext = new AsyncLocalStorage<{ turnId: string }>();

/**
 * Accounts under this prefix name streams read only by the request that runs the turn (a voice
 * call's daemon reply, streamed back on POST /v1/daemon/tasks). No other process reads them, so
 * they are never checkpointed to a turn row.
 */
export const requestLocalStreamPrefix = "request-local:";

export function currentTurnId(): string | undefined {
  return turnContext.getStore()?.turnId;
}

export function isValidTurnId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,100}$/u.test(value);
}

type Listener = (event: AgentTurnStreamEvent) => void;

interface Channel {
  listeners: Set<Listener>;
  buffer: AgentTurnStreamEvent[];
  bufferedChars: number;
  done: boolean;
  expiresAt: number;
  /** Whether anything was ever published here, i.e. the turn runs in this process. */
  published: boolean;
  /** Reply text since the last reset (capped like the buffer). */
  text: string;
  firstTextAt: number | null;
  checkpoint: { dirty: boolean; lastAt: number; timer: ReturnType<typeof setTimeout> | null };
}

/** Where a turn's reply text so far is copied for other processes (the Edge API's turn row). */
export type TurnCheckpointSink = (input: {
  accountId: string;
  turnId: string;
  text: string;
}) => Promise<void>;

const bufferCharLimit = 64_000;
const channelTtlMs = 5 * 60_000;
/** Default spacing of checkpoint writes for one turn: a few short updates per second at most. */
export const turnCheckpointIntervalMs = 250;

export class TurnStreamHub {
  private readonly channels = new Map<string, Channel>();
  private sink: { write: TurnCheckpointSink; intervalMs: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Copies reply text to `write`, throttled per turn; null stops it. Failures are ignored. */
  setCheckpointSink(write: TurnCheckpointSink | null, intervalMs = turnCheckpointIntervalMs): void {
    this.sink = write === null ? null : { write, intervalMs };
  }

  /** What this process knows about a turn's reply, without creating a channel for it. */
  snapshot(
    accountId: string,
    turnId: string
  ): { published: boolean; text: string; done: boolean; firstTextAt: number | null } | null {
    const channel = this.channels.get(`${accountId}:${turnId}`);
    if (channel === undefined) return null;
    return {
      published: channel.published,
      text: channel.text,
      done: channel.done,
      firstTextAt: channel.firstTextAt
    };
  }

  publish(accountId: string, turnId: string, event: AgentTurnStreamEvent): void {
    const channel = this.channel(accountId, turnId);
    if (channel.done) return;
    channel.published = true;
    if (event.type === "done") channel.done = true;
    if (event.type === "reset") {
      channel.buffer = [];
      channel.bufferedChars = 0;
      channel.text = "";
    }
    if (event.type === "text") {
      channel.firstTextAt ??= this.now();
      if (channel.text.length + event.text.length <= bufferCharLimit) channel.text += event.text;
    }
    if (event.type === "text" || event.type === "reset" || event.type === "done")
      this.scheduleCheckpoint(accountId, turnId, channel, event.type === "done");
    // Buffer for a subscriber that connects slightly after the turn started.
    const size = event.type === "text" ? event.text.length : 0;
    if (channel.bufferedChars + size <= bufferCharLimit) {
      channel.buffer.push(event);
      channel.bufferedChars += size;
    }
    for (const listener of channel.listeners) listener(event);
    this.sweep();
  }

  subscribe(accountId: string, turnId: string, listener: Listener): () => void {
    const channel = this.channel(accountId, turnId);
    for (const event of channel.buffer) listener(event);
    channel.listeners.add(listener);
    return () => {
      channel.listeners.delete(listener);
    };
  }

  /** A publisher that turns raw model text into reply-text events for one turn. */
  replyPublisher(accountId: string | undefined, turnId: string | undefined) {
    if (accountId === undefined || turnId === undefined) return null;
    let extractor = createRuntimeReplyTextStream();
    return {
      raw: (chunk: string) => {
        const text = extractor.push(chunk);
        if (text !== "") this.publish(accountId, turnId, { type: "text", text });
      },
      reset: () => {
        extractor = createRuntimeReplyTextStream();
        this.publish(accountId, turnId, { type: "reset" });
      },
      event: (event: AgentTurnStreamEvent) => this.publish(accountId, turnId, event)
    };
  }

  finish(accountId: string, turnId: string): void {
    this.publish(accountId, turnId, { type: "done" });
  }

  private scheduleCheckpoint(
    accountId: string,
    turnId: string,
    channel: Channel,
    final: boolean
  ): void {
    const sink = this.sink;
    if (sink === null || accountId.startsWith(requestLocalStreamPrefix)) return;
    const state = channel.checkpoint;
    if (!final) state.dirty = true;
    const flush = () => {
      state.timer = null;
      if (!state.dirty) return;
      state.dirty = false;
      state.lastAt = this.now();
      void sink.write({ accountId, turnId, text: channel.text }).catch(() => {
        // A checkpoint is a preview for another process; the reply of record is unaffected.
      });
    };
    if (final) {
      if (state.timer !== null) clearTimeout(state.timer);
      flush();
      return;
    }
    if (state.timer !== null) return;
    const wait = Math.max(0, state.lastAt + sink.intervalMs - this.now());
    if (wait === 0) flush();
    else {
      state.timer = setTimeout(flush, wait);
      (state.timer as { unref?: () => void }).unref?.();
    }
  }

  private channel(accountId: string, turnId: string): Channel {
    const key = `${accountId}:${turnId}`;
    let channel = this.channels.get(key);
    if (channel === undefined) {
      channel = {
        listeners: new Set(),
        buffer: [],
        bufferedChars: 0,
        done: false,
        expiresAt: this.now() + channelTtlMs,
        published: false,
        text: "",
        firstTextAt: null,
        checkpoint: { dirty: false, lastAt: 0, timer: null }
      };
      this.channels.set(key, channel);
    }
    return channel;
  }

  private sweep(): void {
    const now = this.now();
    for (const [key, channel] of this.channels) {
      if (channel.expiresAt < now && channel.listeners.size === 0) this.channels.delete(key);
    }
  }
}

export const turnStreamHub = new TurnStreamHub();
