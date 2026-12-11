# Stock sources

"Add stock" (the composer's + sheet, `AddStockSheet.tsx`) has five sources: just say it, photos,
your records, another shop and the market list. This page covers picking from another shop or the
market list (`CatalogueBrowsePanel.tsx`, `domains/catalogue-sharing`).

## Groups

Products carry no category, so each listed item gets a **group** for picking many at once
(`packages/shared-types/src/stock-groups.ts`): food, cleaning, personal care, electrical or other.
It is read from the name in English or Swahili (whole words; personal care, cleaning and
electrical are checked before food, so "hair oil" is not food), then from the starter dataset's
department (also for a shop product copied from the dataset), else "other". Nothing is stored.

The browser shows a chip per group present, filters to it, and **Copy all N in …** copies the
whole group in batches of 50, like copying a whole catalogue.

## Pack sizes

A pack size is read from the name ("2 kg", "500 ml", "5 L", "72×4") and shown under it.

## Prices

`POST …/duplicate` takes `copyPrices` (default true, as before). The app sends `false` unless the
owner ticks **Copy their prices too**: a copied price is another shop's decision. Starter-dataset
and Jane's Shop copies never carry prices.
