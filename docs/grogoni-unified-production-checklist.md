# Grogoni unified production checklist

Branch `claude/grogoni-unified-production-in81kn`, baseline commit `08cda44` (2026-12-02).
Legend: **Implemented** (code on the branch), **Tested** (automated tests on this branch, including
the PostgreSQL 16 lane), **Deployed**, **Verified in production**. Nothing on this branch is
deployed or verified in production yet: that needs the owner actions at the end.

## Baseline (before any change)

- `pnpm typecheck`: passed.
- `vitest run`: 4951 passed, 418 skipped (PostgreSQL lanes without a database), and 1 failed.
  The failure is `tests/computer-runtime-browser.integration.test.ts`, which cannot start
  Chromium in this container. It is unrelated and still fails the same way.
- PostgreSQL lane (`pnpm test:postgres`, serial, as in CI), at `fe02d3d` on a freshly migrated
  database: 65 files, 538 passed, 3 skipped, 0 failed. Unit suite at `a0b1581` (before the
  onboarding commit, whose 9 new non-PG tests pass on their own): 5013 passed,
  only the Chromium test above failing.
- On a long-reused local database, `tests/cp2-postgres-store.test.ts` fails 24 tests
  because leftover rows from other runs push its own product out of a capped buy feed; on a fresh
  database it passes 60/60. CI always starts from a fresh database.
- Production path: Vercel PWA → Supabase Edge function (`supabase/functions/api`, bundling
  `services/api` domains) → Neon PostgreSQL. Supabase Cron wakes the server daemon lane every
  minute.

## Phase status

| Phase                                  | Status                                                                    | Evidence                                                                                                                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Audit and checklist                  | Done                                                                      | This file                                                                                                                                                                                                                                                                                    |
| 1 Message latency (~90 s)              | Implemented, tested                                                       | `1586eb6`; `services/api/src/daemon/edge-lane.test.ts` (PG)                                                                                                                                                                                                                                  |
| 2 Agent execution, delegated authority | Implemented, tested                                                       | Standing delegations with a settings panel (`docs/agents/delegated-authority.md`, `tests/standing-delegations*.test.ts*`); My Assistant hands confident shop instructions to the owner's shop agent (`services/api/src/daemon/business-skills.ts`, `tests/agent-skills-integration.test.ts`) |
| 3 Voice call lifecycle (end call)      | Implemented, tested                                                       | `5308dbd`; `tests/voice-call-end.test.ts`                                                                                                                                                                                                                                                    |
| 4 Agent identity and name in voice     | Implemented, tested                                                       | `5308dbd`; identity rules in `agent-business-runtime.ts`                                                                                                                                                                                                                                     |
| 5 Grogoni Shop (@grogoni)              | Implemented, tested                                                       | `bc67658`; `tests/system-shop*.test.ts` (PG and Edge PG)                                                                                                                                                                                                                                     |
| 6 Shared marketplace inventory         | Existing only                                                             | The catalogue sharing that existed before this branch (`catalogue.marketplace.import`, the seed catalogue). Nothing new.                                                                                                                                                                     |
| 7–8 Onboarding, provisioning, handover | Implemented, tested (card, typed and voice conversation, role next steps) | `docs/marketplace/onboarding.md`; `tests/marketplace-onboarding*.test.ts*`, `tests/onboarding-chat.test.ts`, browser spec in `e2e/responsive-accessibility.spec.ts`                                                                                                                          |
| 9 Marketplace advertising statuses     | Implemented, tested (with owner opt-out)                                  | `72b0baf`; `docs/marketplace/advertising.md`; `tests/marketplace-ads*.test.ts` (PG), opt-out in `tests/catalogue-sharing.test.ts`                                                                                                                                                            |
| 10 Macro / micro separation            | Partly (by existing design)                                               | Grogoni Shop's agent has marketplace-level-only rules and a public descriptor declaring `no_shop_management` and `no_private_shop_records`. No new enforcement beyond the existing per-business authorization.                                                                               |
| 11 PWA and security hardening          | Not implemented as a phase                                                | New surfaces were hardened individually: reserved names and handles, server-stamped grants, public routes that return storefront-public fields only.                                                                                                                                         |
| 12 End-to-end tests                    | Per phase, plus one browser spec                                          | API-level and PostgreSQL tests above; `e2e/responsive-accessibility.spec.ts` covers the home onboarding card and ads strip in Chromium (part of `pnpm test:ui-cert`). Voice end is covered by unit tests only.                                                                               |
| 13 Deployment and observability docs   | Done for shipped phases                                                   | Deploy and rollback below. New log and audit events: `chat_reply_dispatched`, `system_shop.identity_migrated` / `identity_conflict`, `agent_profile.standing_delegations_changed`, and telemetry `authorization: standing_delegation`.                                                       |

