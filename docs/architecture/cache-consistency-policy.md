# Cache consistency policy

## Layers

| Layer | What                                                     | Holds                                                                                                                                                            | Status                                      |
| ----- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| L0    | In-memory client state (React)                           | The open screens                                                                                                                                                 | Existing                                    |
| L1    | Device IndexedDB                                         | Outbox and drafts (`messaging/outbox-storage.ts`), synced records (`sync/indexeddb-repository.ts`), encrypted local data (`e2ee.ts`, `local-data-repository.ts`) | Existing                                    |
| L1'   | Browser HTTP cache                                       | `/public/` answers per their `Cache-Control` (fixed in `3f5a8a7`); the service worker never caches `/api/`                                                       | Existing, fixed                             |
| L2    | Public edge cache (Cloudflare Cache API)                 | Public answers the origin marks `public` (routing policy)                                                                                                        | Built, not deployed                         |
| L3    | Tenant-isolated context cache                            | -                                                                                                                                                                | **Not built** (see below)                   |
| L4    | Database query acceleration (Hyperdrive)                 | -                                                                                                                                                                | **Not applicable** (no Worker queries Neon) |
| L5    | Neon (authoritative), Supabase Postgres (wake hint only) |                                                                                                                                                                  | Unchanged                                   |

## Rules for anything cached outside the origin

1. **The origin decides.** Only an answer with `Cache-Control: public` and a positive
   `max-age`/`s-maxage`, status 200 and no `Set-Cookie` may be stored. The origin's handler lets a
   route keep such a header only under `/public/` (`supabase/functions/api/handler.ts`), so a
   private route cannot opt itself into caching. This is tested in `tests/supabase-edge-handler.test.ts`.
2. **Keys never contain identity.** Edge keys are method + path + sorted query. Cookies and
   `Authorization` are not part of the key, so requests carrying `Authorization` bypass the cache.
3. **CORS is not cached.** `Access-Control-*`, `Vary` and `Server-Timing` are stripped before storing
   and re-applied per request for listed origins only (parity test against the real handler).
4. **Short, bounded staleness.** Effective TTL = min(route ceiling, origin TTL). A stale copy is
   served only while the origin is failing (5xx or unreachable), for at most
   `STALE_IF_ERROR_SECONDS` (300 s) past its TTL, marked `x-grogoni-edge-cache: STALE`.
5. **Never cached:** sessions, permissions, inventory and stock availability (including the shop
   directory's `available`), balances, payments, debts, orders, invoices, ledgers, transaction
   status, agent permissions, messages, conversations, anything under `/v1/` or `/auth/`.

## Invalidation

- **Expiry is the invalidation.** Public answers are short-lived by design (ads 60 s: "a withdrawn
  offer must not linger in caches", `marketplace-ads.ts`). Product media ids are content
  addressed by record, so a changed image gets a new id.
- **Version change:** the edge key carries a `/v1` namespace (`cacheKeyUrl` in `gateway.ts`).
  Bumping it orphans every entry at once; a deploy with `PUBLIC_EDGE_CACHE_ENABLED=false` stops
  serving from the cache within seconds.
- **No purge API is wired.** Event-driven purge (on catalogue update) would need a Cloudflare API
  token in the origin, which this programme does not add. With TTLs of at most 5 minutes for data
  and immutable media, it is not needed. Revisit if a longer TTL is ever wanted.
- **Read-after-write:** writes never go through the cache, and an owner editing their catalogue
  reads it through authenticated `/v1/` routes, which are never cached. Their own edit is visible at once.
  A buyer may see a public ad up to its TTL late, the same as the browser cache already allowed.
- **Permission or session changes:** nothing permission- or session-dependent is cached, so
  revocation takes effect on the next request, as it does today.

## Why no private (L3) context cache

The brief allows tenant-scoped caching keyed by tenant, shop, user, permission scope and version.
It was not built because:

- agent context is assembled inside the transaction that authorizes the turn
  (`edge-domain-routes.ts`), and an edge copy would be read without that authorization;
- every agent turn still needs the origin (model call, persistence), so an edge context copy saves
  no round trip;
- correct invalidation across permission changes, revocations and concurrent edits would make the
  edge a second source of truth for private data, which the commerce rules forbid.

If a measured need appears (for example, repeated large context reads per turn), the place for it
is inside the origin isolate, keyed by `(business_id, resource_version)` and revalidated by
version on every turn, not at the edge.
