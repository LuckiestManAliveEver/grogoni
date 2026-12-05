# Android SMS Gateway companion: testing

## Automated (run in CI with `pnpm test`)

| Suite                                                               | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/sms-gateway-units.test.ts`                                   | Config flags, URL guard (SSRF), webhook signature/replay/size, GSM-7/UCS-2 segments, delivery-state mapping, backoff, sensitive-SMS filter, agent authorization.                                                                                                                                                                                                                                                                                                                                      |
| `tests/sms-gateway-service.test.ts`                                 | Pairing, outbox, retries, dead-letter, lost responses and reconciliation, `delivery_uncertain`, cancellation, revocation, multi-SIM, limits, incoming sync, retention, latency. Runs on Postgres when `SMS_GATEWAY_SUITE_DATABASE_URL` is set.                                                                                                                                                                                                                                                        |
| `tests/sms-gateway-postgres.test.ts`                                | Postgres repository and `SKIP LOCKED` claims (`CP2_POSTGRES_TEST_DATABASE_URL`).                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `tests/sms-gateway-routes.test.ts`                                  | Owner-only access, no-store, a shop SMS end to end through signed webhooks, rejected webhooks, flag off.                                                                                                                                                                                                                                                                                                                                                                                              |
| `tests/sms-gateway-agent-tools.test.ts`                             | Grants, refusals, idempotent retries, emergency stop, untrusted content, no secrets.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `tests/sms-gateway-web.test.tsx`, `tests/sms-gateway-card.test.tsx` | Routing policy (no automatic `sms:`), honest labels, all ten card states, no end-to-end claim, segment hint.                                                                                                                                                                                                                                                                                                                                                                                          |
| `tests/sms-gateway-erasure.test.ts`                                 | Account and shop purges erase every companion row in scope and nothing else; webhooks removed and pending sends cancelled upstream; gateway down or a failed webhook delete keeps the rows and freezes the connection until a retry succeeds; 7-day give-up; 401 abandons; time budget; key missing; flag off; reserved processor id; proof receipt. With `SMS_GATEWAY_SUITE_DATABASE_URL`: PostgreSQL, and a failing statement inside an outer (Edge job) transaction rolls back only its savepoint. |
| `tests/live-fixture-cleanup-sms.test.ts`                            | Live-check cleanup deletes fixtures' `sms_*` rows, children first; runs the SQL on PostgreSQL with `SMS_GATEWAY_SUITE_DATABASE_URL`.                                                                                                                                                                                                                                                                                                                                                                  |

They run against `tests/fixtures/fake-android-sms-gateway.ts`, an in-process fake of the
upstream API. It signs webhooks exactly like the phone does and can inject network failures, error
statuses and lost responses. A fake proves Grogoni's side only.

The service suite was also run against a local PostgreSQL 16, and migration 147 was applied,
rolled back and reapplied there.

## Physical-device tests: PENDING

None of these has been run. No result is claimed.

| Test                                                                                              | Status  |
| ------------------------------------------------------------------------------------------------- | ------- |
| Pair a real Android phone (app v1.79.5) with a private server v1.54.0                             | PENDING |
| Send to Safaricom and Airtel numbers, single and multi-part, GSM-7 and UCS-2                      | PENDING |
| Delivery reports per carrier                                                                      | PENDING |
| Dual-SIM phone: the marked SIM is used, no silent switch                                          | PENDING |
| Phone offline for an hour: sends wait, then go out once, before expiry                            | PENDING |
| App killed or rebooted mid-send: no duplicate                                                     | PENDING |
| Battery and data use over 24 h in `SSE_ONLY` and `AUTO` on a low-end phone (2 GB RAM, Android 8+) | PENDING |
| Incoming sync drops OTP and M-PESA SMS on a real phone                                            | PENDING |
| SMS permission revoked in Android settings is reported                                            | PENDING |
| Latency p50/p95/p99 on real networks                                                              | PENDING |
