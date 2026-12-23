-- Storefront wants (docs/frontend/market.md, "Selling"): what a shopper in the market asked a shop
-- for that the shop does not list. One row per shopper, words and day. The shopper is kept only
-- as a hash of the storefront visitor and the day; the shop sees the words and a count.
create table if not exists cp2_public_storefront_wants (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_public_storefront_wants_identity check (entity_id = record ->> 'id'),
  constraint cp2_public_storefront_wants_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_public_storefront_wants_business_idx
  on cp2_public_storefront_wants (business_id);

revoke all on cp2_public_storefront_wants from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_public_storefront_wants from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_public_storefront_wants from authenticated';
  end if;
end
$roles$;

comment on table cp2_public_storefront_wants is
  'Market shoppers'' asks a shop does not list: words and a daily shopper hash, never who.';
