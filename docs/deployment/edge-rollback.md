# Edge rollback

No step below needs a database migration, data restore or frontend rebuild, except reverting the
browser code itself (step 4), which is a normal Vercel redeploy.

| Step | Symptom                                   | Action                                                                                                                                                                                                                            | Takes effect               |
| ---- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1    | Wrong cached public answer                | Set `PUBLIC_EDGE_CACHE_ENABLED = "false"`, `wrangler deploy --env production`                                                                                                                                                     | Seconds                    |
| 2    | Gateway refusals or limits misbehave      | Set `EDGE_GATEWAY_ENABLED = "false"` (transparent proxy), redeploy                                                                                                                                                                | Seconds                    |
| 3    | Any gateway doubt                         | Remove the traffic path: option A, restore the `vercel.json` rewrite to the Supabase URL and redeploy Vercel; option B, delete the Worker route in the Cloudflare dashboard so `grogoni.com/api/*` goes to Vercel's rewrite again | Seconds to a Vercel deploy |
| 4    | Daemon claim or poller change misbehaves  | Revert `f43a366` and redeploy API and frontend. Lease tokens chosen by clients are ordinary UUIDs in `lease_token`; old code handles them                                                                                         | One deploy each            |
| 5    | Public cache headers unwanted in browsers | Revert the `keepCacheControl` lines in `supabase/functions/api/handler.ts` and redeploy the API. Browsers keep copies for at most the route's max-age (1 day for product media)                                                   | One deploy                 |

Verified: the gateway's disabled mode in tests (`is switched off by ... EDGE_GATEWAY_ENABLED=false`).
Not verified: steps 1-3 against a live Cloudflare deployment (none exists yet). Rehearse step 3 in
staging before the production switch.
