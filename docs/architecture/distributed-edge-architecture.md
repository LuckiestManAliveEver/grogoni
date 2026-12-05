# Distributed edge architecture

Status 2026-12-04: phases 0-2 and the public half of phase 5 are implemented and tested. Nothing new
is deployed. Neon (`us-east-2`) and Supabase (project `gnmndzsughifhboqvsgd`) are unchanged:
no migration, no new table, no schema change. See the [checklist](distributed-edge-checklist.md)
for every phase's state and [audit](distributed-edge-audit.md) for the evidence.

## Principle

Authoritative data and every business decision stay in one place, the Supabase Edge function
beside Neon. What moves closer to users is only what cannot change a business outcome: TLS
termination, refusals the origin would make anyway, and public answers the origin itself marks
cacheable. The biggest measured delays were not geographic. They were a lost claim answer that
stranded a task for a 60 s lease and a poller that re-read finished tasks, and both are fixed in code.

```text
Grogoni PWA (Vercel static, unchanged)
   |  HTTPS, same origin /api  (cookies first-party)
   v
[optional] Cloudflare edge gateway   services/edge-gateway   (Phase 2, built, not deployed)
   |   EDGE_LOCAL: /edge/health, CORS refusals, size limits, optional rate limit
   |   DB_CACHED_READ: public marketplace answers, only when the origin says `public`
   v
Supabase Edge Function "api", us-east-1   (unchanged host of all business logic)
   |   authentication (opaque sessions in Neon), authorization, agents, messaging, voice routes
   |   per-isolate pg pool (max 4) -> Neon us-east-2 (~11 ms)
   |   OpenRouter (Luna by default) and speech providers
   v
Neon PostgreSQL (authoritative)        Supabase Postgres (daemon wake hint only)
```

## What changed in this programme

| Change                                                      | Phase  | Effect                                                                                        | Commit    |
| ----------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- | --------- |
| Idempotent daemon claims (`claimRequestId`) and quick retry | 6/7    | Removes the 60-82 s "leased to nobody" tail measured on 2026-12-03                            | `f43a366` |
| Delivered daemon tasks are no longer re-polled              | 6/15   | Removes the 153-275 redundant reads per call window that fed 546 worker-limit answers         | `f43a366` |
| Client `x-request-id` carried end to end                    | 1      | A slow request on a phone can be joined to `edge_request_timing`                              | `3f5a8a7` |
| `pnpm bench:edge` benchmark                                 | 1/14   | Reproducible p50/p95/p99 from any vantage point                                               | `3f5a8a7` |
| Public `Cache-Control` honoured (`/public/` only)           | 5      | Browsers reuse marketplace ads (60 s), the agent descriptor (5 min) and product media (1 day) | `3f5a8a7` |
| Cloudflare edge gateway                                     | 2/5/11 | Nearest-location TLS, edge refusals, edge cache of public answers, read failover              | `eb4ec10` |

## Decisions and reasons

- **The backend stays on Supabase.** The domain bundle (about 4.8 MB, about 1.1 s cold CPU) cannot run
  within Workers Free limits ([compatibility matrix](edge-compatibility-matrix.md)).
- **No Hyperdrive.** It binds only to Workers, and no Worker queries Neon. The function is already
  ~11 ms from Neon.
- **No edge session verification.** Grogoni does not use Supabase Auth JWTs. Its sessions are
  opaque and revocable in Neon. Verifying them at the edge would need either Neon access from
  the edge (no latency gain) or signed short-lived tokens (an authentication change that needs
  explicit approval, and a revocation-delay trade-off). See [security](../security/distributed-edge-security.md).
- **No private context cache at the edge.** Tenant context is already assembled in the same
  transaction that authorizes it. An edge copy would add invalidation risk across tenants for
  little gain, since every agent turn still goes to the origin. See
  [cache-consistency-policy.md](cache-consistency-policy.md).
- **No Durable Objects or Queues.** Messaging already has durable turns, leases, ordering and
  idempotency in Neon. Replacing a working system would add a second source of truth.
- **Smart Placement off** for the gateway: it would move it next to the origin and undo its purpose.
- **Grogoni Daemon and Luna stay defaults.** Nothing here selects or substitutes models.

## Flags

| Flag                                                            | Where                       | Default            | Effect                                                                 |
| --------------------------------------------------------------- | --------------------------- | ------------------ | ---------------------------------------------------------------------- |
| `EDGE_GATEWAY_ENABLED`                                          | gateway `[vars]`            | `true`             | `false`: transparent proxy (no cache, no edge refusals, no rate limit) |
| `PUBLIC_EDGE_CACHE_ENABLED`                                     | gateway                     | `true`             | Edge cache of public answers                                           |
| `EDGE_RATE_LIMIT_ENABLED`                                       | gateway                     | `false`            | Requires the `RATE_LIMITER` binding                                    |
| `CLIENT_IP_SOURCE`                                              | gateway                     | `cf-connecting-ip` | `x-forwarded-for` only when another proxy (Vercel) sits in front       |
| `DAEMON_CHAT_REPLY_SERVER_IMMEDIATE`, `DAEMON_BROWSER_LEASE_MS` | Supabase secrets (existing) | unchanged          | Existing daemon controls                                               |

The brief's `HYPERDRIVE_ENABLED`, `EDGE_AUTH_ENABLED`, `PRIVATE_CONTEXT_CACHE_ENABLED`,
`REALTIME_MESSAGING_ENABLED`, `AGENT_STREAMING_ENABLED`, `SMART_PLACEMENT_ENABLED` and
`REGIONAL_VOICE_ENABLED` were not added: each would switch a component that was not built, for
the reasons above. Agent streaming and realtime messaging already exist and are always on.

## Related

[Routing policy](edge-routing-policy.md) · [Cache consistency](cache-consistency-policy.md) ·
[Replication readiness](regional-replication-readiness.md) ·
[Deployment](../deployment/edge-deployment.md) · [Rollback](../deployment/edge-rollback.md) ·
[Costs](../operations/infrastructure-costs.md) · [Baseline](../performance/baseline.md) ·
[Post-implementation](../performance/post-implementation.md)
