# Business Records Environment

Status: implemented. Environment `grogoni.business.records@1.1.0`, `LIVE`, `ACTIVE`. Version
`1.0.0` (create only) stays registered for tasks pinned to it.

## What it is for

The shop agent can plan a multi-step task that creates any of the shop's own business records and
edits its products, customers and suppliers. The shop owner approves every step before it changes
anything. The inventory environment (`grogoni.retail.inventory`) only drafts purchase orders.
This environment covers the shop's everyday records:

| Capability        | Creates                          | Committed in           |
| ----------------- | -------------------------------- | ---------------------- |
| `product.create`  | A product                        | `cp2_products`         |
| `customer.create` | A customer                       | `cp2_customers`        |
| `supplier.create` | A supplier                       | `cp2_suppliers`        |
| `invoice.draft`   | A draft invoice                  | `cp2_invoices`         |
| `sale.record`     | A sale, with its invoice         | `cp2_sale_records`     |
| `purchase.record` | A purchase from a known supplier | `cp2_purchase_records` |

| Capability        | Edits an existing...                                       | Committed in    |
| ----------------- | ---------------------------------------------------------- | --------------- |
| `product.update`  | product: name, unit, quantity, buying price, selling price | `cp2_products`  |
| `customer.update` | customer: name, phone, email, notes                        | `cp2_customers` |
| `supplier.update` | supplier: name, phone, email, notes                        | `cp2_suppliers` |

Invoices, sales and purchases cannot be edited. They are the shop's history, so a correction is a
new record, not a rewrite.

It never sends, pays, deletes or leaves the shop. Payments, messages, SMS, supplier order
submission, checkout, shop pages, product deletion and the computer runtime are not capabilities
of this environment. They keep their existing chat confirmation rules.

Definition: `services/api/src/cp2/domains/agent-runtime/business-records-environment.ts`.

## Owner approval

The manifest sets `approval: "OWNER_EVERY_WRITE"` (`packages/tool-core/src/environments`). This
rule can only make a manifest stricter:

- `compileBusinessTask` marks every non-read-only step `requiresApproval: true, ownerApproval: true`.
  This includes `product.create`, which runs without asking in chat.
- `createRuntimeTurn` holds any compiled step with `requiresApproval` at `needs_confirmation`
  (`regeneration.ts`, `assertRegenerationApproval`).
- A standing delegation (the owner's "Yes" in Tools and permissions) does not lift an
  `ownerApproval` step (`standing-delegations.ts`, `intrinsicConfirmationOnly`).
- Only a member with the `owner` role can create a task in an `OWNER_EVERY_WRITE` environment
  (`POST /businesses/:businessId/runtime/tasks`, 403 `business_environment_owner_required`). A
  step's approval is bound to the task's creator, so every approval in such a task is the owner's.
- Only the owner can drive or view these tasks (403 `business_records_owner_required`).
- The reconciler demands a claimed approval for the exact action whenever the step required one,
  not only when the tool did.

Environments without the field keep `TOOL_DEFAULT`, so the inventory environment behaves exactly
as before.

## From a chat message

The owner can ask in chat, for example "Add supplier Otieno and product Sugar, 5 kg":

1. `looksLikeBusinessRecordsRequest` (`packages/tool-core/src/environments/business-records-request.ts`)
   picks out messages that ask for several records: a create verb and two record mentions, or one
   plural record with a list. English and Swahili. A single record, a question, or a message with
   "don't" stays an ordinary chat turn. The web client uses the same rule to send these messages to
   the server (`requestRequiresServerTool`).
2. Only a shop owner's message is planned. Anyone else's falls through to ordinary chat, which
   still confirms each action.
3. The shop's active agent model drafts the plan (`Cp2Store.draftWithShopAgentModel`,
   `business-records-planner.ts`). Its instructions are trusted. The owner's words and the shop's
   existing products, customers and suppliers (up to 200 of each) go in the message as data.
