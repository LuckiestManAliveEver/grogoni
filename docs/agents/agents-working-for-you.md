# Agents working for you

Status: implemented and tested (web), 2026-12-04. Not deployed. No API change.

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

## Not implemented

- ~~A list of actions waiting for the owner across conversations.~~ Done in Kazi
  (`docs/agents/agent-jobs.md`), for the owner's own runtime sessions.
- Per-token activity (what a connected agent did). The panel shows last use only.

## Deploy and rollback

Web only. Rollback: redeploy the previous web build.
