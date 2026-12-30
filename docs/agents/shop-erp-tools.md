# Shop ERP tools

What a helper can do from chat to run a retail shop, and what it cannot do yet.
Definitions: `packages/tool-core/src/domains/shop-books.ts`. Logic:
`services/api/src/cp2/domains/shop-books/store.ts`. Tests: `shop-books.test.ts` beside it.

## Coverage

Tools added with the shop books are in bold.

| Area        | Tools                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue   | `products.list`, `product.create`, `product.update`, `product.delete`                                                                 |
| Stock       | `product.stock_adjust`, **`stock.low`**, **`stock.reorder_level.set`**, **`stock.count`**, **`stock.write_off`**, **`stock.history`** |
| Selling     | `sale.record`, `sales.history`, `invoice.draft`, `invoices.list`, **`invoice.confirm`**                                               |
| Returns     | **`sale.return`**, **`sale.returns`**                                                                                                 |
| Customers   | `customer.create`, `customer.update`, **`customers.list`**                                                                            |
| Money in    | `payment.record`, `payments.debtors`, **`payments.list`**, **`credit.request`**, **`credit.list`**                                    |
| Buying      | `purchase.record`, `purchase.history`, **`stock.receive`**, and the procurement and receipt tools                                     |
| Suppliers   | `supplier.create`, `supplier.update`, **`suppliers.list`**, **`supplier.payment.record`**, **`supplier.balances`**                    |
| Money out   | **`expense.record`**, **`expenses.list`**                                                                                             |
| Cash drawer | **`cash.close`**, **`cash.history`**                                                                                                  |
| Reports     | `reports.summary`, **`reports.profit`**, `pages.make`                                                                                 |
| Deliveries  | `logistics.update_status`, **`logistics.list`**                                                                                       |

## Rules

- Every write waits for the owner's yes and is recorded in the audit log. Standing permissions are
  an allowlist, and none of these tools is on it.
- Nothing here moves money. Refunds, expenses and supplier payments record what the shop already did.
- **Returns** need a confirmed invoice and never exceed what was sold. The value, tax included, first
  lowers what the customer owes; only the rest is a refund. Damaged goods stay off the shelf.
- **Receiving**: `purchase.record` never changes stock. `stock.receive` adds those goods once, in
  parts if needed, and refuses more than was bought or a different unit.
- **Reorder level** is 2 until the owner sets one. `reports.summary` and the weekly page still use 2.
- **Cash close** covers the time since the last close (the first one starts at midnight in Nairobi).
  It counts cash only, in KES.
- **Supplier balance** is recorded purchases minus recorded supplier payments, per currency. Scanned
  receipts are not counted.
- **Profit** uses Nairobi days and sales without tax. Cost is the buying price in force at the sale;
  the report names products with no buying price, because its profit is then too high. `sale.record`
  makes a confirmed invoice, so those sales count and can be returned too.

## Not covered

- Tax filing and eTIMS invoices
- Payroll; wages can only be recorded as an expense
- Several branches or warehouses, and transfers between them
- Batches and expiry dates; expired goods can be written off by hand
- Barcode scanning from chat
- A general ledger and bank or M-Pesa statement matching
- Staff, roles, offers and payment settings: the owner does these on the screen
- Screens for the new records: they are available in chat only

## Release

Run `infra/db/migrations/157_shop_books.sql` before deploying the code: the API reads the table when
it starts. `infra/db/rollbacks/157_shop_books.down.sql` deletes the records; read its header first.

## Cost

The model sees each of these tools as one compact line. Together they add about 2,000 characters
(roughly 500 tokens) to a full turn. Small talk still gets no tools.
