-- Streamed reply previews across Edge isolates (docs/performance/streaming-protocol.md). The isolate
-- that runs an agent turn copies the reply text so far to its row a few times a second; a
-- GET /v1/ai/turn-stream/:turnId served by another isolate relays it. Additive and nullable: an
-- API without this migration simply never writes or reads these columns' values.
alter table agent_chat_turns add column if not exists preview_text text;
alter table agent_chat_turns add column if not exists preview_seq integer not null default 0;
-- The relay finds a turn by the client's stream id within its own account.
create index if not exists agent_chat_turns_stream on agent_chat_turns (account_id, stream_turn_id)
where stream_turn_id is not null;
