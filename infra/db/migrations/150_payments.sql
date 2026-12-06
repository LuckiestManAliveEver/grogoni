-- Payments (docs/commerce/payments.md): how each shop takes money from buyers, and its M-Pesa
-- STK push requests.
--
-- cp2_payment_settings: one row per shop. The till or paybill number, and the shop's own Daraja
-- app keys as AES-256-GCM envelopes (secret-box.ts), never in clear text.
create table if not exists cp2_payment_settings (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_payment_settings_identity check (entity_id = record ->> 'id'),
  constraint cp2_payment_settings_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_payment_settings_business_idx on cp2_payment_settings (business_id);

revoke all on cp2_payment_settings from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_payment_settings from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_payment_settings from authenticated';
  end if;
end
$roles$;

comment on table cp2_payment_settings is
  'A shops M-Pesa till or paybill, encrypted Daraja keys, and pay-on-delivery / pay-later choices.';

-- cp2_mpesa_payments: one row per STK push: amount, masked phone, status, M-Pesa receipt, and a
-- hash of the one-time callback token. The full phone number is not kept.
create table if not exists cp2_mpesa_payments (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_mpesa_payments_identity check (entity_id = record ->> 'id'),
  constraint cp2_mpesa_payments_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_mpesa_payments_business_idx on cp2_mpesa_payments (business_id);

revoke all on cp2_mpesa_payments from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_mpesa_payments from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_mpesa_payments from authenticated';
  end if;
end
$roles$;

comment on table cp2_mpesa_payments is
  'M-Pesa STK push requests and results. Masked phone, hashed callback token.';
