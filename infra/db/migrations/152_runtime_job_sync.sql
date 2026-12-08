alter table account_sync_changes
  drop constraint if exists account_sync_changes_collection_check;

alter table account_sync_changes
  add constraint account_sync_changes_collection_check
  check (collection in (
    'session_context', 'shops', 'conversations', 'conversation_messages',
    'conversation_participants', 'conversation_typing', 'runtime_jobs'
  ));
