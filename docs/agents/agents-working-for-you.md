# Agents working for you

Status: implemented in web and API. Deployment follows the merged release.

An owner can let several agents act in the shop's name: the shop's own agent, and outside agents
connected with an MCP access token. **Agents working for you** puts all of them in one place, in
Agent settings, so the owner can see who can do what and disconnect an agent.

## What it shows

`AgentsWorkingForYouPanel`, in its own settings group (`settings-group-agents`) after Business:

- **The shop's own agent**, from the saved agent profile (not the unsaved draft):
  - live or draft;
  - its own limits in the owner's numbers: discount ceiling, credit days, substitutes. Buyers
    see only booleans (`docs/marketplace/agent-mandates.md`); the owner sees the numbers;
  - the standing grants still in force (`docs/agents/delegated-authority.md`), soonest to end
    first, or "Asks you before every record change";
  - "Change what it may do", which opens Agent behaviour, where the policy and grants are edited.
- **Connected agents**: every MCP access token from `GET /v1/mcp/tokens` that is unrevoked,
  unexpired, and scoped to this shop or to all the account's shops (`shopId: null`). Each shows
  read or read-and-act access, last use and expiry.
  - Disconnect takes two taps, then calls `DELETE /v1/mcp/tokens/:tokenId`.
- **Connect an agent** (`ConnectAgentForm.tsx`): a name, read access, and optionally act access
  (propose actions, sync catalogue, update order status), which needs the owner PIN. The PIN is verified with
  `POST /auth/pin/verify` first (the API only lets a PIN-verified session create a connection when
  the account has a PIN), then `POST /v1/mcp/tokens` creates a 30-day connection for this shop.
  The shop's MCP link, the secret and a ready MCP client configuration are shown once, with copy
  buttons; the new agent joins the list at once.
- The platform rule, always: payments, messages to people, deletions and supplier orders wait for
  a person, whatever the owner allows.

## An outside agent proposes, a person approves

An agent connected through `/mcp` cannot approve anything, including its own requests:

- A runtime turn that needs confirmation goes to the owner's Kazi list. The agent gets
  `approval: { status: "waiting_for_owner", requestId }`, never the approval token. The store refuses
  a confirmation that arrives over MCP (`403 mcp_owner_approval_required`), so the rule does not rest
  on which tools are listed. The former tools `grogoni.confirm_runtime_action`,
  `grogoni.confirm_checkout` and `fulfillment.decide_dispatch_approval` answer with the same error.
- `grogoni.send_message` and `grogoni.send_secure_message` to anyone but the owner's own chat, and
  `grogoni.prepare_checkout`, also become Kazi requests. The owner sees the agent's connection name
  with the exact message, or the order with its price, before Allow. No standing grant lifts this. An
  end-to-end encrypted message cannot be shown, and the request says so.
- `grogoni.get_request_status` (`shopId`, `requestId`) tells the agent `waiting_for_owner`, `done`,
  `not_done`, `refused` or `expired`. Requests expire after 15 minutes, like every approval.
- The request belongs to a shop: the `shopId` argument, else the token's shop, else the account's
  only shop. Without one: `409 mcp_shop_required`. An account with no shop cannot have an outside
  agent message people or buy.
- Repeating a call with the same `idempotencyKey` returns the first request.

Still direct, under act access: actions that need no confirmation in the app either (adding a
product, or anything the owner's standing grants cover), notes in the owner's own agent chat, the
shop-system catalogue and order-status API, and the `fulfillment.*` tools other than approvals. A
dispatch approval is decided by a signed-in dispatcher in Logistics (`DispatchApprovals.tsx`).

## Activity

Activity before the feature is deployed is not available. A token's activity panel shows at
most its 50 most recent recorded tool responses, with the tool name, response/error and time.
A response does not mean a proposed action was executed: it may be waiting for the owner.
Arguments and results are not recorded in these activity entries. Calls that fail before a tool
returns a result are not recorded. The activity endpoint requires a PIN-verified session for the
token's account and returns 404 to other accounts.

Actions waiting for the owner across their own conversations appear in Kazi
(`docs/agents/agent-jobs.md`).

## Deploy and rollback

Deploy API and web. Rollback: redeploy the previous API and web builds; the older API ignores
the new audit records.