4. The server validates the plan: only this environment's capabilities, at most 20 steps,
   dependencies only on earlier steps, and invoice, sale and purchase lines only referring to ids
   that exist. Anything else becomes a question back to the owner, and no task is started.
   `compileBusinessTask` then checks every argument again.
5. The task is created and the first step is proposed. The reply lists the planned records and a
   task card appears under it.
6. On the card, **Approve** confirms the waiting step and resumes the task. **Reject** rejects
   that approval and cancels the task. Records already added stay.

A retry of the same message finds its task and does not draft again (task id from the message id).

## Running a task through the API

1. The owner's client creates a task conversation and posts the plan to
   `POST /businesses/:businessId/runtime/tasks` with this environment's id and version, `LIVE`,
   and up to 20 steps. A step may depend on earlier steps.
2. `POST .../runtime/tasks/:taskId/control` with `RESUME` starts the environment and runs the first
   step through the canonical runtime. The step stops at `AWAITING_APPROVAL`. Nothing is written.
3. The owner confirms that turn in the task conversation (`POST .../runtime/turns` with its
   `confirmationToken`, `runtimeSessionId` and the task's `conversationId`). The record is created.
4. `RESUME` again. The driver reconciles the committed, approved turn, verifies the record, and
   runs the next step, which again waits for the owner.
5. When every step has passed verification, the environment moves to `COMPLETED`.

`GET .../runtime/tasks/:taskId/view` shows each step's status and an `AWAITING_APPROVAL` task
status while a step waits. Its `pendingApproval` carries the values the confirmation needs, only
while that approval is still pending and unexpired. The view is owner-only. Uncertain or failed steps are never replayed. Driver:
`business-records-task-controller.ts`, served through the existing task controller wiring.

## Using a record created earlier in the plan

A step can use a record an earlier step of the same task creates, for example a purchase from a
supplier and product the task has just added. In the plan, the field holds `"@step:<id>"` instead
of an id (`business-records-references.ts`):

| Capability                     | Fields that may refer to a step   |
| ------------------------------ | --------------------------------- |
| `invoice.draft`, `sale.record` | `customerId`, `items[].productId` |
| `purchase.record`              | `supplierId`, `productId`         |

Rules, checked by the planner, by `POST .../runtime/tasks` (400 `business_task_reference_invalid`)
and again at execution:

- The target is an earlier step that creates that kind of record (`product.create` for a
  product id, and so on), and the referring step depends on it. The planner adds the dependency.
- A reference anywhere else (a name, a price) is refused.

The compiled task keeps the reference. Each stage that needs the step's real input resolves it the
same way, from the referenced step's verified record: the step must be recorded, its latest
verification `PASSED` and claim-eligible for the same turn, and its turn must have returned a
record id. That resolved input is what the runtime proposes, what the owner approves (the
approval binds the real ids), what reconciliation matches, and what verification compares. A
reference that cannot resolve leaves the step unstarted. Nothing is guessed.

## Editing an existing record

An edit names its record by id, never by name alone, so the record the owner approves is the record
that changes. A name such as "Sugar" could also match "Brown Sugar"; an id cannot.

- The planner sees the shop's records (`existingRecords`, up to 200 of each kind) and puts the
  record's id in `productId`, `customerId` or `supplierId`, with only the details to change.
- The server then checks the plan (`editInput` in `business-records-planner.ts`):
  - The id must be one of the shop's listed records. It can't be a guess, and can't be a record
    this plan creates. To give a new record a detail, the create step includes it.
  - `productName`, `customerName` or `supplierName` is overwritten with the record's real name.
    The approval text then names the record as the shop has it: "Change product Rice: selling
    price 150".
  - At least one detail must change.
  - The new details must pass the domain's own validation (`validateProductInput`,
    `validateContactRecordInput`), so an approved edit cannot fail on them.
  - Anything that doesn't pass is turned into a question for the owner.
- `POST /runtime/tasks` refuses an edit step without the id (400
  `business_task_edit_target_required`).
