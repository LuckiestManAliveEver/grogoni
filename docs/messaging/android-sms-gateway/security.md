# Android SMS Gateway companion: threat model and privacy

## Assets

The shop's SIM and its SMS spend, customers' phone numbers and message text, gateway credentials
(login/password, webhook signing keys, the private server token), and the shop's reputation with
carriers (spam reports).

## Threats and controls

| Threat                                              | Control                                                                                                                                                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forged or replayed webhooks                         | Per-connection 256-bit path token (stored hashed), HMAC-SHA256 over body + timestamp, ±300 s window, event-id dedupe, size limits, 120 events/min.                                             |
| Stolen session links a phone or grants agents power | Connect, rotate, agent grants and turning on incoming sync need a PIN within 15 min. Owner only. Refused during recovery probation.                                                            |
| Secrets leaking to the browser, logs or models      | Credentials live only in encrypted envelopes server-side (`vault.ts`). Status/audit responses, agent tool output and logs carry no secrets or message text.                                    |
| SSRF through custom gateway URLs                    | HTTPS, ports 443/8443, no userinfo, DNS-resolved addresses must be public, operator allowlist (`url-guard.ts`).                                                                                |
| Duplicate SMS (retries, crashes, lost responses)    | One outbox row per idempotency key; outbox id = upstream id (409 on duplicate); persisted before the call; reconcile by GET before any resend; `delivery_uncertain` instead of a blind resend. |
| Bulk messaging / spam, runaway agent                | Shop limits (60/h, 300/day, 10 per recipient per hour, 6 segments per message); grant ceilings; recipient and category allowlists; emergency stop.                                             |
| Silent cost changes                                 | Never switches SIM, phone or transport by itself; no paid fallback; segment count shown before sending.                                                                                        |
| Sensitive incoming SMS (OTP, M-PESA, banking)       | Incoming sync off by default; sender allowlist; sensitive SMS dropped before storage; history never imported.                                                                                  |
| Prompt injection through SMS                        | Customer text is returned as `untrustedCustomerContent`; send tools need confirmation and a grant.                                                                                             |
| Phone loss or compromise                            | Disconnect revokes the device upstream, destroys stored credentials, cancels queued sends, revokes grants. Rotation replaces webhook secrets.                                                  |
| Upstream push relay                                 | Use `SSE_ONLY` on phones. In private mode the relay sees only a push token and an event name, never text.                                                                                      |

## Privacy

- Carrier SMS is **not end-to-end encrypted**. The operator can read it. Message text passes
  through the gateway server and Grogoni. Grogoni stores it encrypted at rest, and stored payloads
  are cleared after each shop's retention window (default 30 days, 1 to 365).
- Upstream's optional passphrase encryption is not used, because the passphrase would have to be
  typed on every phone. It would protect the gateway server hop only, never the carrier hop.
- Cloud mode sends text through upstream's hosted server. The owner sees that disclosure before
  connecting.
- Audit events record who did what and when, never message text.

## Erasure

The companion tables (migration 147; 148 adds erasure indexes and `sms_erasure_tallies`) sit outside the CP2 snapshot, so the account and
shop purges erase them explicitly, on every path that purges:

- Production: the scheduled GitHub workflow (`scheduled-maintenance.yml`) runs
  `pnpm db:purge-shops` and `pnpm db:purge-accounts`. Both attach the erasure through
  `services/api/scripts/sms-erasure.mjs` and need the `SMS_GATEWAY_CREDENTIAL_KEY` secret.
- The in-process runners: Node's account deletion runner and the Edge `account_deletion_purge`
  job, both behind `ENABLE_ACCOUNT_DELETION_RUNNER=true`.

Upstream cleanup comes first: it removes Grogoni's webhooks at the gateway, which stops it posting
reports and incoming SMS here. It also cancels SMS the gateway accepted but the phone has not
sent, and removes private-mode devices. Then the local rows go: connections (revoked ones too),
devices, pairings, the outbox with its recipients and text, delivery events (including reports for
erased sends), grants and the audit trail.

