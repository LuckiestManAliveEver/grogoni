# Business Records Environment

Status: implemented. Environment `grogoni.business.records@1.0.0`, `LIVE`, `ACTIVE`.

## What it is for

The shop agent can plan a multi-step task that creates any of the shop's own business records.
The shop owner approves every step before it changes anything. The inventory environment
(`grogoni.retail.inventory`) only drafts purchase orders. This environment covers the shop's
everyday records:

| Capability        | Creates                          | Committed in           |
| ----------------- | -------------------------------- | ---------------------- |
| `product.create`  | A product                        | `cp2_products`         |
| `customer.create` | A customer                       | `cp2_customers`        |
| `supplier.create` | A supplier                       | `cp2_suppliers`        |
| `invoice.draft`   | A draft invoice                  | `cp2_invoices`         |
| `sale.record`     | A sale, with its invoice         | `cp2_sale_records`     |
| `purchase.record` | A purchase from a known supplier | `cp2_purchase_records` |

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

## Running a task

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
status while a step waits. Uncertain or failed steps are never replayed. Driver:
`business-records-task-controller.ts`, served through the existing task controller wiring.

## Verification policy `grogoni.business.records.created.v1`

Implemented in `business-records-verification.ts`, called by the shared verifier:

- **CONSTRAINT:** exactly one claimed approval for this action's id, tool and arguments in the
  task conversation, a turn whose `confirmationSatisfied` is true, and an actor who is still the
  owner. A write that ran without this evidence fails rather than staying inconclusive.
- **PERSISTENCE:** the record id the tool returned is committed in the capability's table for this
  business.
- **OUTCOME:** that record and the tool result both belong to this business.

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

## Not included

- The chat agent does not yet start these tasks from a message. A client or a later model-planning
  step must post the plan.
- There is no screen that lists a waiting step's approval outside the task conversation.
