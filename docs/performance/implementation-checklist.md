# Low-latency programme: implementation checklist

Status as of 2026-12-01 (branch `ccr-8a8ef298-py8nk3`). Read with the
[architecture audit](architecture-audit.md). A row is **Done** only with code and test evidence.
**Existing** means the capability predates this programme and its evidence is linked.
**Open** means not done. Nothing here was deployed from this session.

Legend: Sec = security status; Dep = deployment status.

## Phase 0: audit and baseline

| Task                                   | Files                                             | Status   | Evidence                                                                                | Sec                         | Dep               |
| -------------------------------------- | ------------------------------------------------- | -------- | --------------------------------------------------------------------------------------- | --------------------------- | ----------------- |
| Trace text and voice lifecycles        | [architecture-audit.md](architecture-audit.md)    | Done     | Code references in the audit                                                            | n/a                         | n/a               |
| Map requested marks to instrumentation | [latency-baseline.md](latency-baseline.md)        | Done     | Mapping table                                                                           | No content logged           | n/a               |
| Queue wait and first text per turn     | `edge-agent-turn-worker.ts`                       | Done     | `tests/turn-stream-relay-postgres.test.ts` log line shows `queueWaitMs`, `firstTextMs`  | No content                  | Not deployed      |
| Client time to first text              | `agent-turn-preview.ts`, both `client-timings.ts` | Done     | Name allowlisted on both sides; existing `tests/client-timings.test.ts` passes          | Duration and random id only | Not deployed      |
| p50/p95/p99 from production            | n/a                                               | **Open** | Needs a day of production `client_timing` and `agent_turn_completed` lines after deploy | n/a                         | Blocked on deploy |

## Phase 1: instant messaging (Existing)

Evidence: [instant-messaging remaining](../audits/instant-messaging-remaining-2026-11-19.md). The
recorded tap-to-bubble time is 20-77 ms. Pending sends are persisted, ordered and resent with the
same `clientMessageId`. Offline, reload and retry are covered by `e2e/instant-messaging-certification.spec.ts`.
Open items stay in that document: acknowledgement from a Kenyan network, the region decision,
snapshot query planning, and physical low-end Android.

## Phase 2: end-to-end streaming

| Task                                           | Files                                                                                         | Status   | Evidence                                                                                                                                                                    |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRouter → adapter → hub streaming           | `openrouter-model-runtime.ts`, `turn-stream.ts`                                               | Existing | `tests/openrouter-streaming.test.ts`                                                                                                                                        |
| **Cross-isolate relay (F1)**                   | `edge-turn-stream.ts`, `turn-stream.ts` checkpoint sink, `edge-agent-turns.ts`, migration 145 | Done     | `tests/turn-stream-relay.test.ts` (16, mutation-checked), `tests/turn-stream-relay-postgres.test.ts` (real pipeline)                                                        |
| **`done` on turn end (F2)**                    | `edge-agent-turn-worker.ts` `finished`, relay terminal status                                 | Done     | Both test files above; a lease handed to another isolate does not end the stream                                                                                            |
| **Heartbeat, no-transform, no buffering (F3)** | `edge-turn-stream.ts`                                                                         | Done     | Heartbeat and header tests                                                                                                                                                  |
| **Client reconnect, replace on resend (F4)**   | `agent-turn-companion.ts`                                                                     | Done     | `tests/agent-turn-companion.test.ts` (3 new)                                                                                                                                |
| Session revocation stops the stream ≤ 5 s      | `edge-turn-stream.ts`                                                                         | Done     | Unit test; `sessionCanReadAccountTurns` checked on PostgreSQL                                                                                                               |
| Cross-account isolation of previews            | `readAgentTurnPreview` scoped by `account_id`                                                 | Done     | Postgres test: another account reads `null`, another session is refused                                                                                                     |
| User stops a reply; model call aborted         | `edge-agent-turn-worker.ts` `cancel`, `cancelAgentTurnForSession`                             | Done     | [agent-execution.md](agent-execution.md); same isolate aborts at once, another within one lease renewal (≤ 10 s). A watcher leaving still does not stop the turn, by design |
| Incremental Markdown rendering                 | n/a                                                                                           | **Open** | The preview bubble re-renders its body per update; not profiled on low-end devices                                                                                          |
| Verified in production                         | n/a                                                                                           | **Open** | Needs migration 145 and an Edge deploy; see the [deployment runbook](deployment-runbook.md)                                                                                 |

