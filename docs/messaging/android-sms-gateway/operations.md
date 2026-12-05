# Android SMS Gateway companion: operations

## Rollout

Every flag defaults to off (`config.ts`). Suggested order, one step at a time, watching
`/v1/sms-gateway/metrics` and the audit trail after each:

1. Apply migration 147. Nothing changes for users.
2. Provision the private server (after approval). Set `SMS_GATEWAY_PRIVATE_*`,
   `SMS_GATEWAY_PUBLIC_API_URL` and `SMS_GATEWAY_CREDENTIAL_KEY`.
3. `SMS_GATEWAY_ENABLED=true`, `SMS_GATEWAY_PRIVATE_MODE_ENABLED=true`. Owners can pair phones;
   sends queue but stay put.
4. `SMS_BACKGROUND_DISPATCH_ENABLED=true`, then `pnpm jobs:schedule:supabase` on Edge.
5. `SMS_INCOMING_SYNC_ENABLED=true`, after the physical-device tests in [testing.md](testing.md)
   pass. Each shop still opts in.
6. `SMS_AGENT_DISPATCH_ENABLED=true`, last. Agents still need a grant per shop.
7. `SMS_GATEWAY_CLOUD_MODE_ENABLED` only if a cloud option is wanted.

## Rollback

- **Fast:** `SMS_BACKGROUND_DISPATCH_ENABLED=false` stops sends going out. Queued rows wait and
  expire after 6 h. `SMS_GATEWAY_ENABLED=false` turns the companion off entirely, and `native_sms`
  falls back to the Android device queue. The card shows "SMS sending from Grogoni is off".
- **Agents only:** `SMS_AGENT_DISPATCH_ENABLED=false`, or the owner's emergency stop.
- **Schema:** with the companion off, run `infra/db/rollbacks/147_sms_gateway_companion.down.sql`.
  This deletes the outbox, grants and audit rows. Canonical conversation messages stay.

## Troubleshooting

| Symptom                                     | Check                                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Card says "SMS sending from Grogoni is off" | `SMS_GATEWAY_ENABLED` and a mode flag are set where the API runs (Node env or Edge Function secrets).                                |
| Pairing never completes                     | The phone uses the server URL shown on the card, in Private server mode, with internet; the code is fresh (it changes every minute). |
| "SMS phone is offline"                      | Open the app on the phone; turn off battery optimisation for it; check data. Sends wait in Grogoni.                                  |
| Stuck at "Phone has it"                     | The phone took the message but has not reported sending: SIM credit, signal, SMS permission.                                         |
| "May not have sent"                         | The gateway's answer was lost and reconciliation could not tell. The owner chooses Retry (may duplicate) or Mark as failed.          |
| Never "Delivered"                           | The carrier sends no delivery reports for this route; "Sent by phone" is the last state.                                             |
| Webhooks 401                                | Server clock skew over 5 min, or secrets rotated; reconnect or rotate from the card.                                                 |
| Sends refused with `SMS_RATE_LIMITED`       | Shop limits (60/h, 300/day, 10 per recipient per hour).                                                                              |
| `SMS_SIM_SELECTION_REQUIRED`                | Mark the shop SIM on the card.                                                                                                       |

Logs carry event names (`sms_gateway.*`) and ids, never message text or credentials.

## Low-end Android

- PWA: the card is lazy-loaded only on the owner's settings page. It polls only while pairing
  (every 3 s) and stops on success or unmount. The composer adds a segment estimate only for SMS.
  Bundle budgets still pass (initial JS 104.30 KiB).
- Phone: the gateway app runs one foreground service. `SSE_ONLY` keeps a connection open (more
  battery, no Google relay); `AUTO` uses FCM wake-ups (less battery). Exempt the app from
  battery optimisation, or Android may stop it and sends will wait. Upstream publishes no
  battery measurements, and none have been taken here yet.

## Edge runtime

The production API is a Supabase Edge Function, and the companion works there (see
[architecture.md](architecture.md#deployment-runtime)). After changing flags, re-run
`pnpm jobs:schedule:supabase` so the SMS jobs are scheduled. Queue waits on Edge include up to
15 s for the next `sms_gateway_dispatch` run; `/v1/sms-gateway/metrics` reports measured
`queue_wait` percentiles per isolate. Edge's latency figures cover only the requests that
isolate served.
