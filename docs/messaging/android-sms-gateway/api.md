# Android SMS Gateway companion: API

Every route except the webhook needs the shop owner's session cookie. Each takes `businessId`
(in the body, or in the query string for GET/DELETE), answers `Cache-Control: no-store`, and never
returns gateway passwords, tokens, signing keys or webhook secrets. A route marked **PIN** needs a
PIN proven in the last 15 minutes. Without one it answers `403 recent_authentication_required`
(or `pin_required`), and the web app asks for the PIN (`/auth/pin/verify`) and retries.

| Method | Path                                                           | Notes                                                                                                                                     |
| ------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/v1/sms-gateway/status`                                       | Flags, modes, upstream versions, connection, devices, SIMs, recovery action.                                                              |
| POST   | `/v1/sms-gateway/connections`                                  | **PIN.** `{mode: "private"\|"cloud", disclosureAccepted: true, cloudCredentials?}`. Returns a pairing code and a one-time `pairingToken`. |
| POST   | `/v1/sms-gateway/pairings/:pairingId/poll`                     | `{pairingToken}`. Completes when the phone has registered.                                                                                |
| POST   | `/v1/sms-gateway/pairings/:pairingId/code`                     | `{pairingToken}`. A fresh one-time code.                                                                                                  |
| PATCH  | `/v1/sms-gateway/connection/preferences`                       | `outgoingEnabled`, `incomingEnabled` (**PIN** when turning on), `allowedSenders`, `retentionDays` (1–365).                                |
| PUT    | `/v1/sms-gateway/connection/devices/:deviceId/preferred`       | Marks the phone that sends.                                                                                                               |
| PUT    | `/v1/sms-gateway/connection/devices/:deviceId/sims/:simNumber` | `{usage: "business"\|"personal"\|null}`.                                                                                                  |
| POST   | `/v1/sms-gateway/connection/rotate`                            | **PIN.** Rotates webhook secrets and re-registers webhooks.                                                                               |
| DELETE | `/v1/sms-gateway/connection`                                   | Disconnects: removes webhooks, cancels queued sends, revokes agent grants.                                                                |
| POST   | `/v1/sms-gateway/connection/agent-stop`                        | `{stopped: boolean}`. Emergency stop for every agent SMS.                                                                                 |
| GET    | `/v1/sms-gateway/agent-grants`                                 | Lists grants and their usage.                                                                                                             |
| POST   | `/v1/sms-gateway/agent-grants`                                 | **PIN.** Creates a delegated grant (see [agents.md](agents.md)).                                                                          |
| DELETE | `/v1/sms-gateway/agent-grants/:grantId`                        | Revokes a grant immediately.                                                                                                              |
| POST   | `/v1/sms-gateway/dispatches/:dispatchId/cancel`                | Cancels a send the phone has not taken.                                                                                                   |
| POST   | `/v1/sms-gateway/dispatches/:dispatchId/resolve`               | `{decision: "retry"\|"mark_failed"}` for `delivery_uncertain`. A retry may duplicate the SMS; the card says so.                           |
| GET    | `/v1/sms-gateway/metrics`                                      | Latency p50/p95/p99 per stage and outbox counts. Measured, never estimated.                                                               |
| GET    | `/v1/sms-gateway/audit`                                        | Recent audit events with no message text.                                                                                                 |
| POST   | `/v1/sms-gateway/webhooks/:token`                              | Gateway only. No session. See below.                                                                                                      |

Shop messages are sent through the existing endpoint
`POST /businesses/:businessId/channel-messages` with `provider: "native_sms"` and an
`idempotencyKey`. The response carries the canonical message, with `smsDeliveryState`.

## Webhook

`POST /v1/sms-gateway/webhooks/:token` accepts only requests that pass every check:

- `:token` is a 256-bit random value per connection, stored hashed. An unknown token answers 401.
- `X-Signature` must equal `hex(HMAC-SHA256(signingKey, rawBody + X-Timestamp))`, compared in
  constant time. The key is per connection and stored encrypted.
- `X-Timestamp` must be within ±300 s. Replays inside the window are rejected by event id.
- The body is at most 64 KiB (413), with at most 50 messages per batch and 4000 characters per text.
- 120 events per connection per minute (429).

Supported events: `sms:sent`, `sms:delivered`, `sms:failed`, `sms:received` (only when incoming
sync is on, sender allowed, and not a sensitive SMS) and `system:ping` (heartbeat). Errors answer
401, 413, 422 or 429 with no detail that helps guessing.

## Status codes used by sends

| Code                                                                                                                                                               | Meaning                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `SMS_SETUP_REQUIRED`                                                                                                                                               | No connected phone for the shop.                                                                    |
| `SMS_SIM_SELECTION_REQUIRED`                                                                                                                                       | Several SIMs and none marked for the shop.                                                          |
| `SMS_RATE_LIMITED`                                                                                                                                                 | Shop or recipient limit reached (60/h, 300/day, 10 per recipient per hour, 6 segments per message). |
| `SMS_DELIVERY_UNKNOWN`                                                                                                                                             | The gateway's answer was lost; reconciliation follows.                                              |
| `SMS_SEND_FAILED`                                                                                                                                                  | Empty text or over 1600 characters, or an unclassified failure.                                     |
| `SMS_DEVICE_OFFLINE`, `SMS_NO_SERVICE`, `SMS_INVALID_RECIPIENT`, `SMS_INSUFFICIENT_CREDIT`, `SMS_PERMISSION_REVOKED`, `SMS_SIM_UNAVAILABLE`, `SMS_PARTIAL_FAILURE` | Reported by the phone or carrier.                                                                   |
