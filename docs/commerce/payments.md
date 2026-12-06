# Payments: M-Pesa, pay on delivery, pay later

Customer canvas screen 5 and the shop's "Wateja wanalipaje" settings. A buyer pays each order
the way the shop allows. M-Pesa money goes straight into the shop's own till or paybill. Grogoni
never holds it.

## The shop's settings

`GET|PUT /businesses/:id/payment-settings`. Reading needs `payment:read`. Saving needs
`payment:write` and the owner role. Saving is refused during recovery probation.

| Setting                                    | Meaning                                                |
| ------------------------------------------ | ------------------------------------------------------ |
| `mpesa.kind`, `number`                     | Till (Buy Goods) or paybill buyers pay into            |
| `mpesa.accountReference`                   | Paybill account buyers type                            |
| `mpesa.shortcode`, `environment`           | The shop's Daraja app: BusinessShortCode, live/sandbox |
| `consumerKey`, `consumerSecret`, `passkey` | Daraja keys for M-Pesa prompts (STK push), write-only  |
| `payOnDelivery` (default on)               | Buyers may choose to pay when the order arrives        |
| `payLater`, `payLaterMaxDays` (off, 14)    | Buyers may ask for time to pay, up to N days (max 60)  |

The keys are stored as AES-256-GCM envelopes (`secret-box.ts`). No response returns them; a
summary only says `stkEnabled`. Leaving the key fields empty keeps the saved keys. A different
shortcode or environment drops them, and `clearKeys: true` removes them. Without keys, buyers
see the till or paybill to pay by hand, and the shop records the payment as before.

## Paying an order (buyer)

All of these routes need the buyer's PIN-verified session and work only on the buyer's own orders.

- `GET /buy/orders/:buyOrderId/pay` returns the balance, whether the shop has accepted the order,
  the options the shop allows, the latest M-Pesa attempt, and any pay-later request.
- `POST /buy/orders/:buyOrderId/pay/mpesa {phone}` sends an M-Pesa prompt for the balance to the
  buyer's phone (STK push, `payments/mpesa-daraja.ts`). It works only once the shop has accepted
  the order and saved its Daraja keys. The number is normalized to `2547…`/`2541…` and stored
  masked. A second tap within a minute returns the same pending request instead of prompting
  again.
- `GET /buy/payments/mpesa/:paymentId` lets the app poll every 3 s for up to 2 minutes.
- `POST /buy/orders/:buyOrderId/pay/on-delivery` records the buyer's choice on the order.
- `POST /buy/orders/:buyOrderId/pay/later {dueAt, note}` creates a pay-later request for the
  balance (`requestedBy: "buyer"`, docs/commerce/credit-requests.md). The owner allows or declines
  it on Leo. There is one open request per order, and it must be within the shop's
  `payLaterMaxDays`.

## Daraja's callback

Each prompt's `CallBackURL` is `${API_PUBLIC_URL}/public/payments/mpesa/callback/<token>`, where
the token is a fresh one-time value. Only its sha256 is stored. Daraja signs nothing, so this
token is what authenticates the callback. The callback must also match the request's
`CheckoutRequestID`, and the request must still be pending.

- **Paid** (ResultCode 0): records a payment with method `mpesa` and the M-Pesa receipt as its
  reference, through `SalesDomain.recordProviderPayment`. That path has no session, so nobody can
  type an `mpesa` payment in. The amount is capped at the balance, and any extra is noted on the
  payment.
- **Anything else** (1032 is the buyer cancelling): the request is marked failed with Daraja's
  message.

The answer to Daraja is always `{ResultCode: 0, ResultDesc: "Accepted"}`.

`API_PUBLIC_URL` must be https. Without it, prompts answer 503 `mpesa_callback_unconfigured`.

On Edge, the request scope loads the one shop involved: the buyer's order's shop, the shop of the
buyer's own M-Pesa request, or, for the callback, the shop whose request holds that token's hash.

## Going live

1. Create a Daraja app for the shop's till or paybill (Safaricom developer portal) and get Lipa
   na M-Pesa Online approved for it.
2. In Duka → "Wateja wanalipaje", enter:
   - the till or paybill number;
   - for a till, the head office or store number as the shortcode;
   - "Halisi";
   - the consumer key, consumer secret and passkey.
3. Set `API_PUBLIC_URL` on the API to its public https address.

Tests use a fake gateway, so no test calls Safaricom.
