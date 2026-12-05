-- Drops the SMS erasure tallies and lookup indexes. Only together with a code rollback to before
-- the SMS erasure: the account purge writes sms_erasure_tallies in every erasure, so without the
-- table every account erasure fails and its deletion request stays PARTIALLY_FAILED (nothing is
-- lost; purges resume once the table is back).
drop table if exists sms_erasure_tallies;
drop index if exists sms_delivery_events_outbox_idx;
drop index if exists sms_gateway_audit_connection_idx;
drop index if exists sms_gateway_audit_business_idx;
drop index if exists sms_agent_grants_connection_idx;
drop index if exists sms_agent_grants_business_idx;
drop index if exists sms_agent_grants_account_all_idx;
