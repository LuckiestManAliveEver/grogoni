-- Shop books (docs/agents/shop-erp-tools.md): the back-office records a retail shop keeps beside
-- sales, payments and purchases. One row per record, told apart by record ->> 'kind': sale_return,
-- expense, supplier_payment, goods_received, stock_loss, reorder_level, cash_close.
create table if not exists cp2_shop_books (
  entity_id text primary key,
  business_id text,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_shop_books_identity check (entity_id = record ->> 'id'),
  constraint cp2_shop_books_scope check (
    business_id is not null and business_id = record ->> 'businessId'
  )
);

create index if not exists cp2_shop_books_business_idx on cp2_shop_books (business_id);

revoke all on cp2_shop_books from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cp2_shop_books from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on cp2_shop_books from authenticated';
  end if;
end
$roles$;

comment on table cp2_shop_books is
  'Shop back-office records: returns, expenses, supplier payments, stock losses, cash closings.';
