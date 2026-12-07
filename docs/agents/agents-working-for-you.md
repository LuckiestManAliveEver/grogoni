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
  (sync catalogue, update order status), which needs the owner PIN. The PIN is verified with
  `POST /auth/pin/verify` first (the API only lets a PIN-verified session create a connection when
  the account has a PIN), then `POST /v1/mcp/tokens` creates a 30-day connection for this shop.
  The shop's MCP link, the secret and a ready MCP client configuration are shown once, with copy
  buttons; the new agent joins the list at once.
- The platform rule, always: payments, messages to people, deletions and supplier orders wait for
  a person, whatever the owner allows.

## Activity

Activity before the feature is deployed is not available. A token's activity panel shows at
most its 50 most recent recorded tool responses, with the tool name, response/error and time.
A response does not mean a proposed action was executed: it may be awaiting confirmation.
Arguments and results are not recorded in these activity entries. Calls that fail before a tool
returns a result are not recorded. The activity endpoint requires a PIN-verified session for the
token's account and returns 404 to other accounts.

Actions waiting for the owner across their own conversations appear in Kazi
(`docs/agents/agent-jobs.md`).

## Deploy and rollback

Deploy API and web. Rollback: redeploy the previous API and web builds; the older API ignores
the new audit records.
