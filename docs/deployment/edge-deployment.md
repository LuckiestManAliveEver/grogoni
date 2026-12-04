# Edge deployment

What can ship now, and the exact external actions the edge gateway needs. Nothing here has been
deployed.

## 1. Code changes that ship with the normal deploys (no new infrastructure)

| Change                                        | Deploy                                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Daemon claim recovery, server side            | `pnpm deploy:api:supabase` (candidate first: `--slug=api-candidate`, then `pnpm test:business:supabase`) |
| Request id, public cache header fix           | same                                                                                                     |
| Daemon claim id + retry, poller fix (browser) | Vercel frontend deploy from `main`                                                                       |

Order: deploy the API first. A new browser talking to an old API still works: the old API ignores
the claim body, and a retry then claims the next due task (the old behaviour). An old browser
talking to the new API sends `{}` and claims as before. No migration is needed.

## 2. The edge gateway (needs owner decisions)

### Decisions required

1. **Cloudflare account** (free). Run `npx wrangler@4 login` or set `CLOUDFLARE_API_TOKEN`
   (permission: Workers Scripts edit).
2. **How traffic reaches it.** Pick one:

   | Option                                                               | What changes                                                                                             | Cookies                                                                          | Edge cache                                                                 | Notes                                                                                                                                                          |
   | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | A. Vercel rewrite -> Worker on a Cloudflare custom domain            | `vercel.json` `/api/:path*` destination becomes the Worker's URL; set `CLIENT_IP_SOURCE=x-forwarded-for` | Unchanged (still first-party via Vercel)                                         | Works (needs a custom domain; the Cache API does nothing on `workers.dev`) | Adds a hop; TLS still ends at Vercel's edge                                                                                                                    |
   | B. `grogoni.com` DNS on Cloudflare, Worker route `grogoni.com/api/*` | Nameservers move to Cloudflare; the rest of the site proxied to Vercel                                   | Unchanged (same host)                                                            | Works                                                                      | Largest benefit (TLS at the nearest Cloudflare location, including Nairobi where Cloudflare serves it); a DNS migration; follow Vercel's guidance for proxying |
   | C. `api.grogoni.com` on Cloudflare                                   | Frontend `VITE_API_BASE_URL` points there                                                                | **Breaks host-only session cookies**; needs a cookie-domain change (auth change) | Works                                                                      | Not recommended without an authentication review                                                                                                               |

3. **Plan.** Workers Free allows 100,000 requests a day and then fails requests with error 1027.
   Every API call, poll and stream counts. Either confirm daily API volume stays well below that
   (Supabase function invocation counts), configure the route's **fail-open** mode so requests
   bypass the Worker at the limit (option B), or approve Workers Paid ($5/month at the time of
   writing). See [infrastructure-costs.md](../operations/infrastructure-costs.md).

### Staging (no DNS, no cache)

```bash
cd services/edge-gateway
npx --yes wrangler@4 deploy --env staging      # grogoni-edge-gateway-staging.<account>.workers.dev
pnpm bench:edge --base https://grogoni-edge-gateway-staging.<account>.workers.dev/api --label staging-gateway
pnpm bench:edge --base https://gnmndzsughifhboqvsgd.supabase.co/functions/v1/api-candidate --label staging-direct
```

Staging points at the `api-candidate` function. Check in the gateway output:
`/api/edge/health` answers locally; `x-grogoni-route-class` matches the routing policy; responses
are identical to the direct calls; SSE streams arrive incrementally (`curl -N .../v1/ai/turn-stream/<id>`).
Browser login does not work against `workers.dev` from `grogoni.com` (cross-site cookies). That is
expected; staging verifies forwarding, not sessions.

### Production

1. Choose option A or B above and the plan.
2. Uncomment the `routes` entry in `wrangler.toml` for the chosen hostname; for option A set
   `CLIENT_IP_SOURCE = "x-forwarded-for"`.
3. `npx --yes wrangler@4 deploy --env production` with `EDGE_GATEWAY_ENABLED = "false"` first
   (transparent proxy). Switch the traffic path. Watch for an hour: status codes, `x-request-id`
   joins, and `edge_request_timing` volume unchanged.
4. Set `EDGE_GATEWAY_ENABLED = "true"` (refusals, cache), redeploy, run `pnpm bench:edge` from Kenya.
5. Optional: enable the rate-limit binding (uncomment in `wrangler.toml`, set
   `EDGE_RATE_LIMIT_ENABLED = "true"`) after verifying its availability on the plan.

## Environment template

All gateway settings are non-secret `[vars]` in `services/edge-gateway/wrangler.toml`; for local
runs copy `services/edge-gateway/.dev.vars.example` to `.dev.vars`. The gateway needs no secrets.
No origin environment variable was added by this programme.
