-- Drops shop payment settings and M-Pesa requests. Recorded payments (cp2_payments) stay; shops
-- would have to enter their till and Daraja keys again, and pending prompts would never complete.
drop table if exists cp2_mpesa_payments;
drop table if exists cp2_payment_settings;
