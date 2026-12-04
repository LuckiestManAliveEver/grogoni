# Edge compatibility matrix (2026-12-04)

Can each part of the API run in a Cloudflare Worker instead of the Supabase Edge Function? Limits
below are Cloudflare's published Workers limits as understood on this date. **Verify current
values in the Cloudflare dashboard before relying on them**: they change and are plan-specific.

## Runtime limits that decide the question

| Limit                   | Supabase Edge (current host)                                                     | Workers Free                                                 | Workers Paid               |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------- |
| CPU time per request    | Soft limit; isolates retired after ~1.1 s CPU (`EarlyDrop`, recorded 2026-11-19) | 10 ms                                                        | 30 s default, configurable |
| Wall time               | 150 s                                                                            | No fixed wall limit while streaming; subrequest limits apply | same                       |
| Script size             | 5 MB upload budget (`scripts/edge-api-upload.mjs`)                               | 3 MB compressed                                              | 10 MB compressed           |
| Node APIs               | Deno `node:` compatibility (Fastify runs)                                        | `nodejs_compat` flag, partial                                | same                       |
| Outbound TCP (Postgres) | Yes (`npm:pg`)                                                                   | Yes (`cloudflare:sockets`, Hyperdrive)                       | same                       |

The domain bundle is about 4.8 MB and uses about 1.1 s of CPU to start. It cannot run on Workers
Free (10 ms CPU, 3 MB) and would need Workers Paid plus a port of Fastify-dependent code. That is
the main reason this programme keeps business execution on the existing function.

## By component

| Component (file)                                                                 | On Workers?                           | Why                                                                                                                                                                                                                   | Decision                   |
| -------------------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Edge gateway (`services/edge-gateway`)                                           | **Yes**, verified under workerd 4.171 | No dependencies, 20.5 KB bundle, Web APIs only, little CPU per request                                                                                                                                                | Built                      |
| Route app (`services/api/src/app.ts`, Fastify 5, `light-my-request` injection)   | No (Free); uncertain (Paid)           | Node `http` internals (see the `_hasBody` incident in supabase-edge-api.md), 4.8 MB, ~1.1 s cold CPU                                                                                                                  | Stays on Supabase          |
| Native auth/session (`supabase/functions/api/auth-routes.ts`, scrypt)            | No (Free)                             | scrypt hashing is CPU-heavy by design: far over 10 ms                                                                                                                                                                 | Stays on Supabase          |
| Session validation (`session-routes.ts`)                                         | Technically yes                       | One indexed Neon query, but sessions are opaque and revocable: validating at the edge needs Neon from the edge (no gain: the request goes to Neon anyway) or a signed-token redesign (an auth change, needs approval) | Not moved                  |
| `pg` + Neon                                                                      | Yes, through Hyperdrive or sockets    | Supported by `pg` 8.x on Workers with `nodejs_compat`                                                                                                                                                                 | Not needed by the gateway  |
| Daemon lanes (`services/api/src/daemon`)                                         | No (Free)                             | Runs agents and models inside the request (`/execute` up to `taskTimeoutMs`)                                                                                                                                          | Stays on Supabase          |
| Agent turns (`edge-agent-turns.ts`, `edge-model-deferral.ts`)                    | No (Free)                             | Depend on `EdgeRuntime.waitUntil` semantics, AsyncLocalStorage store, the domain bundle                                                                                                                               | Stays on Supabase          |
| SSE streams (`message-events.ts`, `edge-turn-stream.ts`)                         | Proxy yes; host no                    | The gateway passes streams through unbuffered (tested); hosting them needs Neon reads every 400-500 ms                                                                                                                | Proxied                    |
| Voice (`cp2/voice/voice-routes.ts`)                                              | Proxy yes                             | Calls speech providers; the CPU is theirs, but the route lives in the domain bundle                                                                                                                                   | Proxied                    |
| MCP (`services/api/src/mcp`)                                                     | No (Free)                             | Per-request Fastify app                                                                                                                                                                                               | Proxied                    |
| Baileys (WhatsApp socket), `ioredis`, `web-push`, `pdf-parse`, `mammoth`, `xlsx` | No                                    | Long-lived sockets, Node crypto/streams, CPU-heavy parsing                                                                                                                                                            | Already excluded from Edge |
| Public marketplace reads                                                         | Cache yes                             | The gateway caches answers the origin marks public; generating them stays at the origin                                                                                                                               | Cached at the edge         |

## Hyperdrive

Hyperdrive accelerates connections **from a Worker** to Postgres. Grogoni's database traffic comes
from the Supabase function, which is already about 11 ms from Neon and keeps a per-isolate pool
(`max: 4`). Putting Hyperdrive in that path is not possible (it binds only to Workers) and would
not shorten it. It would help only if a Worker queried Neon directly, which this programme
deliberately avoids (see edge-routing-policy.md). Hyperdrive is not configured, and it is not a
regional replica.
