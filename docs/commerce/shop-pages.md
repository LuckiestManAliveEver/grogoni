# Shop pages

A shop page is a single page one of the shop's helpers makes: a weekly report (Dots) or a stock
count (Instinct). It opens from one link, for anyone holding it, without the app. The owner keeps
them on the "Your pages" shelf in the Shop tab, next to the shop's price list (its storefront
link).

## What a page holds

A page is a snapshot taken when it is made (`domains/shop-pages/store.ts`):

- **Weekly report:** sales, orders, collected, owed in all and by how many customers, product
  count, running low and out of stock. These come from the shop report (`report:read`).
- **Stock count:** product name, unit and count, lowest first, up to 200 products. "Low" means 2
  or fewer, the same rule as the report.

A page never holds a customer's name, a debtor or anything personal: it is meant to be shared.

## Making and sharing

| Route                                               | Who                                                 | Probation                        |
| --------------------------------------------------- | --------------------------------------------------- | -------------------------------- |
| `GET /businesses/:businessId/pages`                 | `report:read`                                       | allowed                          |
| `POST /businesses/:businessId/pages` `{ kind }`     | `report:read` and `business:write` (owner, manager) | refused (a public link)          |
| `POST /businesses/:businessId/pages/:pageId/link`   | same                                                | refused                          |
| `DELETE /businesses/:businessId/pages/:pageId/link` | same                                                | allowed (it only removes a link) |
| `GET /public/pages/:token`                          | anyone with the link                                | —                                |

The token is 24 random bytes. Only its sha256 is stored (`cp2_shop_pages`,
infra/db/migrations/153_shop_pages.sql), so the `/p/<token>` path is returned only by the call
that made it. The shelf shows it once; "New link" makes another and retires the old one; "Stop
sharing" retires it without a new one. The shelf keeps the newest 50 pages.

The Edge API scopes `GET /public/pages/:token` to the page's shop by the token's hash
(`edge-snapshot-scope.ts`), like pay links.

## The page (`/p/<token>`, `PublicShopPage.tsx`)

It loads on its own, without the owner app, and reads in Swahili first with English under it.
"Sikiliza" reads it aloud (`sw-KE`, the browser's speech) and "Tuma" shares the link. The last
copy is kept in the browser, so it still opens with no signal (marked "Offline copy"); once the
page stops being shared, opening it clears that copy.

## Not yet

- Helpers making pages from chat ("Dots, nipe ripoti ya wiki"): pages are made from the shelf
  for now; a runtime tool would let the agent make one after a confirmation.
- Daily bars and best sellers on the weekly report: the shop report has totals only.
- How many times a page was opened: counting would mean writing on a public read.
