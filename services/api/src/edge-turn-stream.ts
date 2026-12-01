import type { AgentTurnStreamEvent } from "@grogoni/shared-types";

import type { AgentTurnPreview } from "./edge-agent-turns.js";
import type { TurnStreamHub } from "./inference/turn-stream.js";

/**
 * GET /v1/ai/turn-stream/:turnId on the Edge API (docs/performance/streaming-protocol.md).
 *
 * A turn runs in the isolate that accepted its message; this request may be served by another.
 * The stream therefore has two sources and sends whichever knows the reply:
 *
 * - this isolate's hub, when the turn runs here (immediate, every delta);
 * - otherwise the turn's row, which the running isolate checkpoints a few times a second
 *   (turn-stream.ts setCheckpointSink, migration 145), read every `pollMs`.
 *
 * Both are reduced to "the reply text so far" and sent as a diff against what this connection
 * already sent: an extension goes out as one `text` event, anything else as `reset` plus the
 * whole text. A new connection starts from nothing, so a client that reconnects receives the
 * whole text again as its first `text` event and replaces its preview with it.
 *
 * The stream ends with `done` once the turn finished (the reply of record comes from the turn
 * poll, never from here), or without it after `durationMs`, when the client reconnects. Comment
 * frames keep idle proxies from closing it. Nothing is written; each read is one short query.
 */
export interface TurnStreamRelayOptions {
  signal: AbortSignal;
  accountId: string;
  turnId: string;
  hub: TurnStreamHub;
  /** The turn's row for this account (readAgentTurnPreview); null until its message is saved. */
  readPreview: () => Promise<AgentTurnPreview | null>;
  /** Whether the session may still read this account's turns. */
  sessionValid: () => Promise<boolean>;
  durationMs?: number;
  pollMs?: number;
  reauthorizeEveryMs?: number;
  heartbeatMs?: number;
  /** A turn whose row never appears (its message was never accepted) ends the stream. */
  missingRowMs?: number;
  now?: () => number;
}

export const turnStreamDefaults = {
  durationMs: 55_000,
  pollMs: 400,
  reauthorizeEveryMs: 5_000,
  heartbeatMs: 10_000,
  missingRowMs: 20_000
} as const;

export const turnStreamHeaders = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache, no-store, no-transform",
  "x-accel-buffering": "no"
} as const;

export function edgeTurnStreamResponse(options: TurnStreamRelayOptions): Response {
  const now = options.now ?? Date.now;
  const durationMs = options.durationMs ?? turnStreamDefaults.durationMs;
  const pollMs = options.pollMs ?? turnStreamDefaults.pollMs;
  const reauthorizeEveryMs = options.reauthorizeEveryMs ?? turnStreamDefaults.reauthorizeEveryMs;
  const heartbeatMs = options.heartbeatMs ?? turnStreamDefaults.heartbeatMs;
  const missingRowMs = options.missingRowMs ?? turnStreamDefaults.missingRowMs;
  const { accountId, turnId, hub } = options;
  const encoder = new TextEncoder();

  let closed = false;
  let unsubscribe = () => {};
  let wake: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  let sent = "";
  let lastWriteAt = now();

  const write = (frame: string) => {
    if (closed || controllerRef === null) return;
    try {
      controllerRef.enqueue(encoder.encode(frame));
      lastWriteAt = now();
    } catch {
      close();
    }
  };
  const send = (event: AgentTurnStreamEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
  /** Brings this connection to `target`, the reply text so far. */
  const sync = (target: string) => {
    if (target === sent) return;
    if (target.startsWith(sent)) send({ type: "text", text: target.slice(sent.length) });
    else {
      send({ type: "reset" });
      if (target !== "") send({ type: "text", text: target });
    }
    sent = target;
  };
  const close = () => {
    if (closed) return;
    closed = true;
    unsubscribe();
    if (timer) clearTimeout(timer);
    wake?.();
    options.signal.removeEventListener("abort", close);
    try {
      controllerRef?.close();
    } catch {
      // The reader already cancelled.
    }
  };
  const finish = () => {
    send({ type: "done" });
    close();
  };
  const local = () => hub.snapshot(accountId, turnId);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      write(": connected\n\n");
      options.signal.addEventListener("abort", close, { once: true });
      unsubscribe = hub.subscribe(accountId, turnId, (event) => {
        if (closed) return;
        if (event.type === "device") send(event);
        else if (event.type === "done") finish();
        else sync(local()?.text ?? "");
      });
      if (closed) unsubscribe();
      void relay();
    },
    cancel() {
      close();
    }
  });

  async function relay(): Promise<void> {
    const opened = now();
    let authorizedAt = opened;
    let lastSeq = -1;
    let database = true;
    try {
      while (!closed && now() - opened < durationMs) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(resolve, pollMs);
        });
        wake = undefined;
        if (closed) return;
        if (now() - authorizedAt >= reauthorizeEveryMs) {
          if (!(await options.sessionValid())) return;
          authorizedAt = now();
        }
        // The turn runs here: the hub already sent every delta.
        if (database && local()?.published !== true) {
          let preview: AgentTurnPreview | null;
          try {
            preview = await options.readPreview();
          } catch {
            // No row access (e.g. before migration 145): keep only this isolate's hub.
            database = false;
            preview = null;
          }
          if (closed) return;
          if (database && preview === null && now() - opened >= missingRowMs) return;
          if (preview !== null) {
            if (preview.status === "completed" || preview.status === "failed") {
              finish();
              return;
            }
            // A pending row may hold an earlier run's text; only a running one is current.
            if (preview.status === "running" && preview.seq !== lastSeq) {
              lastSeq = preview.seq;
              sync(preview.text);
            }
          }
        }
        if (now() - lastWriteAt >= heartbeatMs) write(": heartbeat\n\n");
      }
    } catch {
      // A failed session check or read ends the stream; the client's turn poll is unaffected.
    } finally {
      close();
    }
  }

  return new Response(stream, { headers: turnStreamHeaders });
}
