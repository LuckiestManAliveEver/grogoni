-- Deploy an API without GET /public/marketplace-ads first: it reads and writes this table.
drop table if exists marketplace_ad_cycles;