- `findRuntimeUpdateTarget` (`runtime-entity-lookup.ts`) treats the id as authoritative. Three
  places use it, so they always agree on the record:
  - the check before approval, which asks again if the record is gone;
  - execution;
  - the undo receipt's "before" state.
- Chat edits without an id still look the record up by name, as before.
- The edit tools also gained fields, for chat as well as tasks:
  - `product.update` declares `name` and `buyingPrice`, which it already applied.
  - `customer.update` and `supplier.update` now change name, email and notes as well as phone.
  - A customer or supplier edit must change at least one detail.
- The chat detector treats "change", "update", "edit", "rename", "badilisha", "rekebisha" and
  "hariri" like create verbs. A single edit ("change the price of rice to 150") stays an ordinary
  chat turn.

## Versions

A task keeps the manifest version it was planned under (`businessRecordsManifest`). The
controller runs it with that version, and the verifier and evaluator accept both versions. `1.0.0`
tasks run and verify exactly as before. New tasks use `1.1.0`.

## Verification policy `grogoni.business.records.created.v1`

Implemented in `business-records-verification.ts`, called by the shared verifier:

- **CONSTRAINT:** exactly one claimed approval for this action's id, tool and arguments in the
  task conversation, a turn whose `confirmationSatisfied` is true, and an actor who is still the
  owner. A write that ran without this evidence fails rather than staying inconclusive. So does an
  edit that changed a different record than the id the owner approved.
- **PERSISTENCE:** the record id the tool returned is committed in the capability's table for this
  business.
- **OUTCOME:** that record and the tool result both belong to this business. For an edit, the
  committed record also holds every requested detail, normalized as the domain stores it (trimmed
  text, lower-case email, rounded money). If it doesn't, the outcome stays unproven, because
  someone may have changed it since. The step then never completes the task.

The policy id predates edits and is kept so stored reports stay comparable.

Evaluation policy `grogoni.business.records.outcomes.v1` scores the step from this report.

## Tests

- `tests/business-records-environment.test.ts`: manifest, capability scope, compiled approval,
  standing grants.
- `tests/runtime-capability-execution.test.ts`: a compiled `product.create` step waits, then creates
  once on confirmation.
- `business-task-routes.test.ts`: only the owner can start a task.
- `business-records-verification.test.ts` (PostgreSQL): pass, missing approval, owner demoted,
  record from another business.
- `business-records-task-controller.test.ts` (PostgreSQL): a two-step task through the real
  runtime, with an owner approval for each step, completes verified.

- `tests/business-records-planner.test.ts`: which messages are planned, and plan validation.
- `business-records-task-controller.test.ts` also drafts a task from a chat message, approves each
  step the way the card does, and refuses a plan with an invented id.
- `tests/inventory-task-card.test.tsx`: Approve and Reject on the card, and server routing.
- `tests/business-records-references.test.ts`: where references may appear, and resolution.
- `business-records-task-controller.test.ts` also runs supplier, product, then a purchase of both,
  and checks the owner approved the purchase with the created records' real ids.
- `business-records-task-controller.test.ts` also edits a product's price and a customer's phone
  from a chat message, approving each step from the card, through to `COMPLETED`.
- `tests/business-records-planner.test.ts`: edit requests, edits planned by id and named from the
  shop's record, and clarification for unknown records, empty or invalid edits.
- `tests/runtime-capability-execution.test.ts`: an edit by id changes "Brown Sugar" even though the
  name says "Sugar", and its undo receipt names Brown Sugar; a missing id asks again before approval.
- `business-records-edit-verification.test.ts` (PostgreSQL): a passing edit, an edit of the wrong
  record, a record missing a requested detail, and a `1.0.0` task still verifying.
- `business-task-routes.test.ts`: an edit without an id is refused.

## Not included

- Planning makes one model call while the chat message is processed.
- The planner sees at most 200 products, 200 customers and 200 suppliers. A record beyond those
  cannot be edited in a task yet; the planner asks which record is meant, and chat edits still
  work.