## Root causes found

1. **About 90 s replies.** A chat reply that no open tab claimed waited for the next per-minute
   cron wake of the server lane, then paid a cold start, then the model call. Fix: the isolate that
   accepted the message runs it itself after a 3 s grace period (`DAEMON_CHAT_REPLY_GRACE_MS`),
   using `waitUntil`. A tab that claims it first still wins. The web app polls a fresh reply every
   1.5 s for 20 s.
2. **"The agent says it will do it but nothing happens".**
   - "My Assistant" (Grogoni Daemon) conversations run the model with chat only and no tools
     (`services/api/src/daemon/executor.ts`), so they can only describe actions.
   - In shop threads, 18+ tools need a confirmation on every call.
   - Fixed: standing delegations remove the second problem for bounded tools.
   - Fixed: a My Assistant message the shop parser recognises with high confidence ("add 10 bags
     of sugar at 2000") is run by the owner's shop agent through the normal message route, under
     the owner's PIN-verified session. Questions, owners of several shops and refusals still get a
     chat-only answer; `/business <id> /skill …` remains for explicit skills.
3. **Calls could not be ended by voice.** No closing-intent detection existed. Fixed with
   English, Kiswahili and Sheng closings, accepted only when the whole utterance is a closing.
4. **Identity drift.** The agent did not treat its own name in a transcript as being addressed,
   and nothing told it that its identity cannot be overwritten. Both are now identity rules.

## Message loss on reload (found here, fixed afterwards)

- Symptom: `e2e/instant-messaging-certification.spec.ts` "switching sessions keeps each session's
  messages in its own thread" failed about 1 run in 5 locally (baseline `08cda44`: 4 of 20). CI
  retries hid it. A message sent right before a reload never reached the server.
- Causes, both fixed:
  1. The bubble shows before the send's awaits (session, runtime session, encryption), and the
     outbox entry was written only after them. Now each plain-text send is recorded in
     `messaging/preparing-sends.ts` when its bubble shows and handed off right before its first
     side effect. A record a closed page left is sent again, through the whole send pipeline,
     when its conversation is next open (`messaging/usePreparingSendReplay.ts`). It is sent only
     in the thread the URL names; another open tab gets a grace period.
  2. The outbox commits to IndexedDB asynchronously, so a write started just before unload could
     be lost. On `pagehide`, after its flush, the outbox copies writes the database has not yet
     committed to localStorage (`rescueUnsavedOutbox`), and the next load adopts them.
- Verified locally: that test 30 of 30. A new e2e, "a page left before the send reached the outbox
  sends it when its chat reopens", passes 10 of 10 and fails with the replay disabled.
  `tests/outbox-reload-race.test.ts` adds unit coverage.
- Bundle: the home screen's marketplace row now loads lazily (`HomeMarketplaceSlot.tsx`) to keep
  the owner route under its budget (188.74 KiB, when the budget was 190 KiB; 210 KiB since 2026-12-04). A failed load, for example offline,
  shows nothing, and the row tries again the next time it shows.

## Deploy (owner action; requires authorization)

1. Before deploying, check that no merchant shop already uses the new ID:
   `select id, name from businesses where grogoni_id = 'grogoni.grogoni';`
   It should return no rows, or only Grogoni Shop's own business ID. If another shop holds it, the
   migration keeps the old ID and logs `system_shop.identity_conflict`. Nothing breaks.
2. Apply migration `infra/db/migrations/146_marketplace_ad_cycles.sql` (additive: one new table).
3. Deploy the Supabase Edge function `api`, then the web app (Vercel).
4. Optional: set `DAEMON_CHAT_REPLY_GRACE_MS` (default 3000).

No destructive migration is included. The Grogoni Shop rename happens in place on first
provisioning and records the old ID in `grogoniIdHistory`, so old links resolve.

## Rollback

- Code: redeploy the previous Edge function and web build.
  - The ads strip hides itself on 404.
  - Stored delegations are ignored by old code, which keeps asking for confirmation.
- Database: `infra/db/rollbacks/146_marketplace_ad_cycles.down.sql`.
- Grogoni Shop's identity: see `services/api/src/cp2/domains/system-shop/README.md`.

## Verify after deploy (owner)

- Send a message in a My Assistant thread with no other tab open. The reply should arrive within
  seconds, and the logs should show `chat_reply_dispatched`.
- `GET /public/marketplace-agent` should return Grogoni Shop. `/s/grogoni.janes-shop` should
  redirect to it.
- `GET /public/marketplace-ads` should return at most 10 ads, the same ones for the rest of the
  12-hour cycle.
- In a call, say "kwaheri". The call should end after a short spoken farewell.
