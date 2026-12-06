# Offers to the right people

Seller canvas screen 6. The owner sends one offer to the customers it fits, instead of
broadcasting to everyone.

## Choosing who hears it

`GET /businesses/:businessId/offers/audience?productId=&withinDays=&owes=1&lapsedDays=` returns
the audience and sends nothing.
Every criterion that is set must hold:

| Criterion    | Meaning                                           |
| ------------ | ------------------------------------------------- |
| `productId`  | bought this product in the last `withinDays` (30) |
| `owes: true` | has a confirmed order that is not fully paid      |
| `lapsedDays` | has ordered before, but not in the last N days    |

Each customer is reached on the channel they last used with the shop (an available, authorized
endpoint that can send). With no such channel, SMS to the phone on the customer record. With no
phone either, they count as `unreachable`. One offer reaches at most 100 customers; the rest are
counted in `overLimit`.

Previewing needs `customer:read`; as a read it is allowed during recovery probation.

## Sending

`POST /businesses/:businessId/offers` with `{ offerId, filter, text }` recomputes the audience and
sends one ordinary channel message per customer, with idempotency key
`offer:<offerId>:<customerId>`, so a retried send never repeats a message. It returns
`{ offerId, sent, failed[] }` and records an `offer.sent` audit event.

Sending needs `customer:write`. It is refused during recovery probation (it messages many customers
in the shop's name). It is not a helper tool yet: a helper may draft the text and preview the
audience; the owner presses Send on the screen.

## Screen

Duka shows "Tuma ofa" under the quick jobs (`OfferComposer.tsx`): filters, the live count by
channel, the first names, the message, and "Tuma kwa N".
