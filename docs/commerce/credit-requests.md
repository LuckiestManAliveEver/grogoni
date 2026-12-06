# Pay later (mkopo) and the customer page

Status: implemented (Phase 9.2, 2026-12-06). Node and Edge; Postgres table
`cp2_credit_requests` (migration 149).

Shop owners in East Africa already sell on credit to customers they know. Grogoni makes that a
request the owner decides on facts, not memory.

## Model

A `CreditRequestSummary` is one request to pay an amount later: the customer, the order (once
there is one), the amount, the promised pay-by date (at most 60 days ahead), who asked
(`buyer`, `helper` or `owner`), its status (`pending`, `approved`, `declined`) and who decided.
Nothing else is stored: no phone number and no message text.

A customer's pay-later **record** is derived, never stored: of their approved requests, how many
orders were fully paid by the due date (`paidOnTime`), paid after it (`paidLate`) or are past due
and unpaid (`overdue`), plus how many were declined.

## API

| Route                                                              | Permission      |                                               |
| ------------------------------------------------------------------ | --------------- | --------------------------------------------- |
| `GET /businesses/:businessId/credit-requests?status=`              | `payment:read`  | Newest first, each with the customer's record |
| `POST /businesses/:businessId/credit-requests`                     | `payment:write` | The shop records one (`requestedBy: owner`)   |
| `POST /businesses/:businessId/credit-requests/:requestId/decision` | `payment:write` | `{decision: "approve" \| "decline"}`, once    |
| `GET /businesses/:businessId/customers/:customerId/profile`        | `customer:read` | The customer page                             |

Customers ask from Grogoni in Phase 9.7 (checkout: pay later), which creates `requestedBy: buyer`
requests through the same store method.

## Web

- **Leo** lists waiting requests ("Mama Akinyi anaomba mkopo wa KES 1,500 kwa siku 7") with the
  record line ("Amelipa kwa wakati mara 6 kati ya 6") and Ruhusu / Kataa kwa upole in place
  (`credit-requests.ts`).
- **Customer page** (`CustomerProfile.tsx`, from Customers › Fungua): spend in the last 30 days,
  the usual day they buy (once three orders agree), what they owe, what they buy most, the owner's
  notes (the customer's `notes`, one fact per line, which the shop's helper reads), and their
  pay-later history with the same decision buttons.
