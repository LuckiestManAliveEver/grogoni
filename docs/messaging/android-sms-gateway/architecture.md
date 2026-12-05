# Android SMS Gateway companion: architecture

Grogoni can send and receive the shop's ordinary carrier SMS **inside the PWA**, without
opening the phone's SMS app. The SMS is sent in the background by an Android phone running the
open-source [Android SMS Gateway](https://github.com/capcom6/android-sms-gateway) app
(Apache-2.0, upstream app v1.79.5, server v1.54.0; see [audit.md](audit.md)). The companion is
optional. Without it, the existing Grogoni Android app queue and the manual handoff keep working.

Carrier SMS is **not end-to-end encrypted**. Grogoni never says it is.

## Components

```
PWA (apps/web)                         Grogoni API (services/api, Node)            Android phone
──────────────                         ─────────────────────────────────           ─────────────
Composer ──POST /businesses/:id/  ──►  MessagingDomain.sendChannelMessage
           channel-messages             └─ ChannelGateway "native_sms" adapter
                                           ├─ companion ready? ─► SmsGatewayService.enqueue
                                           │                       └─ sms_gateway_outbox (Postgres)
                                           └─ else: Android device command queue (unchanged)
                                        dispatch runner (every 2 s)
                                           claim FOR UPDATE SKIP LOCKED ─► POST /messages ─► gateway server ─► phone ─► SIM
Native companions card ◄─ /v1/sms-gateway/* (owner, PIN step-up)
Delivery label ◄─ smsDeliveryState ◄─ POST /v1/sms-gateway/webhooks/:token ◄─ signed webhook ◄─ phone
```

Source:

| Part                                 | Location                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Provider-neutral transport contract  | `services/api/src/messaging/sms-gateway/provider.ts` (`SmsTransportProvider`)   |
| Upstream HTTP client                 | `services/api/src/messaging/sms-gateway/client.ts`                              |
| Service (pairing, outbox, webhooks)  | `services/api/src/messaging/sms-gateway/service.ts`                             |
| Postgres repository / in-memory repo | `postgres-repository.ts`, `repository.ts`                                       |
| Routes                               | `routes.ts` (registered from `cp2/routes.ts`)                                   |
| Channel adapter hook                 | `cp2/domains/messaging/channel-gateway.ts`, `cp2/domains/messaging/store.ts`    |
| Agent tools                          | `packages/tool-core/src/domains/sms.ts`, `MessagingDomain.executeSmsAgentTool`  |
| Shared contracts, segment estimator  | `packages/shared-types/src/sms-gateway.ts`                                      |
| Web routing policy                   | `apps/web/src/messaging/sms-transport.ts`                                       |
| Native companions card               | `apps/web/src/AndroidSmsGatewayCard.tsx`, `messaging/sms-gateway-card-model.ts` |
| Migration / rollback                 | `infra/db/migrations/147_sms_gateway_companion.sql`, `infra/db/rollbacks/147_…` |

The provider interface does not name Android SMS Gateway. Another transport can implement
`SmsTransportProvider` without touching the messaging domain. No other SMS gateway is bundled.

## Sending path

1. The composer chooses a route with `chooseSmsRoute` (`integrated`, `manual_offer` or
   `unavailable`). `integrated` means the shop's `native_sms` endpoint is available or offline
   (queued). The browser never opens `sms:` on its own. The manual SMS-app route is only an offer
   the person must accept ("Use my phone's SMS app"), and the draft is kept.
2. The API stores the canonical conversation message (status `queued`, `smsDeliveryState
queued`) and an outbox row in the same request. The idempotency key maps to one outbox row,
   so a retried request never creates a second SMS.
3. The dispatch runner claims due rows with `FOR UPDATE SKIP LOCKED` and a 60 s lease. It marks the
   row `dispatching` **before** the HTTP call. The outbox id is sent as the upstream message id,
   so a duplicate POST returns 409 upstream instead of a second SMS.
4. If the response is lost (timeout, network error), the next attempt first looks up the
   message by id (`GET /messages/:id`) and only re-posts if the gateway never saw it. When the state
   cannot be established after the retry budget, the row ends as `delivery_uncertain` and the
   owner chooses whether to retry. Grogoni never resends silently.
5. Signed webhooks (`sms:sent`, `sms:delivered`, `sms:failed`) move the state forward. `delivered`
   is only set from a carrier delivery report.

Retries use exponential backoff with deterministic jitter (5 s base, 10 min cap, 6 attempts),
then dead-letter. Messages expire after 6 h (upstream TTL is 2 min shorter, so the phone never sends
after Grogoni has given up).

## Delivery states

`pending_local → queued → dispatching → accepted_by_gateway → sent → delivered`, with the terminal
states `failed`, `delivery_uncertain`, `cancelled` and `expired`. They map to the canonical message
status (`sending`, `sent`, `delivered`, `failed`). SMS has no read receipts, and no label says
"read".

## Devices and SIMs

A connection can have several phones and each phone several SIMs. The owner marks a preferred
phone and which SIM carries shop messages. If a phone has several SIMs and none is marked, sending
waits for a choice (`choose_sim`). Grogoni never switches SIM, phone or transport on its own, and
never falls back to a paid service.

## Incoming SMS

Off by default for the deployment (`SMS_INCOMING_SYNC_ENABLED`) and for each shop. When on, only
messages from senders the owner allows are synced. One-time codes, mobile money (M-PESA),
banking and account-security SMS are dropped before they are stored (`sensitive-sms.ts`). The
phone's existing SMS history is never imported.

## Ordinary messaging does not use AI

Sending and receiving person-to-person SMS involves no model call. Agents send SMS only through
the `sms.*` tools, under the backend-enforced grants described in [agents.md](agents.md).

## Deployment runtime

The companion needs a long-lived process: the readiness cache, the dispatch and retention interval
runners and the Postgres outbox pool. Today that is the Node API (`services/api/src/index.ts`).
Production's API runs as a Supabase Edge Function. There, `registerCp2Routes` registers the
routes with a disabled service: `/v1/sms-gateway/status` reports `enabled: false`, and
`native_sms` keeps using the Android device queue. Serving the companion from Edge needs
Postgres-backed readiness and Supabase Cron jobs for dispatch and retention. That work is not
done; see [operations.md](operations.md#edge-runtime).
