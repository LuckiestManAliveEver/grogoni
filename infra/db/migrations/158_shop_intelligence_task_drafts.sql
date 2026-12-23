-- Draft task definitions are inert until validated and activated by a later lifecycle.
create table if not exists cp2_shop_intelligence_task_drafts (
  entity_id text primary key,
  business_id text not null references cp2_businesses(entity_id) on delete cascade,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamptz not null default now(),
  constraint cp2_shop_task_identity check (record ->> 'id' is not null and record ->> 'id' = entity_id and record ->> 'businessId' is not null and record ->> 'businessId' = business_id),
  constraint cp2_shop_task_draft_status check (record ->> 'status' is not null and record ->> 'status' = 'DRAFT'),
  constraint cp2_shop_task_key check (record ->> 'taskKey' is not null and record ->> 'taskKey' ~ '^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$'),
  constraint cp2_shop_task_version check (record ? 'version' and jsonb_typeof(record -> 'version') = 'number' and (record ->> 'version')::numeric between 1 and 1000000 and trunc((record ->> 'version')::numeric) = (record ->> 'version')::numeric)
);
create unique index if not exists cp2_shop_task_drafts_version_idx on cp2_shop_intelligence_task_drafts (business_id, (record ->> 'taskKey'), ((record ->> 'version')::integer));
revoke all on cp2_shop_intelligence_task_drafts from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on cp2_shop_intelligence_task_drafts from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on cp2_shop_intelligence_task_drafts from authenticated'; end if;
end
$roles$;

create or replace function cp2_shop_task_draft_immutable() returns trigger language plpgsql as $$
begin
  if new.record is distinct from old.record or new.business_id is distinct from old.business_id then
    raise exception 'Shop task draft versions are immutable';
  end if;
  return new;
end $$;
drop trigger if exists cp2_shop_task_draft_immutable_trigger on cp2_shop_intelligence_task_drafts;
create trigger cp2_shop_task_draft_immutable_trigger before update on cp2_shop_intelligence_task_drafts for each row execute function cp2_shop_task_draft_immutable();
