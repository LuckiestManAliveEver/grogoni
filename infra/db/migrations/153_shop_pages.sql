-- Shop pages (docs/commerce/shop-pages.md): a weekly report or stock count a shop's helpers make,
-- opened by anyone holding its link. One row per page: its snapshot (totals and product counts,
-- never a customer's name) and the sha256 of its current link token. The token is never stored.
create table if not exists cp2_shop_pages (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_shop_pages_identity check (entity_id = record ->> 'id'),
  constraint cp2_shop_pages_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_shop_pages_business_idx on cp2_shop_pages (business_id);

revoke all on cp2_shop_pages from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_shop_pages from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_shop_pages from authenticated';
  end if;
end
$roles$;

comment on table cp2_shop_pages is
  'Shop pages: snapshot and the hash of the link token. No token in clear text, no customer names.';
