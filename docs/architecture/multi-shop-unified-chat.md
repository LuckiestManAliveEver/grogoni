# Shopping across sellers

Signed-in buyers can search across sellers from the empty marketplace conversation, compare
prices, add products to one basket, and send the orders. The marketplace sheet and this home
view share the same feed, basket, and checkout state through `useBuyCartState`. Sellers retain
their existing home screen. Guests retain public shop browsing and sign-up entry points.

`MultiShopUnifiedChat` loads on demand through `chat-deferred-panels`. Search uses the existing
`GET /buy/search` route through `api-helpers`, including the configured first-party API proxy.
Results retain their shop or contact identity. Price sorting keeps unknown prices last; they
are displayed as prices on request, never as free products. Relevance preserves server order.
Ratings, delivery fees, stock quantities, and delivery estimates are not invented.

The shared `UnifiedCartSummary` groups basket lines by source and shows that each shop receives
its own order. Each added line has a unique ID, including rapid repeated additions of the same
product. Removing one line leaves the others intact.

Checkout uses the existing `POST /buy/checkout` route. The request identifies source products and
quantities; the server resolves current prices, permissions, stock, and seller identity. The
existing idempotency key prevents a retried submission from placing duplicate orders. A partial
failure leaves unsuccessful lines in the basket; successful lines are removed, and the unified
receipt appears in the conversation. Sending an order is distinct from collecting payment.

No parallel discovery store, checkout protocol, message-content variant, or database migration
is needed. The existing commerce implementation already searches across public shops and
authorized contact statuses and creates real orders. This completes the earlier prototype by
using those production paths instead of its private-map reads and client-priced cart summary.

Validation: `tests/multi-shop-unified-chat.test.tsx` covers the buyer view and shared cart hook;
`tests/buy-checkout.test.ts` covers server search, cross-source orders, current stock, private
statuses, partial failures, and idempotency. The web type check and production bundle budgets
also apply to the new lazy panel.
