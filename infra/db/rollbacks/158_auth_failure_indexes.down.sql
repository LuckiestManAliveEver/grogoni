-- Drops the login attempt indexes. The limits still work, only slower to count.
drop index if exists auth_audit_events_type_created_idx;
drop index if exists auth_audit_events_rate_key_idx;
