# Pay links

A customer who ordered by chat or on WhatsApp has no Grogoni account and no order in Nunua. The
shop sends them a link instead. Anyone holding the link can see that one order and pay it by
M-Pesa into the shop's own till or paybill.

## Making one

`POST /businesses/:businessId/invoices/:invoiceId/pay-link` needs `payment:write`, works only on a
confirmed invoice, and is allowed during recovery probation (money can only go to the till the
owner already set). It returns `{ id, invoiceId, path: "/pay/<token>", expiresAt }`. The link
lasts 30 days.

The token is 24 random bytes. Only its sha256 is stored (`cp2_pay_links`,
infra/db/migrations/151_pay_links.sql), so the path is returned only once.

In a customer chat, the helper's card (HelperSuggestion) offers "Thibitisha, tuma kiungo cha
kulipa" after "Tengeneza oda". It confirms the draft order, makes the link, and puts "Oda INV-…:
KSh …. Lipa kwa M-Pesa hapa: <link>" in the composer for the owner to send. It works the same in
WhatsApp, Telegram or SMS chats.

## The page (`/pay/<token>`, `PublicPayPage.tsx`)

The page loads on its own, without the app. Its data comes from `GET /public/pay/:token`:

- the shop's name;
- the invoice number;
- the items and totals, and what is left to pay;
- the shop's M-Pesa (till or paybill, and whether prompts are on);
- the latest prompt's status.

It does not include the customer's name or phone.

- **Prompts on:** the customer types their number, and `POST /public/pay/:token/mpesa {phone}`
  sends the prompt. It is the same push as a buyer's order (phase 7): one pending prompt a
  minute, the result through the one-time callback, and a payment recorded as `mpesa` with the
  receipt. The page polls until it is paid or two minutes pass.
- **Prompts off:** the page shows the till or paybill to pay by hand.

An unknown, expired or quarantined-shop link answers 404 "not valid any more".

On Edge, the request scope finds the shop through the token's hash.
