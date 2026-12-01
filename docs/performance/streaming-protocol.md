# Agent reply streaming protocol

How a reply's text reaches the chat while the model is still writing it, on every deployment.
The streamed text is a **preview**. The reply of record always comes from the turn response
(`POST /v1/messages`, then `GET /v1/agent-turns/:id`), is validated server-side, and replaces the
preview. Nothing in the stream can authorize, execute or persist anything.

## Endpoints

| Endpoint                               | Purpose                                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GET /v1/ai/turn-stream/:turnId`       | Server-sent events: the reply text so far, then `done`. `turnId` is the client's `x-grogoni-turn-id`. |
| `GET /v1/agent-turns/:turnId?waitMs=N` | Long poll for the validated reply ([Agent turns](../deployment/supabase-edge-api.md#agent-turns)).    |

## Events (`AgentTurnStreamEvent`, `packages/shared-types`)

| Frame                               | Meaning                                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `data: {"type":"text","text":…}`    | Append `text` to the preview. **The first `text` of a connection replaces the preview** (see Reconnect).    |
| `data: {"type":"reset"}`            | Clear the preview (a model call failed or was retried).                                                     |
| `data: {"type":"device","modelId"}` | An on-device model is generating (local hub only).                                                          |
| `data: {"type":"done"}`             | The turn finished. Stop reading; do not reconnect. The preview stays until the reply of record replaces it. |
| `: connected`, `: heartbeat`        | Comments. A heartbeat is sent after 10 s without other output, so idle proxies keep the stream open.        |

Headers: `content-type: text/event-stream`, `cache-control: no-cache, no-store, no-transform`,
`x-accel-buffering: no`. The service worker never handles `/api/` requests (`sw.js`).

## How the Edge API serves it (`services/api/src/edge-turn-stream.ts`)

A turn runs in the isolate that accepted its message. The stream request may be served by a
different isolate, so the route has two sources:

1. **This isolate's hub** (`inference/turn-stream.ts`) when the turn runs here. Every delta goes
   out immediately, and no row is read.
2. **The turn's row otherwise.** The running isolate's hub copies the reply text so far to
   `agent_chat_turns.preview_text` (migration 145), at most every 250 ms per turn, plus a final
   flush. The stream reads that row every 400 ms (`preview_seq` skips unchanged rows) and ends with
   `done` once the turn is `completed` or `failed`.

Both sources are reduced to "the text so far", and the connection sends only the difference: an
extension becomes one `text` event; anything else becomes `reset` followed by the whole text. A
`pending` row's text is never relayed, because it may be an earlier run's leftover.

Limits: a connection lasts at most 55 s. A turn whose row never appears (its message was never
accepted) ends the stream after 20 s. The session is rechecked every 5 s, as on the inbound hint
stream. If the row cannot be read (for example, migration 145 is not applied), the route falls
back to its own hub only.

**Cost per watched, running turn** (counted from the code, not measured in production):
writer: at most 4 single-row updates per second; reader: 2.5 single-row indexed reads per second
plus one session check every 5 s. A turn nobody watches still writes checkpoints. The writes stop when the turn ends, and a finished
turn's preview is cleared. Only queued turns run by this isolate's worker are checkpointed. The
synchronous routes that stream (`/businesses/:id/runtime/turns`, MCP runtime turns) have no turn
row, so their previews stay within the isolate that serves the request.

## Client (`apps/web/src/inference/agent-turn-companion.ts`)

- Opens the stream before posting the message, so nothing is missed.
- **Reconnect:** a stream that ends without `done`, or drops, is reopened after 1 s, for at most
  6 connections per turn. A refused stream (401, 404) is not reopened. The first `text` of each
  connection replaces the preview, so a resend of the whole text never doubles it.
- Stops when the turn request settles; `withAgentTurnPreview` then removes the preview bubble.
- Measures `agent.turn.first_text_ms` (request start to first previewed text) and sends it with
  the other client timings. It carries a duration and the random `clientMessageId`, never text.

## Server measures

`agent_turn_completed` and `agent_turn_failed` now carry `queueWaitMs` (from the accepting
transaction's start to the worker's claim) and `firstTextMs` (from the claim to the first
streamed text, only when this isolate streamed). Together with `durationMs`, they separate queue,
model start and generation time. None of them contains message content.

## Versioning

The event set is unchanged, so clients built before this change keep working: they append every
`text` and never reconnect, so they never receive a resent whole text. Clients built after it
also work against the Node API's hub, which replays its buffer from the last reset on subscribe.
