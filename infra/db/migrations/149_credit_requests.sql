-- Pay later (mkopo): a customer asks a shop for time to pay (docs/commerce/credit-requests.md).
-- One row per request: amount, promised pay-by date, status and who decided. Ids and amounts only:
-- no phone number or message text.
create table if not exists cp2_credit_requests (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_credit_requests_identity check (entity_id = record ->> 'id'),
  constraint cp2_credit_requests_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_credit_requests_business_idx on cp2_credit_requests (business_id);

revoke all on cp2_credit_requests from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_credit_requests from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_credit_requests from authenticated';
  end if;
end
$roles$;

comment on table cp2_credit_requests is
  'Pay-later requests: amount, pay-by date, status and decision. Ids and amounts only.';
