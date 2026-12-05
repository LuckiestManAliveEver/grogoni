# Post-implementation performance (2026-12-04)

**Production before/after comparison: not available.** Nothing was deployed in this session, and
production was unreachable from the container. What follows is what was verified locally, and the
effect expected from the code, labelled as such.

## Verified in this session (local, not user-facing)

| Check                                                | Result                                                                                                  | Where                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Lost claim answer recovered with the same id         | Same task and lease returned; attempts unchanged; other users get nothing                               | `edge-lane.test.ts`, `task-store.test.ts` on PostgreSQL 16 |
| Browser retries an ambiguous claim failure           | 546 -> retry with the same id -> runs; 4xx not retried; gives up after 2 retries                        | `tests/daemon-browser-lane.test.ts`                        |
| Delivered tasks no longer re-read                    | Old code: 2 reads per wake for finished tasks; new: 0 after delivery                                    | `tests/daemon-chat-recovery.test.tsx` (fails on old code)  |
| Gateway in workerd (wrangler dev 4.171), mock origin | Forwarding, cache MISS then HIT with one origin call, SSE 1.5 s gap preserved, 403 for a foreign origin | manual run                                                 |
| Gateway overhead, workerd on localhost, 50 runs      | headers p50 4.5 ms (direct 0.6 ms) for a forwarded route; 3.3 ms for a cache hit                        | `pnpm bench:edge` against the mock                         |

The local overhead figure shows the gateway adds little processing. It says nothing about network
time, which is what a Kenyan user experiences.

## Expected effect (to be measured after deployment)

| Measure                                                            | Expected change                                                                                | Why                                                | Confirm with                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| Voice/chat: task created -> run starts, worst case                 | 60-82 s tail replaced by about 0.5-2.5 s plus one request                                      | Claim recovery instead of waiting out a 60 s lease | `measure:voice-turns`, `browser_claim_recovered`   |
| 546 worker-limit answers                                           | Fewer                                                                                          | Hundreds of redundant task reads removed per call  | Supabase logs, status 546 count                    |
| Repeat marketplace reads in a browser                              | Served from the browser cache for 60 s (ads) or 5 min (agent descriptor)                       | `Cache-Control` no longer overwritten              | Network panel: "from disk/memory cache"            |
| Public reads through the gateway (if deployed)                     | Cache hits answered at the nearest Cloudflare location, no ocean crossing                      | Edge cache                                         | `pnpm bench:edge` with `x-grogoni-edge-cache: HIT` |
| TLS setup on a new connection (if deployed with DNS on Cloudflare) | Shorter: handshake with the nearest location                                                   | Edge termination                                   | `bench:edge` cold vs warm                          |
| Dynamic API requests through the gateway                           | About unchanged (one extra hop inside Cloudflare's network; the origin and Neon are unchanged) | Business logic stays at the origin                 | `bench:edge` server vs network split               |

## Targets (Phase 14)

Not yet measurable against production. The targets most likely already met, from recorded data:
local message display under 100 ms (recorded 20-77 ms) and time to first model token under 3 s for
Luna (recorded 953 ms median). Edge acknowledgement under 300 ms is **not** achievable while the
acknowledgement means durable persistence in Neon in Ohio: the PWA's optimistic bubble already
covers display. Treat that target as met only for the local state, not for server receipt.
