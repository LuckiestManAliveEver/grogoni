# Agent execution: stopping a reply and per-business limits

Phase 3 additions of the [low-latency programme](implementation-checklist.md). The queue itself
(leases, recovery, ordering, the fenced final commit) is described under
[Agent turns](../deployment/supabase-edge-api.md#agent-turns).

## Stopping a running reply

`POST /v1/agent-turns/:turnId/cancel`, session cookie. It answers in the same shape as
`GET /v1/agent-turns/:turnId`.

| Turn state when the stop arrives | Result                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| Pending or running               | `failed`, `AGENT_TURN_CANCELLED`, `retryable: false`. No reply is ever saved for it. |
| Already finished                 | The finished turn, unchanged: a reply that beat the stop arrives as usual.           |
| Another account's turn           | 404, and nothing changes.                                                            |

How it stops, in `cancelAgentTurnForSession` (`edge-agent-turns.ts`): the row is failed and its
lease cleared in one update.

- **Same isolate as the run:** the worker aborts its model call at once.
- **Any other isolate:** the run's next lease renewal fails (within 10 s) and it aborts. Its
  final commit, which saves the reply together with the turn's completion and is fenced by the
  lease and `status = 'running'`, matches nothing, so the reply is rolled back. The worker then
  reads the row, sees the cancel, and logs `agent_turn_cancelled` rather than
  `agent_turn_lease_lost`.
- **Preview streams** end with `done` when the turn finishes, wherever they are served.

Work the run had already committed on its own before the stop stays committed. For example,
an approved inventory change that commits independently is neither undone nor repeated.
Stopping never creates a transaction; it only prevents the reply.

**Node API:** queued turns never run after a stop. A Node run saves its reply before it completes
the turn, so a reply already being written may still appear. The turn is recorded as cancelled
either way. Production runs on the Edge API.

**In the app:** a **Stop reply** button shows under "Working on a reply…" while this page waits
on that reply (`StopReplyButton.tsx`). After a stop, "You stopped this reply." stays under the
message. A stopped reply is never queued for the outbox's retry and gets no local fallback
answer. If the stop cannot reach the server, the button says so and the reply keeps running.

## Per-business limits

The queue is shared by every shop, so one busy shop must not take every worker. Two limits apply
on the Edge API (`agentTurnBusinessLimitsFromEnvironment`):

| Variable                          | Default | Effect                                                                                                                                                                                       |
| --------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENT_TURN_BUSINESS_CONCURRENCY` | 4       | Most turns of one business **running** at once. Further turns stay queued, in order, and start as soon as one of that business's runs ends (`nextQueuedBusinessTurn`).                       |
| `AGENT_TURN_BUSINESS_BACKLOG`     | 40      | Most **unfinished** turns of one business. A newly queued turn past it is deferred as `AGENT_TURNS_BUSY`, retryable. The message stays saved and the app's outbox asks again on its backoff. |

- **Concurrency** is enforced in `claimAgentTurn`. Claims of one business are serialized by a
  transaction advisory lock (`agent-turns:business:<id>`), so isolates claiming at the same
  moment cannot both take the last slot. `tests/agent-turn-cancel-limits-postgres.test.ts` fires
  six simultaneous claims at a limit of two: exactly two succeed. The test fails 3 out of 3 runs
  with the lock removed.
- **Exempt:** the platform's own marketplace shop (Jane's Shop) serves every buyer and is never
  capped.
- **Node API:** no limits (its claims run on an autocommit pool, where the lock could not span
  the claim).
- **Messaging never waits on a limit:** the message is always saved and acknowledged first.

A turn waiting for a slot is still subject to the existing recovery. One unclaimed for 10 minutes
is failed by the hourly sweep as retryable, which is the backpressure for a shop whose queue
cannot drain.
