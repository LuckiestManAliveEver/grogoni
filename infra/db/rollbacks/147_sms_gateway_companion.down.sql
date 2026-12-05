-- Removes the Android SMS Gateway companion tables. Deploy an API build with
-- SMS_GATEWAY_ENABLED unset first. Queued companion SMS are lost: their canonical messages stay
-- `queued` in the conversation and are not sent. Upstream gateway users/devices are not touched;
-- delete them on the private gateway server if the companion is being retired.
drop table if exists sms_gateway_audit_events;
drop table if exists sms_agent_grants;
drop table if exists sms_delivery_events;
drop table if exists sms_dispatch_outbox;
drop table if exists sms_gateway_pairing_sessions;
drop table if exists sms_gateway_devices;
drop table if exists sms_gateway_connections;
