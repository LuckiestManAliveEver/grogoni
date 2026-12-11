-- Drops shop owners' own model keys. Shops go back to the platform's model; owners add their
-- key again if they want it. No other data is affected.
drop table if exists cp2_own_model_keys;
