# Infrastructure costs (distributed edge programme)

**Actual additional cost incurred: $0.** Nothing new was deployed or subscribed to.
Prices and quotas below were read from Cloudflare's documentation on 2026-12-04
([pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[limits](https://developers.cloudflare.com/workers/platform/limits/)). Verify them again before
deploying: free quotas are not permanent.

## Proposed

| Item                          | Free tier (2026-12-04)                                                   | When it would cost money                                                                                              | Status                                                     |
| ----------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Cloudflare Workers (gateway)  | 100,000 requests/day, 10 ms CPU/request, 3 MB script, Cache API included | Above 100k requests/day: requests **fail** (error 1027) unless fail-open is configured; Workers Paid is $5/month base | Built, not deployed; needs a volume check or plan approval |
| Cloudflare DNS (option B)     | Free plan                                                                | -                                                                                                                     | Owner decision                                             |
| Workers rate-limiting binding | Not itemised on the pricing page                                         | Unknown; verify                                                                                                       | Off by default                                             |
| Hyperdrive                    | 100,000 queries/day free                                                 | -                                                                                                                     | Not used                                                   |
| Durable Objects, Queues, KV   | -                                                                        | -                                                                                                                     | Not used                                                   |
| Regional DB replica           | -                                                                        | Paid compute                                                                                                          | Not proposed now                                           |

The gateway uses about 1-3 ms of CPU per forwarded request in local runs, within the 10 ms Free
limit. Production CPU is unmeasured.

## Unchanged existing spend

Vercel (frontend), Supabase (Edge Function invocations, Cron, its own Postgres for the wake hint),
Neon (primary database), OpenRouter (Luna and other models), speech providers.

## Savings from this programme

Removing the redundant daemon task reads cuts Edge Function invocations and Neon queries: in the
two measured call windows these were 153 and 275 requests. Fewer 546 worker-limit answers also
means fewer client retries. Not yet measured in production.

## Monitoring (existing; no new paid tool)

- Supabase function invocations and 546 counts: Management API logs (supabase-edge-api.md).
- Per-tenant agent budgets: `AGENT_TURN_BUSINESS_CONCURRENCY` and `AGENT_TURN_BUSINESS_BACKLOG`
  ([agent-execution.md](../performance/agent-execution.md)).
- After a gateway deploy: the Workers dashboard request count against the 100k/day cap, and the
  cache hit rate from `x-grogoni-edge-cache` (sample with `pnpm bench:edge`). Set a Cloudflare
  notification at 70% of the daily request quota.
