# Android SMS Gateway integration — Phase 0 audit

Audit date: 2026-12-05. Everything below was read from source, not from upstream marketing
material. Where a feature could not be verified it is listed as unverified, not as supported.

## Pinned versions

| Component                                 | Repository                          | Version   | Commit                                     |
| ----------------------------------------- | ----------------------------------- | --------- | ------------------------------------------ |
| Grogoni (base of this work)               | LuckiestManAliveEver/grogoni `main` | —         | `671be8da260f70b0e50e9969e4b5d9baeec8cef2` |
| Android SMS Gateway app                   | `capcom6/android-sms-gateway`       | `v1.79.5` | `e2ee3a9a8288d6e62ee0d7a1e42c1f44abf0118b` |
| SMS Gateway server (private/cloud server) | `android-sms-gateway/server`        | `v1.54.0` | `f07dbc74c353e87a7781203d8af74918aa6784c8` |

Both upstream projects are licensed **Apache-2.0**. Grogoni does not vendor, modify or
redistribute upstream code; it calls the documented HTTP APIs. Attribution is recorded in
`THIRD_PARTY_NOTICES.md`. If Grogoni ever redistributes the APK or the server image, the
Apache-2.0 NOTICE and LICENSE must ship alongside.

These pins are enforced in code: `services/api/src/messaging/sms-gateway/upstream-versions.ts`.

## Upstream findings (verified in source)

### Android app (`v1.79.5`)

- `minSdk 21`, `targetSdk 33` (app/build.gradle). Android 10+ (the Grogoni target range) is covered.
- Permissions: `SEND_SMS`, `RECEIVE_SMS`, `READ_SMS`, `RECEIVE_MMS`, `RECEIVE_WAP_PUSH`,
  `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`, `FOREGROUND_SERVICE`, `RECEIVE_BOOT_COMPLETED`,
  `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `WAKE_LOCK`, `INTERNET`. It does **not** need the default
  SMS role. All runtime permissions are granted by the user on the phone; none can be granted
  silently.
- Background execution: foreground services of type `dataSync` / `connectedDevice` (persistent
  notification), WorkManager workers, boot receiver. Android Doze, battery saver, OEM task killers
  and force-stop can still stop it.
- Three modes: **Cloud server** (`api.sms-gate.app`), **Private server** (self-hosted
  `android-sms-gateway/server`), **Local server** (Ktor HTTP server on the phone, port 8080, Basic
  or JWT auth, plain HTTP).
- Device ↔ server notification: FCM push (via upstream relay) **or** `SSE_ONLY` notification
  channel (GatewaySettings.NotificationChannel). SSE-only avoids the Google/upstream push relay
  at the cost of a persistent connection (battery).
- **Webhooks are sent by the phone itself**, not the server (modules/webhooks/workers). Each body is
  signed when a signing key is configured: `X-Signature = hex(HMAC-SHA256(key, body + X-Timestamp))`,
  `X-Timestamp` = Unix seconds (plugins/PayloadSingingPlugin.kt). Webhook URL must be `https://` or
  `http://127.0.0.1` (WebHooksService.kt). Dates are ISO-8601.
- Webhook events: `sms:received`, `sms:data-received`, `sms:sent`, `sms:delivered`, `sms:failed`,
  `sms:cancelled`, `system:ping`, `mms:received`, `mms:downloaded`, `app:started`, and batch
  variants. Envelope: `{ id, webhookId, event, deviceId, payload }`. Payload: `messageId`, `sender`,
  `recipient`, `simNumber`, `phoneNumber` (deprecated) plus `partsCount`/`sentAt`,
  `deliveredAt`, `failedAt`/`reason`, `message`/`receivedAt`.
- **No sender filtering for incoming SMS.** A `sms:received` webhook forwards _every_ SMS the phone
  receives (OTPs, M-PESA, banking) to the webhook URL. This decides the Phase 9 design.
- Multipart SMS: sent as one logical message (`partsCount` reported). Incoming multipart is
  assembled by Android before the webhook.
- SIM selection: `simNumber` 1–3 (1-based slot); device SIM list exposed on `GET /devices`
  (`simCards[].simNumber`, `slotIndex`, `carrierName`, `iccid`, `phoneNumber`, nullable fields).
- Upstream end-to-end payload encryption (`isEncrypted`, AES-256-CBC/PBKDF2 passphrase on device)
  exists but the passphrase must be entered on the phone. Not used in this integration (see
  "Encryption" below).

### Server (`v1.54.0`)

- **Database: MySQL 8.0.13+ or MariaDB 10.2.7+ only** (configs/config.example.yml, go-sql-driver
  /mysql). It cannot use Neon/Supabase Postgres. A private deployment therefore needs one
  additional, isolated MariaDB instance. Cache/pubsub default to in-memory (`memory://`), so
  Redis is **not** required for a single instance.
