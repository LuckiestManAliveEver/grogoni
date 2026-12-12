-- Usual prices on the market list (catalogue-sharing): find every shop's copies of market-list
-- items without reading every product record.
create index if not exists cp2_products_catalogue_dataset_idx
  on cp2_products ((record->'catalogueSource'->>'datasetId'))
  where record->'catalogueSource' is not null;
