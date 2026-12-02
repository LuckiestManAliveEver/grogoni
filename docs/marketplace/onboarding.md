# Marketplace onboarding and handover (Phases 7–8)

Status: implemented and tested (API, store, web card, Edge on PostgreSQL), 2026-12-02. Not
deployed. Conversational and voice onboarding are partial; see "Not implemented".

Grogoni Shop helps someone take part in the marketplace once, then steps back. A shop owner ends
up with their shop's own agent as their business assistant. Grogoni Shop never gains access to
that shop.

## API (Node and Edge: the Edge bundles the same store)

| Route                           | Session                   | Does                                                                                    |
| ------------------------------- | ------------------------- | --------------------------------------------------------------------------------------- |
| `GET /v1/onboarding`            | any                       | The onboarding view, derived from records                                               |
| `PUT /v1/onboarding`            | PIN-verified              | `participantRoles`, `acceptTerms: true`, `businessDescription` (≤ 500 chars). Resumable |
| `POST /businesses`              | PIN-verified, owner phone | Unchanged: creates the shop, one owned shop per account                                 |
| `POST /v1/onboarding/provision` | PIN-verified, shop owner  | Saves the shop's own agent profile (platform default runtime). Idempotent               |
| `POST /v1/onboarding/handover`  | PIN-verified, shop owner  | The formal handover (below). Idempotent                                                 |

Participant roles: `customer`, `photo_seller`, `sales_representative`, `small_business`,
`reseller`, `online_business`, `external_agent`.

- A person may choose several.
- Only `photo_seller`, `small_business`, `reseller` and `online_business` lead to a shop.
- A customer, sales representative or external agent completes onboarding once they have chosen
  roles and accepted the terms. They never create a shop.

## State

Storage:

- Stored in the account's marketplace-level intro record (`cp2_marketplace_intro_states`, key
  `<accountId>:marketplace`) under `onboarding`.
- The record holds only the person's choices: roles, consent time and description. It also holds
  the handover (business, agent, time) and the completion time.
- No migration: the record is `jsonb`.

The view (steps: account, consent, shop, agent, marketplace, handover):

- Each step is `not_needed`, `pending` or `done`.
- Each step is **derived on every read** from the real records:
  - a PIN-verified session;
  - an owned shop;
  - a stored agent profile;
  - a storefront that is not private;
  - a handover recorded for that shop.

What follows from deriving it:

- An interrupted onboarding resumes at the right step, on any device or isolate. The tests check
  this across a process restart and across fresh Edge isolates.
- Repeated or retried calls cannot duplicate anything:
  - `POST /businesses` refuses a second owned shop;
  - provisioning skips a shop that already has a profile;
  - handover returns early once recorded.

## Provisioning (8.1)

Provisioning saves the shop's agent profile with its normal defaults:

- the shop's identity and owner;
- the agent identity `account-…`;
- the platform default runtime: Grogoni engine with GPT-6 Luna via OpenRouter, the same default
  every new shop gets;
- tenant-scoped context and the existing capability and skill bindings.

The owner can change all of it later in the agent settings; onboarding never needs repeating
(tested). Marketplace discovery is the storefront's existing default (listed unless the owner makes
it private).

## Formal handover (8.2)

`POST /v1/onboarding/handover`, after terms are accepted and the agent is provisioned:

1. Moves the onboarding description into the shop agent's own `knowledge`, quoted as the owner's
   words.
2. Switches off the account assistant's temporary **Set up a store** permission
   (`assistant.permissions_updated`, reason `marketplace_onboarding_handover`).
   - The owner can turn it on again in My Assistant details.
3. Records the handover, and marks onboarding and the marketplace intro complete.
4. Audits `onboarding.handover_completed`, including whether the description moved and whether
   the permission was revoked.
5. Returns an `introduction` of the shop's own agent, now the primary business assistant.

Grogoni Shop's operator has no membership in any merchant shop: it is never created, and the test
asserts only the owner is a member. After handover the shop agent owns all further business
onboarding (Phase 8.3): products, photos, prices, relationships, workflows and memory.

## Web

`MarketplaceOnboardingCard` (`HomeMarketplace` on the home screen of a signed-in account):

- role chips;
- an optional "What do you sell?" field for seller roles;
- a plain-words consent box (listing, permissions, privacy);
- then "Set up my shop" (the app's usual setup, with phone and PIN), "Set up my shop's
  assistant", "Hand over", and the introduction.

It hides itself when onboarding is complete or the server cannot be reached.

## Not implemented

Conversational and voice onboarding inside Grogoni Shop's chat:

- The API is ready for it.
- The existing My Assistant chat can already create the shop (`viaAssistant`).
- Nothing yet drives roles, consent, provisioning and handover from a conversation, by text or
  voice.

Per-role setup beyond the shop decision:

- Representatives working for a supplier.
- External agents connecting through MCP: the existing MCP token flow applies, and onboarding
  only records the role.

## Deploy and rollback

- Deploy: the Edge function and the web app. There is no migration.
- Rollback: redeploy the previous builds.
  - The stored `onboarding` field is ignored by old code.
  - The card hides itself when `/v1/onboarding` is missing.
