-- Marketplace advertising statuses distributed by Grogoni Shop (docs/marketplace/advertising.md).
-- One row per 12-hour UTC cycle: the shared batch of at most 10 placements every homepage feed
-- shows. Written once, on first use in a cycle, with `on conflict do nothing`, so concurrent
-- isolates, retries and restarts agree on a single batch. Placements hold only IDs
-- ({productId, businessId}); every read re-checks them against the live records. Additive.
create table if not exists marketplace_ad_cycles (
  cycle_id text primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  placements jsonb not null default '[]'::jsonb check (jsonb_typeof(placements) = 'array'),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists marketplace_ad_cycles_ends_at on marketplace_ad_cycles (ends_at);
