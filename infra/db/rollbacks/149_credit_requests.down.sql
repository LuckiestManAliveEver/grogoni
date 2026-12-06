-- Drops pay-later requests. Orders and payments are unaffected; pending requests are lost and
-- customers would have to ask again.
drop table if exists cp2_credit_requests;
