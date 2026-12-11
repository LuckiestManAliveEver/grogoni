-- A shop owner's own model key (docs/agents/own-model-key.md). One row per shop, holding
-- the key only as an AES-256-GCM envelope ("v1:..."), its last four characters and whether the
-- owner turned it on. The key in clear text is never stored or returned.
create table if not exists cp2_own_model_keys (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_own_model_keys_identity check (entity_id = record ->> 'id'),
  constraint cp2_own_model_keys_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_own_model_keys_business_idx on cp2_own_model_keys (business_id);

-- The key is only ever stored sealed.
alter table cp2_own_model_keys drop constraint if exists cp2_own_model_keys_sealed;
alter table cp2_own_model_keys add constraint cp2_own_model_keys_sealed
  check (record ->> 'secret' like 'v1:%');

revoke all on cp2_own_model_keys from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_own_model_keys from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_own_model_keys from authenticated';
  end if;
end
$roles$;

comment on table cp2_own_model_keys is
  'Shop owners'' own model keys, sealed (AES-256-GCM). Never a key in clear text.';
