# Edge routing policy

Implemented in `services/edge-gateway/src/routes.ts` (`classifyRoute`, `mayRetry`), tested in
`tests/edge-gateway.test.ts`. The first matching rule wins. Paths are the API's own, without `/api`.

## Classes

| Placement           | Meaning in this deployment                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `EDGE_LOCAL`        | Answered by the gateway at the nearest Cloudflare location. Today only `/edge/health`.                 |
| `DATABASE_ADJACENT` | Executed by the origin beside Neon. Some answers may be served from the edge cache (DB_CACHED_READ).   |
| `EXISTING_ORIGIN`   | Executed by the origin, unchanged.                                                                     |
| `AGENT_RUNTIME`     | Executed by the origin; runs a model or agent inside the request, so the header wait is up to 150 s.   |
| `STREAMING_RUNTIME` | Executed by the origin as SSE; the gateway passes bytes through unbuffered and times only the headers. |

| Data path          | Gateway may cache                                                                           | Gateway may retry or fail over |
| ------------------ | ------------------------------------------------------------------------------------------- | ------------------------------ |
| `NONE`             | no                                                                                          | GET/HEAD                       |
| `DB_CACHED_READ`   | only answers the origin marks `public`, never with `set-cookie`, never with `Authorization` | GET/HEAD                       |
| `DB_AUTHORITATIVE` | never                                                                                       | GET/HEAD                       |
| `DB_TRANSACTIONAL` | never                                                                                       | never                          |

## Rules

| Method           | Path                                                                            | Class                                | Header timeout | Edge TTL ceiling               |
| ---------------- | ------------------------------------------------------------------------------- | ------------------------------------ | -------------- | ------------------------------ |
| GET/HEAD         | `/edge/health`                                                                  | EDGE_LOCAL / NONE                    | -              | -                              |
| GET/HEAD         | `/health`, `/health/live`                                                       | EXISTING_ORIGIN / NONE               | 15 s           | -                              |
| GET/HEAD         | `/public/marketplace-agent`                                                     | DATABASE_ADJACENT / DB_CACHED_READ   | 20 s           | 300 s                          |
| GET/HEAD         | `/public/marketplace-ads`                                                       | DATABASE_ADJACENT / DB_CACHED_READ   | 20 s           | 60 s                           |
| GET/HEAD         | `/public/product-media/:id`                                                     | DATABASE_ADJACENT / DB_CACHED_READ   | 20 s           | 1 day                          |
| GET/HEAD         | `/public/storefronts`                                                           | DATABASE_ADJACENT / DB_AUTHORITATIVE | 30 s           | not cached: reports live stock |
| GET/HEAD         | `/v1/ai/turn-stream/:id`, `/v1/realtime/messages`                               | STREAMING_RUNTIME / DB_AUTHORITATIVE | 30 s           | -                              |
| POST             | `/v1/daemon/claims/:id/execute`, `/businesses/:id/runtime/turns`, `/v1/voice/*` | AGENT_RUNTIME / DB_TRANSACTIONAL     | 150 s          | -                              |
| any              | `/mcp…`                                                                         | AGENT_RUNTIME / DB_TRANSACTIONAL     | 150 s          | -                              |
| GET/HEAD         | `/v1/agent-turns/:id`                                                           | AGENT_RUNTIME / DB_AUTHORITATIVE     | 45 s           | -                              |
| any              | `/auth/…`, `/session…`, `/logout`, `/api/auth/…`                                | DATABASE_ADJACENT / DB_TRANSACTIONAL | 60 s           | -                              |
| GET/HEAD/OPTIONS | anything else                                                                   | EXISTING_ORIGIN / DB_AUTHORITATIVE   | 120 s          | -                              |
| other            | anything else (sales, inventory, payments, debts, orders, invoices…)            | EXISTING_ORIGIN / DB_TRANSACTIONAL   | 120 s          | -                              |

The effective edge TTL is the lower of the ceiling and the origin's own `s-maxage` or `max-age`.
The origin stays the authority on what is cacheable: a ceiling never makes an uncacheable answer
cacheable.

## Workload placement (the brief's table, as implemented)

| Workload                | Runs at                                                  | Note                                                              |
| ----------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- |
| Static assets           | Vercel edge + service worker                             | Unchanged                                                         |
| Public catalogue reads  | Edge cache, else origin                                  | Marketplace ads, agent descriptor, product media                  |
| Authentication          | Origin                                                   | Opaque sessions; see security doc                                 |
| Message acknowledgement | Origin (one transaction)                                 | Durable on acknowledgement; the UI shows the bubble locally first |
| Durable persistence     | Origin                                                   | Same transaction as the acknowledgement                           |
| Agent context           | Origin, inside the authorizing transaction               |                                                                   |
| Financial and inventory | Origin, transactional                                    | Never cached, retried or failed over by the gateway               |
| Model inference         | Configured provider (OpenRouter by default) or on-device | No silent substitution                                            |
| Voice                   | Browser VAD + origin speech routes                       | No always-on voice infrastructure                                 |

## Why not route by geography alone

Every class except `EDGE_LOCAL` and cache hits needs Neon. Running such a request at a Nairobi
location would add one Nairobi-to-Ohio round trip per database statement (a request makes several)
instead of one per request. So the gateway sends it to the origin once, and the origin talks to
Neon ~11 ms away.
