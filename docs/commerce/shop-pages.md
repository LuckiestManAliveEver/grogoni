# Shop pages

A shop page is a single page one of the shop's helpers makes: a weekly report (Daftari) or a stock
count (Stoo). It opens from one link, for anyone holding it, without the app. The owner keeps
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

## Asking a helper in chat

"Daftari, nipe ripoti ya wiki" or "tengeneza hesabu ya stock" plans the `pages.make` tool
(packages/tool-core/src/domains/pages.ts; intent `make_page` in the merchant-command parser,
whose phrases outweigh Reports' bare "ripoti"). The tool needs `business:write`, is not
delegable, so it always waits for the owner ("always_confirmed"), and runs the same
`createPage` as the shelf. The confirmed reply says the page is ready and the chat adds its link
(`withShopPageLink`), the only time it is shown. Confirming from Kazi instead makes the page
without showing the link; the shelf's "New link" gives one.

## The week

A weekly report also holds the last seven days by Nairobi date (`nairobiDate`), each with its
sales and order count from confirmed orders, and the week's three best sellers by quantity
(product names only). The page shows the week's sales as the headline, the days as bars and the
best sellers; pages made before this show the all-time totals as before.

## Opens

The page reports an open once per browser with `POST /public/pages/:token/open` (public, no
session, allowed on probation, on the save queue); the read itself never writes. The shelf shows
"opened N times". It is a rough signal: anyone holding the link could add to it.
