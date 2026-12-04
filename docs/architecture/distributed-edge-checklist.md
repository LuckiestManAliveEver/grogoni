# Distributed edge checklist (2026-12-04)

Legend: **Done** = implemented and tested in this session. **Exists** = already in production
before this programme. **Blocked** = needs an external action named in the row. **Not done** =
deliberately not built, with the reason. No production deployment was made, so no item is marked
verified in production.

## Phases

| Phase | Item                                                      | State            | Evidence / blocker                                                                                                                                                                                     |
| ----- | --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0     | Repository and infrastructure audit                       | Done             | [audit](distributed-edge-audit.md), [routing](current-request-routing.md), [compatibility](edge-compatibility-matrix.md)                                                                               |
| 1     | Correlation ids end to end                                | Done             | `3f5a8a7`; turn/message ids already existed                                                                                                                                                            |
| 1     | Stage timings, Server-Timing                              | Exists           | `edge-request-timing.ts`, client beacons                                                                                                                                                               |
| 1     | Reproducible benchmark                                    | Done             | `pnpm bench:edge`; validated locally                                                                                                                                                                   |
| 1     | 30-90 s delay root cause                                  | Done             | Lost claim answers + redundant polling; fixed in `f43a366`                                                                                                                                             |
| 1     | Fresh production p50/p95/p99                              | Blocked          | Run `pnpm bench:edge` and the log queries from Kenya ([baseline](../performance/baseline.md))                                                                                                          |
| 2     | Edge gateway                                              | Done             | `services/edge-gateway`, 29 tests, run under workerd                                                                                                                                                   |
| 2     | Gateway deployed                                          | Blocked          | DNS on Cloudflare: route `grogoni.com/api/*` with a canary at `/api-edge/*` configured. Needs a proxied record, plan or fail-open, and a deploy token ([deployment](../deployment/edge-deployment.md)) |
| 3     | Hyperdrive                                                | Not done         | Not applicable: no Worker queries Neon ([matrix](edge-compatibility-matrix.md))                                                                                                                        |
| 3     | Authoritative/cached/transactional paths                  | Done (gateway)   | Route data classes; nothing authoritative is cached or retried                                                                                                                                         |
| 3     | Query optimization (F7 planning)                          | Not done         | Needs prepared-statement tests through Neon's pooler against production-sized data                                                                                                                     |
| 4     | Edge token verification                                   | Not done         | Supabase Auth is not used; opaque sessions; changing that needs approval ([security](../security/distributed-edge-security.md))                                                                        |
| 5     | Public edge cache                                         | Done             | Gateway; origin header fix `3f5a8a7`                                                                                                                                                                   |
| 5     | Private context cache                                     | Not done         | Reasons in [cache policy](cache-consistency-policy.md)                                                                                                                                                 |
| 5     | Offline outbox, drafts, IndexedDB                         | Exists           | `outbox-storage.ts`, `sync/indexeddb-repository.ts`                                                                                                                                                    |
| 6     | Optimistic UI, idempotent send, states                    | Exists           | architecture-audit.md                                                                                                                                                                                  |
| 6     | Durable Objects / Queues                                  | Not done         | Existing Neon-backed turns already durable; no measured benefit                                                                                                                                        |
| 7     | Agent streaming, cancellation, per-business limits        | Exists           | streaming-protocol.md, agent-execution.md                                                                                                                                                              |
| 7     | Dispatch stall fix                                        | Done             | `f43a366`                                                                                                                                                                                              |
| 8     | Delegation, revalidation before execution, fenced commits | Exists           | assistant-permissions.md, durable-runtime-approvals.md                                                                                                                                                 |
| 8     | No duplicate financial writes via edge                    | Done             | Gateway never retries writes                                                                                                                                                                           |
| 9     | Marketplace public data at the edge                       | Done (gateway)   | Ads, agent descriptor, media; the 10-per-12-hours ad rule untouched (`marketplace-ads.ts`)                                                                                                             |
| 10    | Voice                                                     | Exists + partial | Lead speech split (2026-12-03); dispatch stall fix helps every first turn; no new voice infrastructure                                                                                                 |
| 11    | Workload-aware routing                                    | Done             | [routing policy](edge-routing-policy.md)                                                                                                                                                               |
| 12    | Security review                                           | Done             | [security](../security/distributed-edge-security.md)                                                                                                                                                   |
| 13    | Replication readiness                                     | Done             | [decision document](regional-replication-readiness.md); nothing deployed                                                                                                                               |
| 14    | Measured targets                                          | Blocked          | Needs deployment and Kenyan measurements                                                                                                                                                               |
| 15    | Cost control                                              | Done             | [costs](../operations/infrastructure-costs.md); $0 added                                                                                                                                               |
| 16    | Flags and rollback                                        | Done             | Gateway flags; [rollback](../deployment/edge-rollback.md)                                                                                                                                              |

## Production acceptance (Phase 17)

| Check                                                     | State                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| Neon unchanged in location                                | Yes: no database change of any kind                                       |
| Supabase unchanged and operational                        | Unchanged by this work; not re-checked live                               |
| Existing users can authenticate                           | Auth code unchanged; edge auth tests pass                                 |
| Gateway routes correctly                                  | Tests and workerd run; not deployed                                       |
| Database acceleration                                     | Not applicable (no Hyperdrive)                                            |
| Public caching reduces origin requests                    | Yes locally (one origin call for repeated reads)                          |
| Private caches enforce tenant isolation                   | No private edge cache exists; tests prove private routes are never cached |
| Cache invalidation after updates                          | By short TTL; documented                                                  |
| Revoked permissions not bypassed through caches           | Nothing permission-dependent is cached                                    |
| Messages appear immediately; states accurate              | Existing                                                                  |
| Agent responses stream; no slow polling dependency        | Existing streaming; claim stall and redundant polling fixed               |
| Authorized/unauthorized agent actions                     | Existing tests; unchanged                                                 |
| Shared models keep separate shop contexts                 | Existing isolation tests; unchanged                                       |
| Financial and inventory consistency; no duplicate retries | Unchanged at origin; gateway never retries writes                         |
| Voice calls functional                                    | Unchanged routes; not re-tested live                                      |
| Offline recovery                                          | Existing; unchanged                                                       |
| External agents (MCP) compatible                          | Routed unchanged through the gateway (AGENT_RUNTIME)                      |
| Grogoni Shop marketplace operational                      | Unchanged routes; ads now browser-cacheable as intended                   |
| Low-end Android improvement measured                      | **Not measured**                                                          |
| Latency improvements demonstrated by measurements         | **Not yet**: local only                                                   |
| Costs within limits                                       | $0 added                                                                  |
| Security tests pass                                       | Yes (unit tests listed in the security doc)                               |
| Rollback verified                                         | Disabled mode tested; live rollback not rehearsed                         |

The implementation is **not complete** in the brief's sense until the blocked rows are done:
deploy the API and frontend changes, decide on and deploy the gateway, and measure from Kenya.
