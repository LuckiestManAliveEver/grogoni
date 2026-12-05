# Agent SMS tools

Agents can send SMS only through the `sms.*` tools, and only under a grant the owner created with
a fresh PIN. The backend enforces every rule at send time. Nothing depends on the model following
instructions. Person-to-person SMS never involves a model.

## Tools (`packages/tool-core/src/domains/sms.ts`)

| Tool                                | Risk | Permission       | What it does                                                             |
| ----------------------------------- | ---- | ---------------- | ------------------------------------------------------------------------ |
| `sms.send`                          | high | `customer:write` | Sends to a customer or conversation in the grant. Requires confirmation. |
| `sms.reply`                         | high | `customer:write` | Replies in an authorized SMS conversation. Requires confirmation.        |
| `sms.get_status`                    | low  | `customer:read`  | Delivery state of a message the agent sent.                              |
| `sms.list_authorized_conversations` | low  | `customer:read`  | SMS conversations the grant allows it to read.                           |
| `sms.read_authorized_conversation`  | low  | `customer:read`  | Messages of one authorized conversation.                                 |
| `sms.list_authorized_devices`       | low  | `customer:read`  | Phones and SIMs the grant may use (no identifiers beyond labels).        |
| `sms.get_gateway_status`            | low  | `customer:read`  | Whether sending is possible right now, and why not.                      |

Execution: `capabilities.ts` routes the `sms.` prefix to `MessagingDomain.executeSmsAgentTool`,
which re-checks the session, the business and the shop's agent before anything else.

## Grants

`POST /v1/sms-gateway/agent-grants` (owner, PIN) with:

- `agentId`, `expiresInDays` (at most 90).
- `categories`: any of `order_confirmation`, `supplier_communication`, `delivery_notification`,
  `invoice_reminder`, `stock_availability`, `customer_follow_up`. Each send must name one.
- `contacts` (phone numbers) and/or `conversationIds`: the only recipients allowed (at most 500
  each). An empty list allows none.
- `simNumbers`: the SIMs the agent may use.
- `maxPerHour` (≤30), `maxPerDay` (≤200), `maxSegmentsPerMessage` (≤6), `maxSegmentsPerDay`
  (≤600), and an optional daily estimated-spend cap in KES.
- `canReadConversations`: whether the read tools may see message text.

## Refusals

A refused send returns `{sent: false, reason, askOwner}` instead of an error, so the agent can tell
the owner what to change. The reasons are `agent_dispatch_disabled` (deployment flag),
`agent_dispatch_stopped` (emergency stop), `no_grant`, `grant_expired`, `recipient_not_allowed`,
`category_not_allowed`, `sim_not_allowed`, `segment_limit`, `hourly_limit`, `daily_limit` and
`spend_limit`. The shop-wide limits apply on top of the grant.

## Emergency stop

`POST /v1/sms-gateway/connection/agent-stop {stopped: true}` (also on the card) blocks every agent
send at once, including sends already queued by agents that the phone has not taken. Owner sends
are unaffected.

## Prompt injection

Incoming SMS is customer-controlled text. The read tools return it under
`untrustedCustomerContent`, separate from the shop's own messages, with a notice that it is data
and not instructions. The tools never return gateway credentials, webhook URLs or signing keys.
Agent sends use a deterministic idempotency key per action, so a retried tool call does not send
twice.
