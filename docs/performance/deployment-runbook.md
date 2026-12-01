# Deploying and rolling back the streaming relay

This covers the Phase 2 change only ([streaming protocol](streaming-protocol.md)). The general
procedure is [Supabase Edge deployment](../deployment/supabase-edge-api.md).

## Order

1. **Apply migration 145 first** (`infra/db/migrations/145_agent_turn_preview.sql`):
   `pnpm db:migrate` with `DIRECT_DATABASE_URL`. It is additive: two columns, one of them nullable,
   and a partial index on a table kept for 7 days. Adding the columns takes a brief `ACCESS EXCLUSIVE` lock on
   `agent_chat_turns` (catalogue-only changes, no table rewrite). Building the index blocks writes
   to that small table while it runs. Run it outside peak hours.
2. **Deploy the Edge function to the candidate slug** (`pnpm deploy:api:supabase --slug=api-candidate`),
   then run `pnpm test:business:supabase` against it.
3. **Check on the candidate:** send an agent message and confirm that
   `GET /v1/ai/turn-stream/:id` ends with `data: {"type":"done"}`. Watch that
   `agent_turn_completed` lines carry `firstTextMs` and `queueWaitMs`.
4. **Deploy the API to production, then the web app** (Vercel). Older web builds keep working
   (see Versioning in the streaming protocol).
5. **After a day,** record p50/p95/p99 of `agent.turn.first_text_ms` by network class in
   [benchmark-results.md](benchmark-results.md).

If the API is deployed before the migration, checkpoint writes fail silently. The stream then
falls back to the isolate's own hub, which is the earlier behaviour. Nothing else depends on the
new columns: completing, failing and queueing turns use the same statements as before.

## Rollback

- **Code:** redeploy the previous Edge function. Rows keep their preview columns, and the old code
  ignores them.
- **Web:** redeploy the previous Vercel build. Old clients do not reconnect and never double text.
- **Schema (only after the code rollback):** `infra/db/rollbacks/145_agent_turn_preview.down.sql`.
  It drops preview text only. No business record, message or reply is stored there, so dropping it
  loses nothing of record.

## What to watch

- PostgreSQL write rate on `agent_chat_turns`: at most 4 updates per second per running turn.
- `agent_turn_failed` rate: it must not change. The checkpoint path cannot fail a turn, because
  its errors are swallowed.
- Edge invocation duration for `/v1/ai/turn-stream/:id`: at most 55 s per connection, plus up to
  6 reconnects per turn.
