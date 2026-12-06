# Buyer home (Nunua)

Customer canvas screen 1 and the shop page. A signed-in buyer sees what they need first: their
last basket to order again, the shops they use, and what they still owe.

## API

`GET /buy/home` (PIN-verified session) returns `BuyerHomeSummary`. It reads only this buyer's own
catalogue orders and checkouts:

- `lastBasket`: the most recent checkout with a live catalogue order (not rejected or cancelled).
  Its items are priced as they are today. A product that is gone or out of stock has
  `available: false` and `price: null` or today's price.
- `shops`: every shop with a live order, most recent first, with `orderCount` and `usualItems`
  (the four products ordered most often, at the largest quantity taken).
- `debts`: confirmed invoices behind those orders that are not fully paid, oldest first, and
  `totalOwed`.

On Edge the request scope loads the 20 shops this buyer ordered from most recently, so their
invoices and payments are there to read (`edge-snapshot-scope.ts`).

## Screens

- **Marketplace card** (`BuyerHome.tsx`): "Nunua tena" lists the last basket. "Weka bidhaa N
  kikapuni" adds the available lines, each with its old quantity, to the same unified cart that
  search results use. Below it are "Unadaiwa" with the total and each invoice, and "Maduka yako"
  with links to each shop page. Guests do not see this card.
- **Shop page** (`PublicStorefrontChat.tsx`): "Unachochukua kawaida hapa" shows the buyer's usual
  products at this shop that are in stock, one tap each into the receipt.

Paying a debt from here comes with payments (phase 7).