## Phase 3: asynchronous execution (Existing)

Durable `agent_chat_turns` with leases, recovery, bounded retries, a deadline, per-conversation
order, idempotency by message, and the fenced final commit:
[Agent turns](../deployment/supabase-edge-api.md#agent-turns), `tests/edge-async-agent-turns.test.ts`
and `services/api/src/edge-agent-turn-lifecycle.test.ts`.
**Done (this programme):** stopping a running reply and per-business limits (concurrency and
backlog), see [agent-execution.md](agent-execution.md); evidence in
`tests/agent-turn-cancel-limits-postgres.test.ts` (6, real Edge pipeline, including a stop served
by another isolate and six racing claims), `tests/agent-reply-stop.test.tsx` (7) and
`tests/agent-turn-async-chat.test.tsx` (a stopped reply is never retried; this test found a bug
where a stop fell through to the local fallback reply). Not deployed.
**Open:** a dead-letter view beyond `failed` rows; limits on the Node API.

## Phase 4: fast-path routing

**Done (this programme):** small talk (greetings, "how are you", thanks, farewells in English,
Kiswahili and Sheng) is offered no tools and no retrieved records: 3,050 against 10,298
characters of model instructions with the default tools. Deterministic, no classification call,
never for confirmation words, digits or mixed requests. See [fast-path.md](fast-path.md);
evidence in `tests/agent-fast-path.test.ts` (33, mutation-checked). Not deployed.
Already existing: the guest intent classifier and the deterministic receipt and inventory
workflows that run before any model.
**Open:** small talk still takes the queue and two locked attempts (snapshot load before and
after the model call). Skipping the first locked attempt for a tool-free turn is the next
measurable saving (about one `load` stage, 165-190 ms recorded) but changes the deferral
mechanism, so it was not done here.

## Phase 5: sessions and context

**Existing:** per-agent sessions, New session, context isolation and auto-title
(`tests/agent-session-*.test.ts`). OpenRouter reports cached prompt tokens (`cachedPromptTokens`).
**Open (not audited in depth):** a context token budget per turn and summarisation of long
conversations.

## Phase 6: shared market model

**Existing:** one model and default agent per deployment, with tenant-scoped context, tools and
permissions; agent and model bindings can be configured per shop (`tests/agent-model-*.test.ts`).
**Done:** fair share per business on the shared queue ([agent-execution.md](agent-execution.md)). **Open:** inference cost quotas per tenant.

## Phase 7: OpenRouter latency

**Existing:** streaming, `providerSort: "latency"`, `reasoningEffort: "low"`, model identity
check, `firstTokenMs` measured, bounded timeouts. A recorded eval: `pnpm eval:openrouter-streaming`
5/5 with a median first preview of 953 ms (2026-11-21). **Open:** a provider health and circuit
breaker for OpenRouter specifically. A live re-run was not done in this session (no key).

## Phase 8: database

**Recorded open item:** snapshot planning (F7). The new relay adds no join to the hot path:
reads use the new `(account_id, stream_turn_id)` index, and writes are throttled.

## Phase 9: voice (Existing, phases 1-8 of the voice programme)

See [voice](../integrations/voice.md) and
[readiness](../implementation/voice-conversation-production-readiness.md). The cross-isolate fix
also reaches voice: spoken replies start from previewed text, so on Edge they now see that text
when the turn runs in another isolate. **Not measured** in this session.

## Phases 10-13

Low-end Android profiling, physical-device runs, a production dashboard and progressive rollout
are **Open**. The existing records are [native-like UX results](native-like-ux-results.md) and
[observability](../observability.md).

## Remaining blockers

1. Applying migration 145 to Neon and deploying the Edge function need production credentials
   and the owner's go-ahead.
2. Production p50/p95/p99 for time to first text need the deploy, then a day of logs.
3. Physical low-end Android and a Kenyan carrier, as already recorded in the instant-messaging audit.
