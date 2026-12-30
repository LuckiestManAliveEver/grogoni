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

## Usual prices on the market list

Each market-list item shows **Usually KSh low–high** once at least three different shops price
their copy of it. The range is the middle half of those prices (25th to 75th percentile, linear,
rounded to whole shillings), so one very cheap or very dear shop does not move it. Jane's Shop
demo prices and quarantined shops never count; zero prices are ignored.

- Node computes it from every product in memory (`marketPriceRanges` in `stock-groups.ts`).
- Edge loads only the asking shop, so the market-list products route reads the same figure in
  SQL (`loadMarketPriceRanges` in `edge-domain-routes.ts`; percentile_cont gives the same
  numbers). Migration 154 indexes product records by `catalogueSource.datasetId`. Edge does not
  exclude quarantined shops in SQL.

Nothing is stored: the range is worked out when the list is opened.

## Omba: ask a shop for its list

Under the shop list, **Ask a shop for its list** takes a shop's address (`name@grogoni.com`) and
sends `POST /businesses/:id/catalogue-marketplace/requests` with `recipient` set to its Grogoni ID
(the field Edge already uses to load one other shop).

- The asked shop's owners get a `catalogue_share_request` notice naming the asking shop. Asking
  again refreshes the same notice (one per asking shop), so it cannot fill their inbox.
- Nothing is shared by asking. The owner says yes by turning on sharing their stock list in
  their shop settings; prices still stay behind unless the copier ticks the box.
- If the shop already shares, the answer is `already_shared` and the app says to find it above.
- Unknown addresses, Jane's Shop and quarantined shops answer 404; asking yourself answers 400.
- Refused while an account is on recovery probation: it messages another shop in this shop's name.

## Where other shops are read from

Every read of another shop goes through `MarketDirectory`
(`services/api/src/cp2/domains/catalogue-sharing/market-directory.ts`). The Node API reads its own
store. The Edge API loads only the asking seller's shop into its store, so there the directory is
SQL (`services/api/src/edge-market-directory.ts`); without it no other shop was ever listed in
production and every copy from one was refused as not found. Both show the same thing: never the
asker's own shop, a private shop (unless it shares its list) or a quarantined one; a shared list in
full; any other shop only as buyers see it, in stock. Copying still needs the owner's sharing switch.

A product the shop already has under the same name is not added again, so copying a list twice only
adds what is missing. Tests: `tests/marketplace-assistant.test.ts` and, on PostgreSQL through the
Edge routes, `tests/marketplace-edge-postgres.test.ts`.
