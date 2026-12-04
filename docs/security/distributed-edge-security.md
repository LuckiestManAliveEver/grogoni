# Distributed edge security review

Scope: the changes in this programme (`f43a366`, `3f5a8a7`, `eb4ec10`) and the gateway's place in
front of the origin. Existing authentication, encryption and authorization are unchanged.

## Threats and controls

| Threat                                       | Control                                                                                                                                                                                                                                                          | Verified by                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Cross-tenant leakage via cache               | Only DB_CACHED_READ routes, only origin-marked `public`, no `Set-Cookie`, no `Authorization`; keys contain no identity; the origin lets only `/public/` keep a cache header                                                                                      | `tests/edge-gateway.test.ts`, `tests/supabase-edge-handler.test.ts` |
| Cache poisoning                              | Keys are path + sorted query only; no request header changes a cached body; only 200 answers are stored; CORS is re-applied per request                                                                                                                          | same                                                                |
| Cache deception (`/v1/x/a.css`)              | Caching is by route class, never by file extension; unlisted paths are never cached                                                                                                                                                                              | routing-policy tests                                                |
| Rate-limit identity spoofing                 | The gateway overwrites `x-forwarded-for` with `CF-Connecting-IP` and drops `x-real-ip`, `forwarded`, `x-vercel-forwarded-for`                                                                                                                                    | test "sets the client address"                                      |
| Origin bypass                                | The Supabase function URL was already public, and the origin still enforces everything. The gateway adds no trust the origin relies on. Follow-up (needs approval): an origin check of a gateway secret before trusting `x-forwarded-for`                        | documented                                                          |
| JWT forgery                                  | Not applicable: no JWTs are accepted at the edge. Sessions are opaque and validated in Neon per request                                                                                                                                                          | code read                                                           |
| Session replay                               | Unchanged: refresh rotation with family revocation on reuse (`auth-routes.ts`)                                                                                                                                                                                   | existing live tests                                                 |
| Credential exposure                          | The gateway holds **no secrets**: no database URL, session secret or provider key. `.dev.vars.example` needs none                                                                                                                                                | `wrangler.toml`                                                     |
| Daemon claim takeover                        | The client-chosen `claimRequestId` becomes a lease token, but every claim route requires the owner's session and matches `owner_user_id`; another user's id leases nothing (`heldOwnedClaim` filters by owner and an unexpired lease). A malformed id is ignored | `edge-lane.test.ts` "only to its owner"                             |
| Duplicate transactions                       | The gateway never retries or fails over a write (`mayRetry`). Claim retries reuse the same id and spend no extra attempt                                                                                                                                         | tests                                                               |
| Request smuggling                            | Hop-by-hop headers stripped; bodies are re-framed by the runtime's `fetch`; `Content-Length` over the limit refused                                                                                                                                              | tests                                                               |
| SSRF                                         | The origin URL is fixed configuration; no request input selects a host. `redirect: "manual"`                                                                                                                                                                     | code                                                                |
| Log injection / data in logs                 | `x-request-id` accepted only as `[A-Za-z0-9._:-]{8,128}`, else replaced. Logs carry durations, routes and random ids, never message text, accounts or addresses                                                                                                  | handler and timing tests                                            |
| Denial of service                            | Edge size limit; optional edge rate limit; the origin's database-backed limit remains. Free-plan request cap: see costs                                                                                                                                          | -                                                                   |
| Prompt injection, unauthorized agent actions | Unchanged: tool execution and delegation are checked at the origin immediately before execution ([agent-runtime-security.md](../agent-runtime-security.md), [assistant-permissions.md](../architecture/assistant-permissions.md))                                | existing tests                                                      |
| Stale permission enforcement                 | Nothing permission-dependent is cached anywhere outside the origin                                                                                                                                                                                               | cache policy                                                        |

## Authentication at the edge (Phase 4): not implemented

Grogoni does not use Supabase Auth. Its PIN-first, passkey and recovery flows issue opaque
session cookies that are revocable at once in Neon. Edge verification would need signed
short-lived access tokens. That changes the authentication design, and revocation would then
lag by the token lifetime. It requires explicit approval and is not needed for latency: every
authenticated request still goes to the origin, where the session check is one indexed query
inside the request's own transaction.

## Kenyan data protection

The gateway processes request metadata (IP address, path) at Cloudflare locations, which may be
outside Kenya. It stores only public answers, which contain no personal data. Under the Data
Protection Act 2019, Cloudflare becomes an additional processor of personal data in transit.
Before production use, add it to the processing record and confirm the cross-border transfer
basis already used for Vercel, Supabase and Neon (US). This is a compliance action for the owner,
not legal advice.

## Key rotation

The gateway has no keys. Existing secrets and their rotation are unchanged (`docs/security-operations.md`).
