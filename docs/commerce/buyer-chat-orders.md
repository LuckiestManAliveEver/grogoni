# Ordering in a shop chat (buyer side)

Customer canvas screens 3 and 4. A buyer writes or says what they want in their chat with a shop.
The app turns it into an order card they can adjust, then into lines in the same basket that
search and "Nunua tena" fill.

## Order card (`CustomerOrderCard.tsx`)

- It appears above the composer in a buyer's chat with a shop (`counterpartShopId`). It only
  appears when the buyer's own message is the latest one and reads as an order. It reuses the
  seller helper's parser (`order-suggestion.ts`), reading against the shop's public catalogue,
  `GET /public/storefronts/:id`. That route now accepts the shop's business id as well as its
  Grogoni ID. On Edge, the request scope loads the shop by either.
- Quantities change with − and +.
- An item the shop has run out of is struck through. The card offers "Chukua X badala yake" for
  an available product of the same kind (the most shared name words, then the nearest price;
  `substituteFor`). Nothing is swapped unless the buyer taps.
- If the buyer's message is a voice note, "Geuza sauti yangu kuwa oda" turns it into text on the
  device's speech path, and the card is read from that text.
- "Weka kikapuni" adds the lines to the basket. Nothing is ordered until the basket is sent.

## Basket by shop (`UnifiedCartSummary.tsx`)

The basket shows one block per shop or contact, with its name and subtotal, and says that each
shop gets its own order (checkout already fans out one order per source). Its copy follows the
buyer's language.
