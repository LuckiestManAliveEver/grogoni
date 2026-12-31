# Agent jobs, receipts and undo

Status: implemented and tested (API and web), 2026-12-06. Not deployed.

A shopkeeper should not need to know what a runtime session or turn is. **Kazi** (Jobs) shows
the shop's helpers at work as three groups: waiting for you, working, done today. A finished job
opens as a **receipt**: what changed in the shop, before and after, with **Undo** where the change
has a safe inverse.

## API

### `GET /businesses/:businessId/runtime/jobs`

Returns `{ jobs: AgentJobSummary[] }` (`packages/shared-types/src/agent-jobs.ts`), newest first,
at most 50 (`?limit=` lowers it).

- A job is a runtime turn in **the caller's own runtime sessions** whose tool changes the shop.
  Read-only tools (`readOnly: true` in the tool registry: listing products, reports) and
  `unknown.clarify` are conversation, not jobs. Other users' sessions are never listed, the same
  rule as `GET /runtime/sessions`.
- `state`:
  - `waiting`: a `needs_confirmation` turn that is still answerable: not confirmed, not rejected,
    and younger than the 15-minute confirmation lifetime. Carries `confirmationToken` and
    `runtimeSessionId`, so Allow is the normal confirm turn and Refuse is
    `POST /runtime/approvals/reject`.
  - `done`: the tool executed (`plan.executedAt` set).
  - `blocked`: the tool did not execute.
- `label` is the tool's Shop Hub label (`{ en, sw }`) from the canonical registry, when it has one.
- `outsideAgent` is the connection name when an outside agent asked over MCP, else `null`. Kazi says
  who asked (`docs/agents/agents-working-for-you.md`).
- `receipt` is present for supported product, customer and invoice tools (below).

Answering a confirmation (confirm or reject) now sets `approvalResolvedAt` on the turn that asked,
so it leaves "waiting" at once instead of after expiry.

### `POST /businesses/:businessId/runtime/jobs/:turnId/undo`

Applies the receipt's inverse and returns `{ job }` with `receipt.undoneAt` set. Errors:

| Status | Code                       | When                                                    |
| ------ | -------------------------- | ------------------------------------------------------- |
| 404    | `agent_job_not_found`      | No such turn in the caller's own sessions for this shop |
| 409    | `agent_job_not_undoable`   | No receipt, or the change has no safe inverse           |
| 409    | `agent_job_already_undone` | Undone before                                           |
| 409    | `agent_job_changed_since`  | The record no longer matches what the helper left       |

The undo runs through the same domain methods the tool used (`updateProduct`,
`adjustProductStock`, `deleteProduct`, `updateCustomer`), so role permissions, audit and stock
movements apply as for any edit. It records a `runtime.turn_undone` audit event. Trusted-device
recovery probation allows it (`recovery-probation-routes.ts`), like the confirm and reject routes.

## Receipts

`executeRuntimeCapabilityWithReceipt` (`services/api/src/cp2/domains/agent-runtime/
runtime-action-receipts.ts`) wraps the one canonical dispatcher, so auto-executed turns and
confirmed approvals record the same thing. It snapshots the target record before the tool runs
and reads it again after. The receipt is stored on the turn record (`cp2_runtime_turns.record`,
JSON), so no migration was needed.

| Tool                   | Changes recorded         | Undo                                 |
| ---------------------- | ------------------------ | ------------------------------------ |
| `product.create`       | the new product          | delete it, if unchanged since        |
| `product.update`       | each changed field       | restore the previous values          |
| `product.stock_adjust` | stock before and after   | adjust stock back, if still the same |
| `product.delete`       | the removed product      | none (no restore exists)             |
| `customer.create`      | the new customer         | none (no customer delete exists)     |
| `customer.update`      | each changed field       | restore the previous values          |
| `invoice.draft`        | invoice number and total | none (no safe reversal exists)       |

Every inverse first checks that the record still matches what the helper left. A later edit by
anyone wins: the undo is refused with `agent_job_changed_since` rather than overwriting it. A
failure to build a receipt never fails the tool; the job simply has no receipt.

## Web

- `AgentJobsPanel.tsx` (Kazi), opened from the bottom bar's Kazi tab or Leo's "Review", as the
  `agent-jobs` module. It polls every 15 seconds while open. "Working" lists the account's active
  daemon tasks (`GET /v1/daemon/tasks`, queued or running), with Stop
  (`DELETE /v1/daemon/tasks/:id`, the route reminders already use).
- `JobReceipt` shows before → after rows in shop terms (prices as money), the request, the
  helper's reply, a link to the chat, and Undo.
- `HireHelper` ("Add a helper") turns a job into the agent profile the settings page edits:
  - Answer customers: the shop's agent live, an optional discount limit (negotiation policy) and a
    30-day standing grant for `invoice.draft`;
  - Keep stock records: grants for `product.update` and `receipt.scan`;
  - Keep customer records: grants for `customer.create` and `customer.update`;
  - Prepare invoices: a grant for `invoice.draft`.

  Grants are the existing standing delegations (`docs/agents/delegated-authority.md`); the planner
  enforces them. Payments, messages to people and deletions still always ask.

- `useAgentJobs` (`hooks/useAgentJobs.ts`) polls the job list every 30 seconds for the Kazi badge,
  Leo and the seller canvas's job turns (docs/frontend/frontend.md, "Seller canvas"). Job views
  and the badge also refresh when this tab changes the shop's runtime or an account realtime hint
  arrives. Polling remains the fallback when the stream is unavailable.
- Owners and managers can see aggregate counts of available team work and up to 20 completed or blocked
  activity rows. Those rows contain only the tool's shop label, status and time; they do not expose
  another member's request, reply, conversation, identity or approval token. The server checks the
  role before returning the summary. Waiting approvals remain visible only to their own requester.

## Not implemented

- Full job details and actions from other users' sessions. The team summary is read-only and
  deliberately excludes private conversation details and approval tokens.
- Undo for deletes, payments, invoices, messages and supplier tools. They need restore or reversal
  operations in their domains first.

## Tests

`tests/agent-jobs.test.ts` (API: job states, stock and price receipts, undo, already undone,
changed since, rejected and confirmed confirmations, another owner refused) and
`tests/merchant-shell.test.tsx` (web: Kazi groups, Allow, Refuse, receipt and Undo, adding a
helper).

## Deploy and rollback

API and web. The API change is additive (two routes, two optional turn fields). Rollback: redeploy
the previous API and web builds; stored receipts are ignored by the old build. The runtime job
sync collection introduced in migration 152 is retained on rollback to preserve history. An API
build must recognize `runtime_jobs` before it can read that journal; deploy a compatible build when
rolling back the feature rather than an older build that rejects the collection.