- `gateway.mode: private` protects device registration with `GATEWAY__PRIVATE_TOKEN`.
  Private-mode FCM push is relayed through `upstream_url` (`api.sms-gate.app/upstream/v1/push`)
  carrying only the FCM token and an event name, never message content. Use `SSE_ONLY` on phones
  to avoid that relay entirely.
- Third-party API (`/3rdparty/v1`), Basic auth (gateway user login/password) or JWT
  (`/auth/token`, scoped, requires `JWT__SECRET`):
  - `POST /messages` — body `{ id?, textMessage{text}, phoneNumbers[], simNumber?, deviceId?,
ttl?|validUntil?, withDeliveryReport, priority }`. **`id` is client-settable (≤36 chars); a
    duplicate id answers `409 Conflict`** — this is real provider-side idempotency.
  - `GET /messages/{id}` — `MessageState { id, deviceId, state, recipients[{phoneNumber,state,
error}], states{} }`. `ProcessingState`: `Pending`, `Cancelling`, `Cancelled`, `Processed`
    (received by device), `Sent`, `Delivered`, `Failed`.
  - `DELETE /messages/{id}` — cancel while pending.
  - `GET /devices`, `PATCH /devices/{id}` (`Active`/`Disabled`), `DELETE /devices/{id}`.
  - `GET|POST|DELETE /webhooks` — `{ id, url, event, deviceId? }`.
  - `GET|PATCH|PUT /settings` — includes `webhooks.signing_key` (_must not be used with the Cloud
    Server_), `messages.sim_selection_mode`, limits.
  - `GET /inbox`, `POST /inbox/refresh` — server-side inbox export. **Not used** (would import
    history).
- Mobile API: `POST /mobile/v1/device` with the private token creates a **new gateway user** and
  returns `{ login, password }` for it. `GET /mobile/v1/user/code` (Basic auth) issues a
  **one-time code (6 digits, 60 s TTL, OTP module)** that a phone uses to sign in to that user —
  this is the supported short-lived pairing mechanism.
- Message content retention on the server: content is hashed after `messages_hashing.interval`
  and rows are deleted after `messages_cleanup.max_age` (default 720 h). Configure short.

### Battery

Upstream documents no measured battery figures. Expected costs: one foreground service with a
persistent notification; SSE keep-alive every 15 s in `SSE_ONLY` mode, or FCM wake-ups in `AUTO`.
Battery impact must be measured on physical devices (Phase 17, pending).

### APK distribution and signing

Official distribution: GitHub Releases of `capcom6/android-sms-gateway` (signed by upstream) and
upstream's listed stores. Grogoni links to the pinned GitHub release only and never re-signs or
mirrors the APK. Users must allow installation from that source on their phone.

## Grogoni findings

| Area                        | Location                                                        | Finding                                                                                                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static capability flag      | `apps/web/src/messaging/sms-handoff.ts`                         | `smsNativeSendingEnabled = false`; `selectMessageComposerChannel` returns `sms_external_app` whenever SMS is requested.                                                                                                                                               |
| External composer           | `SmsHandoffDialog.tsx`, `openSmsComposer`                       | Opens `sms:` via `window.location.assign` after a multi-step confirmation sheet.                                                                                                                                                                                      |
| Composer                    | `apps/web/src/hooks/useChatComposerState.ts`                    | When the browser is offline the composer **automatically** opens the SMS handoff, using the conversation title as the recipient.                                                                                                                                      |
| Channel gateway             | `services/api/src/messaging/channel-gateway.ts`                 | Provider-neutral adapters (`MessagingChannelAdapter`); `native_sms` adapter backed by `NativeSmsDeviceTransport` (sync `readiness`, sync `queue`).                                                                                                                    |
| First-party Android path    | `cp2/domains/messaging/store.ts` + `apps/android/.../sms/*`     | Device registration (`/v1/devices/native-sms`), command queue `native_sms_device_commands`, result reporting, inbound ingest. Requires the Grogoni Android app holding the **default SMS role**. Inbound SMS are journaled locally and _not_ forwarded automatically. |
| Twilio-style `sms` provider | `external-channel-adapters.ts`                                  | Paid A2P provider (env-configured). Untouched; never auto-selected by the new routing.                                                                                                                                                                                |
| Persistence model           | `cp2/postgres-store.ts`                                         | In-memory domain store with jsonb entity tables. Plus dedicated SQL stores (runtime approvals, WhatsApp device outbox).                                                                                                                                               |
| Secret envelope             | `cp2/secret-box.ts`                                             | AES-256-GCM `v1:` envelope — reused for gateway credentials.                                                                                                                                                                                                          |
| Step-up auth                | `requireRecentlyAuthenticatedSession` (PIN within 15 min)       | Reused for connecting gateways, granting agent SMS authority, raising limits.                                                                                                                                                                                         |
| Agent tools                 | `packages/tool-core` registry + `agent-runtime/capabilities.ts` | `messaging.send` exists (high risk, confirmation). SMS tools are added to the same registry.                                                                                                                                                                          |
| Precedent module            | `services/api/src/messaging/whatsapp-linked/`                   | Self-contained companion integration with own outbox and routes: the template for this module.                                                                                                                                                                        |

