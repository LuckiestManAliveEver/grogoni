# Low-latency architecture audit (2026-12-01)

Phase 0 of the low-latency programme ([implementation checklist](implementation-checklist.md)).
Audited at commit `b61fee7` on branch `ccr-8a8ef298-py8nk3`, against the code, tests and existing
measurement records. **Confirmed** means verified in code or by a test run in this session.
**Recorded** means taken from an earlier dated measurement in this repository, not re-measured
today. **Unverified** means plausible but not proven.

## What the request assumed versus what exists

The brief assumed a blocking request-response app. Most of the architecture it asks for already
exists and is in production. Rebuilding it would add risk without a measurable gain, so this
programme measures it and fills the gaps it actually has.

| Brief asks for                                        | Already in the repository                                                                                                                                                                                                            | Status                             |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Optimistic send, client message IDs, lifecycle states | Outbox with `clientMessageId` idempotency, persisted pending sends, ordered resend, Web Lock tab ownership ([instant-messaging remaining](../audits/instant-messaging-remaining-2026-11-19.md))                                      | Confirmed, recorded 20-77 ms       |
| Message submission decoupled from agent execution     | `POST /v1/messages` commits the message and an `agent_chat_turns` row and returns; a background worker runs the turn ([Agent turns](../deployment/supabase-edge-api.md#agent-turns))                                                 | Confirmed                          |
| Durable jobs, leases, recovery, bounded retries       | `edge-agent-turns.ts`: 30 s lease renewed every 10 s, two attempts per queueing, hourly recovery, 120 s deadline, per-conversation ordering, 7-day retention                                                                         | Confirmed (lifecycle test)         |
| No model call inside a transaction                    | `edge-model-deferral.ts`: model calls run with no transaction open; the attempt replays recorded results under the locks                                                                                                             | Confirmed (Postgres test)          |
| Idempotent consequential actions                      | One turn per message for life; tool writes commit once in the final fenced transaction; compare-and-set reruns replay, never repeat, model calls                                                                                     | Confirmed                          |
| OpenRouter streaming                                  | `openrouter-model-runtime.ts` streams (`stream: true`) when someone can watch, with an identity check on every chunk; `providerSort: "latency"`, reasoning effort `low`                                                              | Confirmed                          |
| SSE for responses                                     | `GET /v1/ai/turn-stream/:turnId` plus a long-polled `GET /v1/agent-turns/:id?waitMs=10000` for the reply of record                                                                                                                   | Confirmed, **gap below**           |
| Service worker never buffers live streams             | `sw.js` `isNetworkOnlyRequest`: every `/api/` path is network-only                                                                                                                                                                   | Confirmed                          |
| Real-time voice with barge-in and audible errors      | Voice phases 1-8 ([voice](../integrations/voice.md), [readiness](../implementation/voice-conversation-production-readiness.md)): adaptive end of turn, Silero VAD, spoken errors, consequential actions wait for a tap               | Recorded                           |
| Latency instrumentation                               | `Server-Timing` per Edge request, `edge_request_timing`, `message_accepted`, `agent_turn_completed`; client beacons `message.send.accepted_ms`, `message.send.ack_ms`, `agent.turn.reply_ms`, `voice.*` to `POST /v1/client-timings` | Confirmed, **gaps below**          |
| Circuit breakers, bulkheads, retries                  | `packages/resource-control` (bulkhead, circuit breaker, retry)                                                                                                                                                                       | Exists; per-tenant use not audited |
| Tenant-isolated sessions                              | `tests/agent-session-verification.test.ts`, `tests/agent-session-context-isolation.test.ts`                                                                                                                                          | Confirmed by existing tests        |

## Text message lifecycle (production: Vercel PWA → Vercel rewrite → Supabase Edge `us-east-1` → Neon `us-east-2`)

1. Tap: optimistic bubble, composer cleared, outbox entry persisted (`useChatRuntimeState.ts`).
2. The client starts the turn companion (`agent-turn-companion.ts`), which opens
   `GET /v1/ai/turn-stream/:turnId` with a client-chosen turn id.
3. `POST /v1/messages` with `x-grogoni-turn-id` commits the message and the turn row, dispatches
   the worker with `EdgeRuntime.waitUntil` **in the isolate that served the POST**, and returns.
4. The worker claims the turn, calls the model with no transaction open, streaming deltas into
   `turnStreamHub` (in-memory, per isolate), replays the attempt under the locks, and commits the
   reply with the turn's completion.
5. The client long-polls `GET /v1/agent-turns/:id?waitMs=10000`, and the reply of record replaces
   the preview.

## Confirmed findings

| #   | Finding                                                                                                                                                                                                                                                                                                   | Evidence                                                                                                                  | Severity |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------- |
| F1  | **Streaming did not cross isolates.** The model's deltas went only to the hub of the isolate running the turn. A `turn-stream` request that Supabase routed to any other isolate received nothing until the reply of record arrived by long poll. Text streaming in production was therefore best effort. | `turn-stream.ts` ("In-process by design"); [Agent turns](../deployment/supabase-edge-api.md#agent-turns), item 5, said so | High     |
| F2  | **`done` was never published.** `TurnStreamHub.finish` had no caller, so every preview stream stayed open until its 30 s timer.                                                                                                                                                                           | `grep -rn "turnStreamHub.finish"` returned nothing before this change                                                     | Medium   |
| F3  | **No heartbeat or anti-buffering headers on the turn stream.** The inbound hint stream sends `no-transform` and `x-accel-buffering: no`; the turn stream sent only `no-store`.                                                                                                                            | `edge-domain-routes.ts` before; `supabase/functions/api/message-events.ts`                                                | Medium   |
| F4  | **The client never reconnected a preview stream.** Any turn longer than the 30 s window, or any dropped mobile connection, lost its preview for the rest of the turn.                                                                                                                                     | `readTurnStream` in `agent-turn-companion.ts` before this change                                                          | Medium   |
| F5  | **Time to first token was not measured on the client or split out on the server.** `firstTokenMs` existed on the model result but was not in `agent_turn_completed`; queue wait was not logged; there was no client first-text beacon.                                                                    | `edge-agent-turn-worker.ts`, `client-timings.ts` before                                                                   | Medium   |
| F6  | **Acknowledgement is network-bound from Kenya-like links.** Server part 0.30-0.44 s; tap to acknowledgement 2.2-3.4 s on one unstable connection.                                                                                                                                                         | Recorded 2026-11-19 in [instant-messaging remaining](../audits/instant-messaging-remaining-2026-11-19.md)                 | High     |
| F7  | **Snapshot load is dominated by query planning.** About 165-190 ms warm `load`, mostly planning a 154-arm `UNION ALL` on every request.                                                                                                                                                                   | Recorded, same document, section 1                                                                                        | Medium   |

F1-F5 are fixed in this programme's Phase 2 change ([streaming protocol](streaming-protocol.md)).
F6 and F7 are open and need decisions (region, prepared statements through Neon's pooler) that
carry production risk. They are listed as blockers in the checklist.

## Unverified (not claimed)

- How often, in production, the stream and the POST land on different isolates. Supabase does not
  document isolate affinity. The fix makes the answer irrelevant, but no production share was
  measured.
- Provider queue time at OpenRouter: not observable separately from time to first token.
- Low-end Android main-thread cost while streaming: no physical-device run in this session.

## Ruled out

- **Service worker interference:** `/api/` requests are network-only (`sw.js`).
- **Model calls holding locks or transactions:** proven absent by `tests/edge-async-agent-turns.test.ts`.
- **Duplicate turns from retries:** one row per message (`message_id unique`), and resends return the same turn.
- **Per-token database writes:** the new checkpoints are throttled to at most one write per 250 ms per running turn.
