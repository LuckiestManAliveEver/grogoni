# Delegated authority (standing delegations)

Status: implemented and tested in the API runtime (2026-12-02). Not deployed. No settings UI yet.

An owner or manager can authorize the shop agent **once** to carry out a confirmation-gated action
without asking each time, within limits and until an expiry. The API planner enforces it; the
model never decides it, and a client cannot grant it except through the authorized profile update.

## Where it lives

`instructionPolicy.standingDelegations` in the shop's agent profile
(`PUT /businesses/:businessId/agent-profile`, which requires `membership:manage`). Reusing the
profile means a grant is versioned, rolled back and audited with the rest of the agent's policy,
on both the Node API and the Edge function (which bundles the same store).

```json
{
  "id": "customers",
  "toolName": "customer.create",
  "maxAmount": null,
  "maxQuantity": null,
  "expiresAt": "2027-01-01T00:00:00.000Z"
}
```

- `grantedBy` and `grantedAt` are stamped by the server. A re-save with unchanged terms keeps
  the original grant; changed terms count as a new grant by the person saving.
- At most 12 grants. Each must expire in the future, within 365 days.
- An update that leaves out `standingDelegations` keeps the stored grants. An explicit `[]`
  revokes them all.
- Every change is audited as `agent_profile.standing_delegations_changed`, listing the terms and
  the revoked IDs. Every action a grant allows is tagged on its plan (`standingDelegationId`)
  and in the runtime telemetry (`authorization: "standing_delegation"`, with the grantor).

## What can be delegated

`product.update`, `product.field.add`, `customer.create`, `customer.update`, `supplier.create`,
`supplier.update`, `invoice.draft`, `receipt.scan`.

These can never be delegated: anything that moves money or messages someone outside the shop, or
that deletes, submits, checks out or confirms an import or receipt. That covers
`payment.record`, `messaging.send`, `commerce.checkout`, `product.delete`, `procurement.*`,
`receipt.confirm` / `correct` / `cancel` and `document_import.confirm`. Saving one is refused
with `400 standing_delegation_tool_not_delegable`.

Tools that need no confirmation (for example `sale.record` and `product.stock_adjust`) already
run directly. A grant changes nothing for them.

## When a grant applies

All of these must hold:

1. The actor's role allows the tool. A grant never widens a role.
2. The tool's own policy checks pass: restricted actions, validation and grounding.
3. The call is not live voice, a channel delegation, a portable skill or a regeneration, and is
   not bound to a skill that asks for `owner` confirmation.
4. The grant is unexpired, and every value in the input is within its limits:
   - money values (any field ending in price, amount, total, cost, discount or balance) are at
     most `maxAmount`;
   - quantities are at most `maxQuantity`;
   - a `null` limit means no limit on that dimension.

The owner's `ownerApprovalRequiredFor` list does not block a grant. By default that list names
every gated tool. A grant is the owner's narrower, later decision for one tool, so it takes
precedence until it expires or is revoked; then the list applies again.

## Not implemented

- A settings screen for creating, viewing and revoking grants. Only the API exists today.
- Conversational granting, where the agent offers a standing grant after a confirmation.
- The "My Assistant" (Grogoni Daemon) chat cannot act on a shop. It runs the model with no tools.
  Business actions go through the shop agent's thread, or through
  `/business <id> /skill …`, which forwards the instruction to the shop agent as the owner.