## Compatibility matrix

| Capability                           | Existing in Grogoni              | Upstream provides                                           | Adapter needed                        | Status after this work                                                                                                                  |
| ------------------------------------ | -------------------------------- | ----------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Background send without leaving PWA  | No (handoff)                     | Yes (3rdparty `POST /messages`)                             | Android SMS Gateway provider + outbox | Implemented                                                                                                                             |
| Provider idempotency                 | Idempotency key per conversation | Yes (client `id`, 409)                                      | Outbox id = upstream message id       | Implemented                                                                                                                             |
| Delivery status                      | `native_sms` command results     | `sms:sent/delivered/failed` webhooks + `GET /messages/{id}` | State normaliser                      | Implemented (evidence-based)                                                                                                            |
| Incoming SMS                         | First-party app only, local      | `sms:received` webhook, **unfiltered**                      | Signed webhook + allowlist            | Implemented, **off by default**, explicit disclosure                                                                                    |
| Sensitive-message filtering on phone | First-party app does not forward | **No**                                                      | —                                     | Not possible upstream; backend discards before storage, disclosed honestly                                                              |
| Pairing                              | Device session binding           | One-time code (60 s)                                        | Pairing session in Grogoni            | Implemented (private mode)                                                                                                              |
| Multi-device / multi-SIM             | Preferred device, subscriptionId | Devices list, `simNumber` 1–3, SIM metadata                 | Device/SIM sync                       | Implemented                                                                                                                             |
| Cancellation                         | Command cancel on revoke         | `DELETE /messages/{id}`                                     | Outbox cancel                         | Implemented                                                                                                                             |
| Cloud mode                           | —                                | `api.sms-gate.app` (Basic creds from phone)                 | Same client, different base URL       | Implemented behind flag, disclosure required, no webhook signing key upstream → webhook authenticated by per-connection URL secret only |
| Local mode                           | —                                | Plain-HTTP server on phone                                  | —                                     | **Not supported from the PWA** (mixed content, Private Network Access, no TLS). Documented.                                             |
| Agent SMS                            | `messaging.send` (confirm each)  | —                                                           | Delegated grants, limits, audit       | Implemented                                                                                                                             |
| Segment estimation                   | 160-char heuristic               | —                                                           | GSM-7/UCS-2 estimator                 | Implemented                                                                                                                             |

## Security conflicts and resolutions

1. **Unfiltered incoming webhooks** → incoming sync disabled by default; when the owner enables it
   the UI states that the phone sends every incoming SMS to Grogoni; the backend accepts only
   allow-listed senders, discards everything else (including OTP/M-PESA/banking patterns) without
   persisting text, and never forwards it to agents.
2. **Cloud mode cannot use the webhook signing key** → each connection's webhook URL embeds a
   256-bit secret path token (constant-time compared); cloud mode stays behind
   `SMS_GATEWAY_CLOUD_MODE_ENABLED` and an explicit data-processing disclosure.
3. **Custom gateway URLs (SSRF)** → HTTPS only, no credentials in URL, no private/loopback/
   link-local/CGNAT/metadata IPs after DNS resolution, ports 443/8443 only, operator allowlist.
4. **Gateway server private token** → server-side env secret only; never sent to the browser.

## Deployment dependencies

- Private mode: one `android-sms-gateway/server:1.54.0` container + one MariaDB (smallest tier),
  isolated from Neon/Supabase. Not provisioned by this change (requires owner approval and cost
  sign-off). See `deployment.md` in this folder.
- No Redis, no new queue infrastructure: the dispatch outbox is a Postgres table in the existing
  database using `FOR UPDATE SKIP LOCKED`.

## Blockers (not resolvable in code)

- Physical-device, SIM and carrier tests (Safaricom/Airtel) — pending hardware.
- Private gateway server provisioning — pending infrastructure approval.
- Phone-side filtering of sensitive SMS — upstream lacks it; would require an upstream
  contribution or a fork, which this work deliberately avoids.
