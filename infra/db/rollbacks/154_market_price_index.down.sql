-- Drops the market-list price index. Usual prices still work, only slower to read.
drop index if exists cp2_products_catalogue_dataset_idx;
