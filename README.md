# Grogoni

A voice-first market for small shops in East Africa, starting with Kenya. Shoppers walk a 3D market,
ask for goods in Kiswahili, English or Sheng, and send orders to real shops. Shopkeepers open the same
app behind their own counter and run the shop by talking: orders, stock, shelves, customers and the
day's count. Agents do the work; people say yes before anything that matters happens.

Live at [grogoni.com](https://grogoni.com). It is an installable web app (PWA) with an Android shell.

## What it is made of

| Piece        | What it does                                                              | Where                                                                           |
| ------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Market       | The home (`/`) for shoppers and shopkeepers: 3D, voice, orders            | `apps/web/src/market`, [doc](docs/frontend/market.md)                           |
| Conversation | Chats, the seller canvas, settings, stock, invoices; a panel over it      | `apps/web/src`, [doc](docs/frontend/frontend.md)                                |
| API          | Accounts, shops, catalogue, orders, messaging, agents and their approvals | `services/api`, `supabase/functions/api`                                        |
| Agents       | Tools with owner approval, receipts and undo                              | [jobs](docs/agents/agent-jobs.md), [limits](docs/agents/delegated-authority.md) |
| Channels     | WhatsApp (OpenClaw), SMS, email and others in one inbox                   | `integrations/`, [doc](docs/architecture/omnichannel-messaging-gateway.md)      |
| Deliveries   | Orders pooled along a road until a lorry is worth sending                 | [doc](docs/architecture/corridor-fulfillment.md)                                |
| Data         | PostgreSQL migrations and rollbacks                                       | `infra/db`                                                                      |

The market never moves money. An order is a request to the shop; payment is a separate, confirmed step
that goes straight to the shop ([payments](docs/commerce/payments.md)).

```text
Phone or browser ── Vercel (web app) ── /api ── Supabase Edge function ── Neon PostgreSQL
                                                      └── model, voice and channel providers
```

## Run it

Needs Node 22.24.0 (see `.nvmrc`) and pnpm 10.28.2. No database, keys or accounts:

```bash
pnpm install
pnpm dev:local     # web http://localhost:5173, API http://127.0.0.1:4000, data in memory
```

Agents answer only once a model is configured; everything else works without one. For stored data, copy
`.env.local.example` to `.env.local`, run `pnpm dev:stack` for PostgreSQL, then `pnpm db:migrate` and
`pnpm dev`. `pnpm local:doctor` says what is missing. The API refuses to start with a retired cloud
setting in the environment (`ANTHROPIC_BASE_URL` is one) and names it.

## Check it

```bash
pnpm run ci          # format, lint, types, unit tests, boundaries, bundle budgets
pnpm test:postgres   # needs CP2_POSTGRES_TEST_DATABASE_URL
pnpm test:ui-cert    # every browser spec; needs: pnpm exec playwright install chromium
```

CI runs all three, plus the Android build and an emulator run.

## Release it

Merging to `main` publishes the web app. The API and database follow only when
[automatic API deployment](deployment.md#release-order) is on; otherwise someone must release them, or
the web app calls an API that is not there yet. Read [deployment.md](deployment.md) first.

What is ready, what is not, and what only the owner can do: [production readiness](docs/production-readiness.md).
All documentation: [docs/README.md](docs/README.md).
