# Regional database replication readiness (decision document)

Status: **nothing deployed; no decision requested yet.** Recommendation: do not add a replica
until `pnpm bench:edge` and the production logs show that database distance, rather than
request count, is what a Kenyan user waits on.

## Where the time goes today

A request from Kenya pays the ocean crossing once, between the phone's nearest edge and the
Supabase function in `us-east-1`. The function then reaches Neon in about 11 ms per statement.
A replica in Africa would only help if the code that reads it also ran in Africa, and the business
code cannot run there today: there is no Supabase Edge region in Africa, and Workers cannot host
the domain bundle ([compatibility matrix](edge-compatibility-matrix.md)). A replica near the phone,
queried from `us-east-1`, would be slower than the primary.

## Options evaluated

| Option                                                    | Latency benefit for Kenya                                                                                                       | Consistency                                     | Operations / security                                             | Cost                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------- | ------------------------------ |
| Neon read replica (same region)                           | None for distance; offloads reads                                                                                               | Same-cluster, near-zero lag                     | Low                                                               | Compute for the replica (paid) |
| Neon in another region                                    | Neon offers no African region (verify in the console); a European region only halves the distance and still needs compute there | Cross-region logical replication, lag seconds   | A second project, credentials, failover runbook                   | Paid                           |
| Logical replication / CDC to an African Postgres          | Real for reads, only with compute in the same place                                                                             | Asynchronous: lag of seconds or more; read-only | New provider, data residency review, schema-change coupling       | Paid (new host)                |
| Event-driven regional read models (public catalogue only) | Real for public discovery                                                                                                       | Eventually consistent, per-dataset              | The edge cache already provides this for public data at zero cost | Free with the gateway          |
| Multi-primary                                             | -                                                                                                                               | Forbidden by the commerce rules                 | -                                                                 | -                              |

## Preconditions before any replica

1. Production measurements (Phase 14) show database round trips dominate after the gateway.
2. Business code can run near the replica (a regional runtime exists) and sends **only
   read-only, non-authoritative** queries there. Inventory, balances, payments, orders and
   permissions always read the primary.
3. Replica lag is monitored, and reads fall back to the primary when lag exceeds a set bound.
4. Kenyan Data Protection Act 2019 review: personal data replicated outside Kenya already
   happens today (US hosting). A new location needs the same cross-border basis and an updated
   processing record. Public catalogue data carries no personal data.
5. A written owner approval of the monthly cost.

## Recovery

A read replica is disposable: if it fails or lags, route reads to the primary and rebuild it. The
primary's backups (`pnpm db:backup`, [neon-supabase-backups.md](../deployment/neon-supabase-backups.md))
are unaffected.
