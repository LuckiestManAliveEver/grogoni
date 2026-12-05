# Current request routing (2026-12-04)

How a request travels today, before the edge gateway is deployed. Facts from `vercel.json`,
`supabase/config.toml`, `supabase/functions/api/index.ts` and
[supabase-edge-api.md](../deployment/supabase-edge-api.md).

```text
Phone / browser (PWA, apps/web)
  |  HTTPS, same origin: https://grogoni.com/api/...  (cookies are first-party)
  v
Vercel edge (static PWA + rewrite)                  vercel.json "rewrites"
  |  /api/:path* -> https://gnmndzsughifhboqvsgd.supabase.co/functions/v1/api/:path*?forceFunctionRegion=us-east-1
  v
Supabase Edge Function "api" (Deno isolate, us-east-1)
  |  supabase/functions/api/index.ts -> handler.ts
  |    /health*                           answered without the database
  |    native routes (auth, session, public, realtime, jobs)    *-routes.ts, pg.Pool max 4
  |    /v1/daemon/*                       daemon lanes (services/api/src/daemon/edge-lane.ts)
  |    everything else                    domain bundle: the Fastify route app of services/api,
  |                                       one transaction per request (edge-domain-routes.ts)
  v
Neon PostgreSQL (us-east-2, Ohio) ~11 ms away          DATABASE_URL, sslmode=verify-full
  + Supabase's own Postgres: only the daemon wake hint (SUPABASE_DB_URL)
  + OpenRouter (Luna and other models), speech providers: called from the function
```

## Paths by request type

| Request                      | Path                                                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static assets, app shell     | Vercel edge. `sw.js` precaches the shell; `/api/` is always network-only.                                                                                                                    |
| Login, PIN, passkey, session | `auth-routes.ts`, `session-routes.ts`: one Neon transaction each; sessions are opaque cookies checked in Neon on every request.                                                              |
| Send a message               | `POST /v1/messages` with `clientMessageId` and `x-grogoni-turn-id`: commits the message and an `agent_chat_turns` row, answers, then runs the turn with `EdgeRuntime.waitUntil`.             |
| Agent reply preview          | `GET /v1/ai/turn-stream/:turnId` (SSE, 55 s max; reads the turn row every 400 ms when served by another isolate).                                                                            |
| Agent reply of record        | `GET /v1/agent-turns/:id?waitMs=10000` long poll.                                                                                                                                            |
| Background and chat tasks    | Browser lane: `POST /v1/daemon/claims` then `/execute` or `/settle`. Server lane: Supabase Cron `grogoni-daemon-wake` every minute (reads one hint row), `/internal/jobs/daemon_worker/run`. |
| Inbound messages             | SSE `/v1/realtime/messages` (journal read every 500 ms), plus inbox refresh every 30 s when healthy, 4 s when not (`useInboxRefresh.ts`).                                                    |
| Voice                        | Browser VAD and recording; `POST /v1/voice/transcribe`, the chat turn, then `POST /v1/voice/speak` per speech part (`voice-routes.ts`, `voice-speech.ts`). No audio stream is held open.     |
| Public marketplace           | `/public/storefronts`, `/public/marketplace-ads`, `/public/marketplace-agent`, `/public/product-media/:id`: native or domain routes, one Neon transaction each, no shared cache.             |
| Scheduled jobs               | Supabase Cron (`services/api/src/edge-job-schedule.ts`) -> pg_net -> `/internal/jobs/:job/run` with the job token from Supabase Vault.                                                       |
| External agents (MCP)        | `/mcp` on the same function; OAuth metadata rewritten by Vercel to the function.                                                                                                             |

## Round trips a Kenyan phone pays today

Every API call: phone -> nearest Vercel location (TLS ends there) -> Supabase `us-east-1` -> Neon.
The ocean crossing is on every request, including identical public reads that could be answered
nearer. A chat reply costs at least: send, preview stream, long poll; a voice turn adds
transcribe and one or more speak requests. Each is a full trans-Atlantic round trip; on an
unstable 3G/4G link one round trip was recorded at 2.2-3.4 s.

## After the gateway (optional, see edge-deployment.md)

```text
Phone -> Cloudflare (nearest location, Nairobi or Mombasa where it serves)  services/edge-gateway
           |- /api/edge/health, refusals, cached public answers: answered here
           '- everything else -> the same Supabase function, unchanged
```