- **Gateway down.** Local rows are never deleted while their webhooks may still be live upstream,
  because the stored credentials are the only way to remove them later. If the gateway does not
  answer, or the credential key is missing, the connection is frozen until the next purge: it is
  suspended, its webhook token is rotated so the gateway's posts are refused, its queued sends are
  cancelled, and `erasure.upstream_pending` is written to its audit trail. The 7-day window (`smsErasureGiveUpMs`) starts at the first real failed call. A run that had no time left, or a missing or wrong credential key, is not an attempt: the connection stays frozen and pending, and never ages toward giving up. After it the rows are erased anyway. If the gateway rejects the credentials
  (401/403), they are erased at once, since Grogoni can never clean up there. Both cases count as
  `upstream_abandoned`.
- **Bounded.** Cleanup calls time out after at most 5 s (1.5 s for a connection whose cleanup already failed in the last 3 days, so a few dead gateways cannot starve the rest; the full 5 s again from day 3, so a slow but working gateway is still released) and stop at the first failure.
  One purge run shares a single 20 s budget for gateway calls across the shop sweep and every
  account, so the store lock is held for a bounded time however many accounts are due. Erasures
  past the budget are frozen without calling the gateway, and do not age toward giving up. All
  database work runs in one savepoint, so a failing statement cannot abort the job's transaction.
- **Disconnected while the gateway failed.** A disconnect destroys the stored credentials, so a
  later purge cannot retry that cleanup. The revoked connection records that it failed
  (`upstreamReleasePending`), and the purge counts it in `upstream_abandoned`.
- **Account purge.** The attached companion is a built-in deletion processor,
  `grogoni_sms_gateway`, alongside any listed in `ACCOUNT_DELETION_PROCESSORS_JSON`. That id is
  reserved. While cleanup is pending, the request stays `PARTIALLY_FAILED` and no local CP2 data is
  deleted. It runs again on every attempt, even after a completed one, because the owner can pair
  a new phone between attempts. The deletion proof gets a receipt with row counts only: the running total per deletion request, kept in `sms_erasure_tallies` and written in the same transaction as the deletes. A later attempt that finds nothing cannot hide an earlier erasure or abandonment, even if the earlier proof was never saved. For example `connections=1;dispatches=12;grants=1;audit=30;upstream_abandoned=0`.
- **Shop purge.** After the shop purge, `purgeSmsCompanionDataForPurgedShops` erases connections
  bound to every `PURGED` shop, plus outbox, grant and audit rows recorded for those shops. It runs
  on every purge, so it is idempotent and catches up shops left pending. If it fails, the failure
  is reported and account purges still run. A shop has no deletion proof, so what the sweep erases or abandons
  upstream appears only in that run's summary (`smsShopErasure`, in the job result and the
  script's output), not in the owner's later account proof.
- **Switched off.** The purge job always uses the PostgreSQL repository, even with
  `SMS_GATEWAY_ENABLED=false`, because a shop may have connected while it was on.
- **Upstream accounts.** In cloud mode, the owner's login at `api.sms-gate.app` belongs to the
  owner. Grogoni removes its own webhooks and cancels pending sends there, but does not delete that
  account. The owner deletes it from the SMS Gateway app.
- **Owner disconnect.** This stays best effort, as before: every upstream step is tried with the
  normal timeout, whatever failed before it. The revoke audit entry records whether upstream
  cleanup succeeded (`upstream`, `upstreamFailure`).
- **Cancelling.** A 4xx other than 401, 403 or 429 on a cancel means nothing is left to cancel
  there (unknown, or already taken by the phone), as on the owner's own cancel.
- **Tallies.** `sms_erasure_tallies` keeps one row per account deletion request, counts only, keyed
  by the request id that the deletion proof already holds. It is kept as long as the proofs are.
- **Owner disconnect without a usable key.** If the stored credentials cannot be opened (the key is
  missing or different), the disconnect fails with `sms_gateway_storage_unconfigured` and changes
  nothing, as before. Destroying the credentials would make the upstream cleanup impossible.
- **Live checks.** `scripts/live-fixture-cleanup.mjs` deletes the fixtures' `sms_*` rows too.

## Residual risks

- A compromised phone can send anything from its SIM. Grogoni cannot prevent that.
- A delivery report depends on the carrier. Some carriers never send one, so `sent` may be the last
  state.
- Physical-device behaviour (battery optimisation killing the app, OEM restrictions) is untested
  until the pending device tests run. See [testing.md](testing.md).
