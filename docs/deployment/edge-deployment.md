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

## 2. The edge gateway on grogoni.com (option B)

`grogoni.com` DNS is on Cloudflare (owner, 2026-12-04), so the gateway runs as a Worker route on
the same host: `grogoni.com/api/*`. Session cookies are host-only with `Path=/`
(`auth-routes.ts`), so they stay first-party and nothing changes for the frontend. Vercel's
`/api` rewrite stays in `vercel.json` as the fallback path.

### Preconditions (check in the Cloudflare dashboard)

1. **Proxy status of the `grogoni.com` record.** Worker routes run only on proxied (orange cloud)
   hostnames. If the record is DNS only today, switching it to proxied puts the whole site
   (Vercel static files too) behind Cloudflare. That is a change to all traffic: do it with
   SSL/TLS mode **Full (strict)** (never Flexible, which loops with Vercel's HTTPS redirect) and
   check that Vercel still shows the domain as valid. If the record is already proxied, nothing
   changes for the site.
2. **Plan.** Workers Free: 100,000 requests a day, then error 1027. In the dashboard, under
   Workers Routes, set the production route's failure mode to **Fail open (proceed)**. At the limit,
   requests then go to Vercel, whose rewrite reaches the same origin. Or approve Workers Paid.
3. **Credentials.** `npx wrangler@4 login`, or `CLOUDFLARE_API_TOKEN` with Workers Scripts:Edit and
   Workers Routes:Edit on the zone.

### Canary (no user traffic)

`grogoni.com/api-edge/*` runs the same gateway against the production origin with
`PATH_PREFIX=/api-edge`. No client calls that path, so users are unaffected. It receives the real
cookies, so a signed-in browser tab can test authenticated routes on the real host.

```bash
pnpm --filter @grogoni/edge-gateway deploy:canary
curl -s https://grogoni.com/api-edge/edge/health        # {"service":"edge-gateway",...,"colo":"NBO"} from Nairobi
pnpm bench:edge --base https://grogoni.com/api-edge --runs 50 --label <place>-canary --out canary.json
pnpm bench:edge --base https://grogoni.com/api      --runs 50 --label <place>-vercel --out vercel.json
```

Compare the two runs from the same phone network: `headers_ms` cold and warm, and
`x-grogoni-edge-cache: HIT` on `/public/marketplace-ads` and `/public/marketplace-agent`. Check one
authenticated read and an SSE stream through the canary from a signed-in browser console:
`fetch("/api-edge/v1/conversations").then(r => r.status)` must be 200, the same as `/api`.

### Canary on a subdomain (deployed 2026-12-05)

The canary above needs `grogoni.com` proxied (orange cloud), which routes the whole site through
Cloudflare in front of Vercel. Until that is decided, the deployed canary is
`edge.grogoni.com`, a Workers Custom Domain (`[env.canary-edge]`): Cloudflare created its proxied
`AAAA 100::` record and certificate, and `grogoni.com` stays DNS-only on Vercel with SSL "Full".
It serves the same `/api-edge` prefix against the production origin. grogoni.com's host-only
session cookies are not sent to it, so it measures public routes; the authenticated and SSE
checks above still need the same-host canary.

```bash
pnpm --filter @grogoni/edge-gateway deploy:canary-edge
curl -s https://edge.grogoni.com/api-edge/health/ready
pnpm bench:edge --base https://edge.grogoni.com/api-edge --runs 50 --label <place>-canary-edge --out canary.json
```

Remove it with `npx --yes wrangler@4 delete --env canary-edge` (the custom domain and its DNS
record go with the Worker).

### Production

1. `pnpm --filter @grogoni/edge-gateway deploy:production`. It ships with
   `EDGE_GATEWAY_ENABLED = "false"` (transparent proxy) and the route `grogoni.com/api/*`. From this
   moment the route takes `/api` from Vercel's rewrite.
2. Set the route's failure mode to Fail open. Watch for an hour: status-code mix and
   `edge_request_timing` volume in Supabase unchanged, login, chat, a voice turn, and the browser lane
   (`/v1/daemon/claims`) working.
3. Set `EDGE_GATEWAY_ENABLED = "true"` in `[env.production.vars]`, deploy again, and repeat the
   canary measurement on `/api`.
4. Optional: the rate-limit binding (uncomment it, set `EDGE_RATE_LIMIT_ENABLED = "true"`) after
   checking its availability on the plan.

### Staging on workers.dev (forwarding only)

`npx --yes wrangler@4 deploy --env staging` points at the `api-candidate` function. It has no
cache (the Cache API does nothing on `workers.dev`) and no first-party cookies. Use it only to
check forwarding before the canary.

## Environment template

All gateway settings are non-secret `[vars]` in `services/edge-gateway/wrangler.toml`; for local
runs copy `services/edge-gateway/.dev.vars.example` to `.dev.vars`. The gateway needs no secrets.
No origin environment variable was added by this programme.
