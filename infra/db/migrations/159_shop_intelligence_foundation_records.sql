-- Metadata only. No training examples, secrets or model weights are stored here.
create table if not exists cp2_shop_intelligence_foundation_records (
  id text primary key,
  business_id text not null references cp2_businesses(entity_id) on delete cascade,
  created_by_user_id text not null references cp2_users(entity_id) on delete cascade,
  record_type text not null check (record_type in ('READINESS','TRAINING_JOB','LEARNING_CURVE','TEACHER_ASSIGNMENT','MODEL_DEPLOYMENT','MODEL_HEALTH','MAINTENANCE')),
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'type' is not null and data->>'type' = record_type and octet_length(data::text) <= 4096),
  created_at timestamptz not null
);
create index if not exists cp2_shop_intelligence_foundation_scope_idx on cp2_shop_intelligence_foundation_records (business_id, created_at desc, id desc);
create or replace function cp2_shop_intelligence_foundation_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'Shop intelligence foundation records are immutable';
end $$;
drop trigger if exists cp2_shop_intelligence_foundation_immutable_trigger on cp2_shop_intelligence_foundation_records;
create trigger cp2_shop_intelligence_foundation_immutable_trigger before update on cp2_shop_intelligence_foundation_records for each row execute function cp2_shop_intelligence_foundation_immutable();
revoke all on cp2_shop_intelligence_foundation_records from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on cp2_shop_intelligence_foundation_records from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on cp2_shop_intelligence_foundation_records from authenticated'; end if;
end
$roles$;
