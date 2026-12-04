# Public agent mandates

Status: implemented and tested (Node, Edge on PostgreSQL, web), 2026-12-04. Not deployed.

Every shop on Grogoni is answered by its own agent. A buyer, or a buyer's agent, should know what
that agent may agree to before starting a conversation. The **public agent mandate** says so,
with every public storefront.

## What is published

`agentMandate` on each `PublicStorefrontSummary` (`GET /public/storefronts` and
`GET /public/storefronts/:agentId`, Node and Edge):

| Field                   | From the shop agent's `instructionPolicy` | Meaning                             |
| ----------------------- | ----------------------------------------- | ----------------------------------- |
| `negotiates`            | `negotiationAllowed`                      | May negotiate price                 |
| `offersCredit`          | `creditSalesAllowed`                      | May agree to pay-later terms        |
| `substitutesOutOfStock` | `substituteOutOfStockAllowed`             | May offer a substitute              |
| `confirmedByShopStaff`  | Platform rule, not shop policy            | Steps a person at the shop confirms |

`confirmedByShopStaff` lists `payments`, `messages_outside_shop`, `deletions` and
`supplier_orders`: the tools that can never be delegated (`docs/agents/delegated-authority.md`).
It is empty for Grogoni Shop, which the Marketplace Agent runs with no people and which takes no
payment.

## What is never published

Booleans only. The discount ceiling, credit days, standing delegations and every other policy
field stay private: a published ceiling would undercut the shop's own negotiation. The test asserts
none of them appear in the response.

## Where it is computed

- Shared: `publicAgentMandate()` in `packages/shared-types/src/public-agent-mandate.ts`.
- Node and the bundled Edge store: `Cp2Store.publicStorefrontForBusiness`, from the stored profile
  without hydrating it (the directory maps every shop). A shop that never saved a profile gets the
  defaults, which allow none of the three.
- Edge directory query: `edgePublicAgentMandate()` in `supabase/functions/api/public-routes.ts`,
  reading `cp2_agent_profiles.record->'instructionPolicy'`. Edge files import no workspace
  package, so `tests/public-agent-mandate.test.ts` checks the mirror for every combination.

## Web

The shop directory card (`MarketplaceModeCard`) adds one line, for example "Its agent can
negotiate · A person at the shop confirms every payment". Copy lives in
`apps/web/src/agent-mandate.ts` and never names a limit. A server older than the field sends no
`agentMandate`, and the card shows nothing.

The shop's own page (`PublicStorefrontChat`) shows `StorefrontAgentMandate` under the welcome
message: a collapsed "What this shop's agent can agree to" with three groups, "It can", "It
cannot" and "A person at the shop confirms". Empty groups are left out, so Grogoni Shop shows no
staff promise.

## Deploy and rollback

No migration. Deploy the Edge function, then the web app. Rollback: redeploy the previous builds;
old web ignores the field and new web hides the line without it.
