# Deploying Grogoni

| Part     | Runs on                                             | Released by                                              |
| -------- | --------------------------------------------------- | -------------------------------------------------------- |
| Web app  | Vercel, static build of `apps/web`                  | Every push to `main`, automatically                      |
| API      | Supabase Edge function `api`                        | `deploy-api.yml` when enabled, else by hand              |
| Database | Neon PostgreSQL, Ohio (`us-east-2`)                 | `pnpm db:migrate`, first step of an API release          |
| Jobs     | Supabase Cron; purge, health and backups on Actions | `pnpm jobs:schedule:supabase --apply`; workflow switches |

Vercel forwards `/api` to the function, so cookies stay first-party. The full API reference is
[Supabase Edge API](docs/deployment/supabase-edge-api.md). Render, Railway and the separate inference
service are retired.

## Release order

**Database, then API, then web app.** The web app publishes itself on merge, so the API must not lag.

### Automatic (recommended)

`.github/workflows/deploy-api.yml` runs after CI passes on `main`: it migrates, deploys a candidate, runs
a live business test against it, and only then replaces production. It is **off** until configured, and
while off every run shows as "skipped". In the repository's Actions settings set:

| Kind     | Name                             | Value                                                   |
| -------- | -------------------------------- | ------------------------------------------------------- |
| Secret   | `SUPABASE_ACCESS_TOKEN`          | Supabase personal access token                          |
| Secret   | `PRODUCTION_DATABASE_URL`        | Neon pooled address (the maintenance jobs use it too)   |
| Secret   | `PRODUCTION_DIRECT_DATABASE_URL` | Neon direct address; migrations need it                 |
| Variable | `VOICE_CALL_ROLLOUT`             | `off`, `on` or a percentage such as `5%`                |
| Variable | `API_AUTO_DEPLOY_ENABLED`        | `true`, set last; a **repository** variable, not secret |

Before it changes anything, the run checks that both addresses lead to the same database and that it
already holds shops and the hand-applied migration 108, and stops if not.

Then run **Deploy API** by hand from the Actions tab once. Type secrets into GitHub's own settings; never
put them in a chat, a commit or a `VITE_*` variable, which every visitor can read.

### By hand

With the same values in the ignored `.env.local`, Docker running and the Supabase CLI installed:

```bash
pnpm db:migrate
pnpm deploy:api:supabase --slug=api-candidate
pnpm test:business:supabase        # against the candidate
pnpm deploy:api:supabase
pnpm health:connected              # the live site, API and database together
```

## Web app on Vercel

Root directory: the repository root. `vercel.json` holds the build, headers and rewrites; clear any
dashboard override of the build command. Environment variables:

```text
VITE_API_BASE_URL=/api
VITE_API_URL=/api
VITE_DEPLOYMENT_ENV=production
```

The build fails without an API address rather than guess one. Keep database and provider secrets out of
this project.

## Knowing production is behind

**Scheduled Database Maintenance** compares production with the migrations on `main`. If any was never
applied, the health, shop-purge and account-purge jobs fail and name it. Follow the release order; do not
silence the job. The account purge carries out people's deletion requests, so treat its failure as urgent.

## Going back

- Web app: promote the previous deployment in Vercel.
- API: redeploy from the previous commit.
- Database: each migration has a matching file in `infra/db/rollbacks`. Take a backup first
  ([backups](docs/deployment/neon-supabase-backups.md)).

## Hosting the API elsewhere

The same API also runs as an ordinary Node service (`pnpm --filter @grogoni/api build`, then `start`)
against any PostgreSQL. Production does not use this. Keep the existing authentication and encryption
secrets, or people are signed out and saved connections cannot be read. Passkeys need
`WEBAUTHN_RP_ID=grogoni.com`, the real domain; any other value makes existing passkeys unusable.
