-- Login attempt limits (supabase/functions/api/auth-routes.ts) count recent failures by rate key and
-- across all accounts on every login. Both counts read only recent rows.
create index if not exists auth_audit_events_rate_key_idx
  on auth_audit_events ((metadata->>'rateKey'), event_type, created_at desc);
create index if not exists auth_audit_events_type_created_idx
  on auth_audit_events (event_type, created_at desc);
