-- Only policy metadata; no model weights, training examples or credentials.
create table if not exists cp2_shop_intelligence_policies (
  entity_id text primary key,
  business_id text not null references cp2_businesses(entity_id) on delete cascade,
  account_id text,
  user_id text,
  parent_id text,
  record jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint cp2_shop_intelligence_policy_identity check (entity_id = business_id and record ->> 'id' is not null and record ->> 'id' = business_id and record ->> 'businessId' is not null and record ->> 'businessId' = business_id),
  constraint cp2_shop_intelligence_policy_currency check (record ->> 'currency' is not null and record ->> 'currency' = 'KES'),
  constraint cp2_shop_intelligence_policy_authorization check (
    not (record ? 'automaticLearningAuthorized') or (
      jsonb_typeof(record -> 'automaticLearningAuthorized') = 'boolean' and
      (record ->> 'automaticLearningAuthorized' = 'false' or (
        record ? 'authorizationUpdatedAt' and jsonb_typeof(record -> 'authorizationUpdatedAt') = 'string' and
        length(record ->> 'authorizationUpdatedAt') > 0 and
        record ? 'authorizationUpdatedByUserId' and jsonb_typeof(record -> 'authorizationUpdatedByUserId') = 'string' and
        length(trim(record ->> 'authorizationUpdatedByUserId')) > 0
      ))
    )
  ),
  constraint cp2_shop_intelligence_policy_budget check (record ? 'monthlyBudgetMinor' and jsonb_typeof(record -> 'monthlyBudgetMinor') = 'number' and (record ->> 'monthlyBudgetMinor')::numeric between 0 and 100000000 and trunc((record ->> 'monthlyBudgetMinor')::numeric) = (record ->> 'monthlyBudgetMinor')::numeric)
);
-- Existing shops start with a zero budget; this neither authorizes nor starts training.
insert into cp2_shop_intelligence_policies (entity_id, business_id, account_id, user_id, parent_id, record)
select entity_id, entity_id, null, null, null,
  jsonb_build_object('id', entity_id, 'businessId', entity_id, 'monthlyBudgetMinor', 0,
    'currency', 'KES', 'automaticLearningAuthorized', false, 'authorizationUpdatedAt', null,
    'authorizationUpdatedByUserId', null, 'updatedByUserId', null, 'updatedAt', null)
from cp2_businesses
on conflict (entity_id) do nothing;

revoke all on cp2_shop_intelligence_policies from public;
do $roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on cp2_shop_intelligence_policies from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on cp2_shop_intelligence_policies from authenticated'; end if;
end
$roles$;
