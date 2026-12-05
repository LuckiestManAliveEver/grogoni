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

## Residual risks

- A compromised phone can send anything from its SIM. Grogoni cannot prevent that.
- A delivery report depends on the carrier. Some carriers never send one, so `sent` may be the last
  state.
- Physical-device behaviour (battery optimisation killing the app, OEM restrictions) is untested
  until the pending device tests run. See [testing.md](testing.md).
