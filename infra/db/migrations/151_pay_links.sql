-- Pay links (docs/commerce/pay-links.md): a shop sends a link so anyone holding it can pay one
-- confirmed invoice by M-Pesa. One row per link: invoice, expiry, and the sha256 of its token.
-- The token itself is never stored.
create table if not exists cp2_pay_links (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_pay_links_identity check (entity_id = record ->> 'id'),
  constraint cp2_pay_links_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_pay_links_business_idx on cp2_pay_links (business_id);

revoke all on cp2_pay_links from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_pay_links from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_pay_links from authenticated';
  end if;
end
$roles$;

comment on table cp2_pay_links is
  'Pay links: invoice, expiry and the hash of the link token. No token in clear text.';
