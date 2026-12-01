-- Deploy an API without the preview relay first: it still names these columns.
drop index if exists agent_chat_turns_stream;
alter table agent_chat_turns drop column if exists preview_seq;
alter table agent_chat_turns drop column if exists preview_text;
