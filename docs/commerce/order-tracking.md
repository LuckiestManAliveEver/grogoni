# Following an order (buyer)

Customer canvas screen 6. On the Nunua home, "Oda zako" lists the buyer's recent orders. Each
row shows the order's status and what is left to pay, and opens `BuyerOrderPanel`.

`GET /buy/orders/:buyOrderId` (PIN-verified buyer, own orders only) returns `BuyerOrderDetail`:

- `steps`: each step has the time it happened, or null while it is still waiting.
  - placed: when the order was made;
  - accepted: when the shop confirmed the invoice, or accepted the order;
  - paid: when the last payment cleared the balance;
  - delivered: when the order was completed.
- `ended`: `rejected` or `cancelled`. The panel then says so and shows no steps or payment.
- `items`, `total`, `balance`, `paymentChoice`.
- `payments`: method, amount and reference. For M-Pesa the reference is the receipt code.
- `reorder`: the same items at today's prices, marked available or not
  (docs/commerce/buyer-home.md).

The panel shows the steps, a receipt (items, total, each payment), the pay panel while there is
a balance (docs/commerce/payments.md), "Agiza hizi tena" (the available items into the basket with
their quantities), and "Chapisha risiti". Printing hides everything but the receipt.

On Edge, the request scope loads the order's shop as it does for paying.
