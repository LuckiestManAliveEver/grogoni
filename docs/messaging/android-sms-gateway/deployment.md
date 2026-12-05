# Android SMS Gateway companion: deployment

No private server has been provisioned. The private gateway server and its database are new
infrastructure and need the owner's approval and a cost sign-off before anyone creates them.
Neon and Supabase stay as they are. The gateway cannot use them, because it supports only
MySQL/MariaDB.

## Production state

Since 2026-12-05, production (Supabase Edge) runs **cloud mode** at the owner's request. Migration
147 is applied, and these Edge Function secrets are set:

| Secret                                                                                                                                                                                 | Value                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `SMS_GATEWAY_ENABLED`, `SMS_GATEWAY_CLOUD_MODE_ENABLED`, `SMS_BACKGROUND_DISPATCH_ENABLED`, `SMS_INCOMING_SYNC_ENABLED`, `SMS_AGENT_DISPATCH_ENABLED`, `SMS_EXTERNAL_FALLBACK_ENABLED` | `true`                    |
| `SMS_GATEWAY_PRIVATE_MODE_ENABLED`                                                                                                                                                     | `false`                   |
| `SMS_GATEWAY_PUBLIC_API_URL`                                                                                                                                                           | `https://grogoni.com/api` |

Gateway credentials and stored text are encrypted with a dedicated `SMS_GATEWAY_CREDENTIAL_KEY`,
set as an Edge secret and as the GitHub Actions secret of the same name, which the scheduled
purge jobs need to clean up at the gateway before erasing. It was introduced before any phone
was connected, so nothing was ever sealed with the `AUTH_TOKEN_ENCRYPTION_KEY` fallback. Rotating
it makes existing connections unreadable: owners would have to reconnect. Supabase Cron runs `sms_gateway_dispatch` every 15 s and
`sms_gateway_retention` at :35.

- **Changing these values.** `pnpm deploy:api:supabase` neither sets nor clears `SMS_*` secrets, so
  change them through the Supabase secrets API or dashboard. A deploy keeps them as they are.
- **Incoming sync and agent sending.** They were turned on before the physical-device tests in
  [testing.md](testing.md) ran. That was the owner's decision, which departs from the rollout order
  in [operations.md](operations.md). Each shop still opts in to incoming sync, and agents still
  need a grant per shop.

## Modes

| Mode    | Server                                       | When                                                                                         | Flag                               |
| ------- | -------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------- |
| Private | Your own `android-sms-gateway/server` 1.54.0 | Preferred. Message text goes only through infrastructure you run.                            | `SMS_GATEWAY_PRIVATE_MODE_ENABLED` |
| Cloud   | Upstream's hosted `api.sms-gate.app`         | Optional. The owner sees a third-party disclosure and enters their own credentials.          | `SMS_GATEWAY_CLOUD_MODE_ENABLED`   |
| Local   | Not offered                                  | The app's LAN server is plain HTTP on the phone and cannot be reached securely from the API. | —                                  |

Custom gateway URLs must be HTTPS on port 443 or 8443, carry no credentials, and resolve to a
public address. The operator allowlist (`SMS_GATEWAY_ALLOWED_HOSTS`) is checked after DNS
resolution (`url-guard.ts`).

## Private server

One gateway container plus one small MariaDB, isolated from the Grogoni databases. A single
instance needs no Redis, because cache and pub/sub default to in-memory.

Example `docker-compose.yml`. Check the variable names against upstream's
`configs/config.example.yml` for the pinned version before you use it:

```yaml
services:
  sms-gateway:
    image: ghcr.io/android-sms-gateway/server:1.54.0
    restart: unless-stopped
    environment:
      GATEWAY__MODE: private
      GATEWAY__PRIVATE_TOKEN: ${SMS_GATEWAY_PRIVATE_TOKEN} # from a secret manager
      DATABASE__HOST: db
      DATABASE__PORT: "3306"
      DATABASE__USER: sms
      DATABASE__PASSWORD: ${SMS_DB_PASSWORD}
      DATABASE__DATABASE: sms
    depends_on: [db]
    # Put a TLS-terminating proxy in front; expose only HTTPS.
  db:
    image: mariadb:11
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: sms
      MARIADB_USER: sms
      MARIADB_PASSWORD: ${SMS_DB_PASSWORD}
      MARIADB_RANDOM_ROOT_PASSWORD: "1"
    volumes: [sms-db:/var/lib/mysql]
volumes:
  sms-db: {}
```

Cost drivers, with no figures assumed: one small always-on container, one small MariaDB with
backups, a TLS endpoint, and the carrier's normal SMS charges on the shop's own SIM. Get a quote
from the chosen host before provisioning. Grogoni provisions nothing automatically and has no
paid fallback.

Phones should use the `SSE_ONLY` notification channel. It avoids upstream's FCM push relay, which
carries only a push token and an event name, never message text. It costs some battery.

## Grogoni API configuration

Set in the API environment (see `.env.example`). Every flag defaults to off:

| Variable                                       | Purpose                                                                                  |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `SMS_GATEWAY_ENABLED`                          | Master switch. Off means every other flag is off.                                        |
| `SMS_GATEWAY_PRIVATE_MODE_ENABLED` / `_CLOUD_` | Which modes the card offers.                                                             |
| `SMS_BACKGROUND_DISPATCH_ENABLED`              | Runs the outbox dispatcher. Off means sends queue but do not go out.                     |
| `SMS_INCOMING_SYNC_ENABLED`                    | Allows shops to turn on incoming sync.                                                   |
| `SMS_AGENT_DISPATCH_ENABLED`                   | Allows agent `sms.send`/`sms.reply` under grants.                                        |
| `SMS_EXTERNAL_FALLBACK_ENABLED`                | Shows the manual SMS-app offer (default on).                                             |
| `SMS_GATEWAY_PRIVATE_BASE_URL`                 | `https://…/api/3rdparty/v1` of the private server.                                       |
| `SMS_GATEWAY_PRIVATE_SERVER_URL`               | URL the phone uses (defaults to the base URL without `/3rdparty/v1`).                    |
| `SMS_GATEWAY_PRIVATE_TOKEN`                    | The server's `GATEWAY__PRIVATE_TOKEN`. Secret.                                           |
| `SMS_GATEWAY_PUBLIC_API_URL`                   | Public HTTPS origin of the API, for webhook URLs.                                        |
| `SMS_GATEWAY_CREDENTIAL_KEY`                   | Envelope key for stored gateway credentials (falls back to `AUTH_TOKEN_ENCRYPTION_KEY`). |
| `SMS_GATEWAY_ALLOWED_HOSTS`                    | Extra allowed gateway hostnames.                                                         |
| `SMS_GATEWAY_DISPATCH_INTERVAL_MS`             | Dispatcher tick (default 2000, minimum 500).                                             |

Production requires the Postgres outbox: the Node API refuses to start with the companion
enabled and no database pool.

## Database

Apply `infra/db/migrations/147_sms_gateway_companion.sql`. To roll back, run
`infra/db/rollbacks/147_sms_gateway_companion.down.sql`, but turn `SMS_GATEWAY_ENABLED` off first.
Rolling back drops the outbox and audit tables. The migration was applied twice, rolled back and
reapplied against a local PostgreSQL 16.

## Runtime

- Node API: the dispatch and retention runners start with the API when the flags are on.
- Supabase Edge (production): set the same variables as Edge Function secrets, then run
  `pnpm jobs:schedule:supabase` so Supabase Cron calls `sms_gateway_dispatch` (every 15 s) and
  `sms_gateway_retention` (hourly). Both jobs report `disabled` while their flags are off.
