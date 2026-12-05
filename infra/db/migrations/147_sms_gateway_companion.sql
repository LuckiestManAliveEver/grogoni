-- Android SMS Gateway native companion (docs/messaging/android-sms-gateway/architecture.md).
-- Extends the existing native_sms channel: canonical messages stay in cp2_conversation_messages;
-- these tables hold the companion connection, its devices/SIMs, a transactional dispatch outbox,
-- provider event dedup, delegated agent grants and an audit trail.
-- Secrets are stored only as AES-256-GCM envelopes (credential_envelope, payload_envelope).
-- Columns used for routing, uniqueness and tenant isolation are real columns; the remaining
-- descriptive fields live in `record`.

create table if not exists sms_gateway_connections (
  id uuid primary key,
  account_id text not null,
  business_id text,
  provider text not null default 'android_sms_gateway' check (provider = 'android_sms_gateway'),
  mode text not null check (mode in ('private', 'cloud')),
  state text not null check (state in (
    'not_connected', 'installation_required', 'permission_required', 'pairing', 'connected',
    'device_offline', 'gateway_unavailable', 'permission_revoked', 'reauthentication_required',
    'disconnected'
  )),
  credential_envelope text not null check (credential_envelope like 'v1:%'),
  credential_version integer not null default 1 check (credential_version >= 1),
  credential_rotated_at timestamptz not null,
  webhook_token_hash text not null check (webhook_token_hash ~ '^[0-9a-f]{64}$'),
  record jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint sms_gateway_connections_no_plain_secrets check (
    not (record ? 'password') and not (record ? 'login') and not (record ? 'signingKey')
    and not (record ? 'webhookToken')
  )
);

-- One live companion connection per account; a new one requires disconnecting the old one.
create unique index if not exists sms_gateway_connections_account_live_idx
  on sms_gateway_connections (account_id) where revoked_at is null;
create unique index if not exists sms_gateway_connections_webhook_idx
  on sms_gateway_connections (webhook_token_hash) where revoked_at is null;
create index if not exists sms_gateway_connections_business_idx
  on sms_gateway_connections (business_id) where business_id is not null and revoked_at is null;

create table if not exists sms_gateway_devices (
  id uuid primary key,
  connection_id uuid not null references sms_gateway_connections (id) on delete cascade,
  upstream_device_id text not null,
  preferred boolean not null default false,
  record jsonb not null,
  updated_at timestamptz not null default now(),
  constraint sms_gateway_devices_upstream_unique unique (connection_id, upstream_device_id)
);
create unique index if not exists sms_gateway_devices_one_preferred_idx
  on sms_gateway_devices (connection_id) where preferred;

create table if not exists sms_gateway_pairing_sessions (
  id uuid primary key,
  connection_id uuid not null references sms_gateway_connections (id) on delete cascade,
  account_id text not null,
  pairing_token_hash text not null check (pairing_token_hash ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('pending', 'completed', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  record jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists sms_gateway_pairing_account_idx
  on sms_gateway_pairing_sessions (account_id, created_at desc);

create table if not exists sms_dispatch_outbox (
  -- Also the upstream Android SMS Gateway message id (client-set, 409 on duplicate).
  id uuid primary key,
  connection_id uuid not null references sms_gateway_connections (id) on delete cascade,
  account_id text not null,
  business_id text,
  conversation_id text not null,
  message_id text not null,
  origin text not null check (origin in ('user', 'agent')),
  agent_grant_id uuid,
  idempotency_key text not null check (length(idempotency_key) between 1 and 200),
  recipient text not null check (recipient ~ '^\+[1-9][0-9]{6,14}$'),
  payload_envelope text check (payload_envelope is null or payload_envelope like 'v1:%'),
  segments integer not null check (segments between 1 and 20),
  device_id text,
  sim_number smallint check (sim_number is null or sim_number between 1 and 3),
  state text not null check (state in (
    'pending_local', 'queued', 'dispatching', 'accepted_by_gateway', 'sent', 'delivered', 'failed',
    'delivery_uncertain', 'cancelled', 'expired'
  )),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null,
  claimed_by text,
  claimed_until timestamptz,
  dead_lettered_at timestamptz,
  expires_at timestamptz not null,
  record jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null default now(),
  constraint sms_dispatch_outbox_idempotency unique (account_id, idempotency_key),
  constraint sms_dispatch_outbox_message unique (message_id),
  constraint sms_dispatch_outbox_no_plain_text check (not (record ? 'text') and not (record ? 'body'))
);
-- Worker claim path (FOR UPDATE SKIP LOCKED).
create index if not exists sms_dispatch_outbox_due_idx
  on sms_dispatch_outbox (next_attempt_at, id)
  where state in ('queued', 'dispatching', 'accepted_by_gateway', 'sent') and dead_lettered_at is null;
-- Rate-limit counting windows.
create index if not exists sms_dispatch_outbox_account_created_idx
  on sms_dispatch_outbox (account_id, created_at desc);
create index if not exists sms_dispatch_outbox_recipient_created_idx
  on sms_dispatch_outbox (connection_id, recipient, created_at desc);
create index if not exists sms_dispatch_outbox_grant_created_idx
  on sms_dispatch_outbox (agent_grant_id, created_at desc) where agent_grant_id is not null;
create index if not exists sms_dispatch_outbox_business_created_idx
  on sms_dispatch_outbox (business_id, created_at desc) where business_id is not null;

create table if not exists sms_delivery_events (
  -- `<connection id>:<upstream event id>`: duplicate webhook deliveries collide here.
  id text primary key,
  connection_id uuid not null references sms_gateway_connections (id) on delete cascade,
  outbox_id text,
  kind text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index if not exists sms_delivery_events_received_idx on sms_delivery_events (received_at);

create table if not exists sms_agent_grants (
  id uuid primary key,
  account_id text not null,
  business_id text not null,
  connection_id uuid not null references sms_gateway_connections (id) on delete cascade,
  agent_id text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  record jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sms_agent_grants_account_idx
  on sms_agent_grants (account_id) where revoked_at is null;

create table if not exists sms_gateway_audit_events (
  id uuid primary key,
  account_id text not null,
  business_id text,
  connection_id uuid,
  actor text not null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null
);
create index if not exists sms_gateway_audit_account_idx
  on sms_gateway_audit_events (account_id, occurred_at desc);

do $roles$
declare
  table_name text;
begin
  foreach table_name in array array[
    'sms_gateway_connections', 'sms_gateway_devices', 'sms_gateway_pairing_sessions',
    'sms_dispatch_outbox', 'sms_delivery_events', 'sms_agent_grants', 'sms_gateway_audit_events'
  ] loop
    execute format('revoke all on %I from public', table_name);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on %I from anon', table_name);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on %I from authenticated', table_name);
    end if;
  end loop;
end
$roles$;

comment on table sms_gateway_connections is
  'Android SMS Gateway companion connections. Gateway credentials only as AES-256-GCM envelopes.';
comment on table sms_dispatch_outbox is
  'Durable native SMS dispatch outbox. id is the upstream message id, so a retry cannot duplicate.';
comment on table sms_delivery_events is
  'Provider webhook event ids for replay and duplicate suppression. Never message text.';
