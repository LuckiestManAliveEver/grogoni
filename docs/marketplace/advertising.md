# Marketplace advertising statuses (Grogoni Shop)

Status: implemented and tested on PostgreSQL 16 (2026-12-02). Not deployed.

Grogoni Shop is the marketplace-level advertiser. The home screen shows a quiet row of up to 10
products from shops across Grogoni, labelled **Marketplace ad · from Grogoni Shop**, each naming
its seller and opening that seller's own shop. Free, no ranking, no targeting, no model call.

| Piece                    | Where                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------- |
| Route (Edge, production) | `GET /public/marketplace-ads`, `supabase/functions/api/marketplace-ads.ts`         |
| Storage                  | `marketplace_ad_cycles` (migration 146, rollback in `infra/db/rollbacks`)          |
| Home screen              | `apps/web/src/MarketplaceAdsStrip.tsx`, shown with the home suggestion chips       |
| Tests                    | `tests/marketplace-ads.test.ts` (PostgreSQL), `tests/marketplace-ads-web.test.tsx` |

## Rules

- **Cycles.** Fixed 12-hour UTC windows (00:00-12:00, 12:00-24:00). ID `ads-v1-<index>`; the UI
  receives `startsAt`/`endsAt` in UTC and shows local time where it shows any.
- **One shared batch per cycle** for every homepage feed (one row, not ten per shop). Each placement
  stores only `{ productId, businessId }`.
- **Two-stage random selection.** Eligible shops are shuffled, then each shop's eligible products;
  placements go round-robin (every shop's first product before any shop's second). A 40-product shop
  cannot crowd out five one-product shops (tested). A product appears at most once per cycle.
  Fewer than 10 eligible products means fewer than 10 ads.
- **Durable without a scheduler.** The shuffle is seeded by the cycle ID and the batch is written
  on first use with `insert ... on conflict (cycle_id) do nothing`, then read back. Concurrent
  isolates, retries and restarts end with the same single batch (tested with three concurrent
  first readers). Nothing depends on any app being open; an expired cycle is simply never read.
- **Eligibility** (checked when selecting **and on every read**): storefront not `private`, shop not
  quarantined, not opted out (`marketplacePromotion: false` on the shop's presence), product in
  stock, published selling price above zero. Grogoni Shop's own demo products are never advertised.
  A product sold out or withdrawn, or a shop that goes private or opts out, disappears on the next
  read (tested), with no new batch.
- **Data used** is what the storefront already publishes: shop name and Grogoni ID, product name,
  unit, selling price, currency. No stock count, cost, customer or private record is returned.
  Product text is rendered as plain text and never reaches an agent's instructions.
- **Caching.** `cache-control: public, max-age=60`, so a withdrawal shows within a minute anywhere.

## Seller opt-out

The shop owner turns ads off or on in the catalogue settings card ("Feature my in-stock products in
marketplace ads"). It saves `marketplacePromotion` through the owner-only
`PATCH /businesses/:businessId/presence`, is audited with `shop.presence_updated`, and is kept by
other presence saves. Absent means the shop takes part.

## Open

- Aggregate analytics (impressions, opens, seller visits, fairness). Not implemented.
- The Node API has no `/public/marketplace-ads`, by decision: it is the local and test server since
  the Render retirement, and production runs the Edge API. The strip shows nothing there.
- Product images: none, by design for low-end devices, until authorized product images exist.

## Deploy and rollback

1. Apply migration 146 (additive). 2. Deploy the Edge function. Rollback: deploy the previous Edge
   function (the strip then hides itself on 404), then optionally run the rollback file.
