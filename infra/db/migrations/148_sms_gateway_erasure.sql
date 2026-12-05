-- Account and shop purges erase SMS companion rows by shop (business_id) and by connection
-- (docs/messaging/android-sms-gateway/security.md#erasure). Migration 147 indexes the outbox for
-- both; these cover grants and the audit trail, so the daily purge under the Edge store lock is
-- an index lookup rather than a sequential scan as the tables grow.
-- 147 indexes grants by account only while unrevoked; erasure deletes revoked ones too.
create index if not exists sms_agent_grants_account_all_idx on sms_agent_grants (account_id);
create index if not exists sms_agent_grants_business_idx on sms_agent_grants (business_id);
create index if not exists sms_agent_grants_connection_idx on sms_agent_grants (connection_id);
create index if not exists sms_gateway_audit_business_idx
  on sms_gateway_audit_events (business_id) where business_id is not null;
create index if not exists sms_gateway_audit_connection_idx
  on sms_gateway_audit_events (connection_id) where connection_id is not null;
create index if not exists sms_delivery_events_outbox_idx
  on sms_delivery_events (outbox_id) where outbox_id is not null;

-- Running totals of what account purges erased, per deletion request, written in the same
-- transaction as the deletes. The deletion proof's SMS receipt is read from here, so a purge
-- whose proof was not saved (the store save failed after the SMS rows were gone) cannot later
-- report less than was actually erased or abandoned. Counts only: no phone number, no text, no
-- account id.
create table if not exists sms_erasure_tallies (
  request_id text primary key,
  counts jsonb not null,
  updated_at timestamptz not null default now()
);
do $roles$
begin
  revoke all on sms_erasure_tallies from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on sms_erasure_tallies from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on sms_erasure_tallies from authenticated;
  end if;
end
$roles$;
