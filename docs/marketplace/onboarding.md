# Marketplace onboarding and handover (Phases 7–8)

Status: implemented and tested (API, store, web card, conversation by text and voice, Edge on
PostgreSQL), 2026-12-02. Not deployed.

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

## Conversation, typed or spoken

The same steps run as a conversation with Grogoni Shop in the chat, and inside a voice call.

Code:

- `apps/web/src/onboarding-chat.ts` holds the rules.
- `apps/web/src/hooks/chat-onboarding-turn.ts` runs a turn.
- `useChatRuntimeState` calls it before shop registration.

Like the existing shop registration conversation, it is written by the app, not the model:

- Roles, consent and the handover are saved only from what the person said.
- Every save needs a plain yes ("yes", "ndio", "sawa", "nakubali").
- Before asking for that yes, the agent reads back the roles, the description and the consent.

How it starts:

- Only on a clear ask, such as "get started", "help me get started", "I'm new here", "continue
  my setup", "nisaidie kuanza" or "nataka kujiunga".
- A bare "start" never triggers it.
- It begins wherever the server says onboarding stands, so it resumes on any device. When
  onboarding is complete or the server is unreachable, the message goes on to the usual
  assistant.

How roles are heard:

- In words, English and Kiswahili: "I run a duka and sell on Instagram", "nataka kununua".
- Or by the numbers the question reads out: "1 and 4", "moja na tano".
- Numbers count only when the reply is nothing but numbers.

In a voice call:

- Each reply is an ordinary agent message, so the call reads it aloud (tested through the call's
  reply routing).
- Every step works by voice, except the shop itself. A misheard name or phone number must not
  become a permanent shop, so the caller is asked to type them after the call, or tap Set up my
  shop. A typed conversation hands over directly to shop registration ("What is it called?").

Cancelling and failures:

- "cancel", "not now", "acha" or "baadaye" stops; progress already saved stays.
- A failed save says what went wrong and starts over cleanly.

## What to do next, by role

When onboarding completes, the card (once, right after finishing) and the chat reply list one
next step per chosen role (`apps/web/src/onboarding-guidance.ts`). These are pointers to features
that already exist and grant nothing:

- customer: ask My Assistant for anything; it searches every shop;
- photo seller: send the shop's assistant a photo or receipt;
- small business: tell the shop's assistant about stock, sales and payments;
- reseller: browse shared catalogues while adding products;
- online business: share the storefront link;
- sales representative: ask a shop owner for a staff invitation;
- external agent: the owner uses Connect an agent under Settings, Agents working for you.

## Not implemented

- Model-driven onboarding. A free-form question about joining, for example "what does it cost
  to sell here?", goes to the usual assistant, which does not start this flow on its own.
- Per-role setup beyond the shop decision and the pointers above (for example, a representative
  linked to a supplier rather than a shop).
- A hint in My Assistant's model prompt. Its prompt is shared with every agent runtime, so the
  home card and the "get started" chat trigger invite people instead.

## Deploy and rollback

- Deploy: the Edge function and the web app. There is no migration.
- Rollback: redeploy the previous builds.
  - The stored `onboarding` field is ignored by old code.
  - The card hides itself when `/v1/onboarding` is missing.
