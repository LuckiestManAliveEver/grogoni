-- Usage is committed after successful calls. Reservations make quota checks atomic while the
-- provider call runs without a database connection; abandoned reservations expire.
create table voice_usage (
  account_id uuid not null references accounts(id) on delete cascade,
  usage_day date not null,
  seconds integer not null default 0 check (seconds >= 0),
  characters integer not null default 0 check (characters >= 0),
  reserved_seconds integer not null default 0 check (reserved_seconds >= 0),
  reserved_characters integer not null default 0 check (reserved_characters >= 0),
  primary key (account_id, usage_day)
);

create table voice_usage_reservations (
  id uuid primary key,
  account_id uuid not null,
  usage_day date not null,
  seconds integer not null check (seconds >= 0),
  characters integer not null check (characters >= 0),
  expires_at timestamptz not null,
  foreign key (account_id, usage_day) references voice_usage(account_id, usage_day) on delete cascade
);
create index voice_usage_reservations_expiry_idx
  on voice_usage_reservations (account_id, usage_day, expires_at);
