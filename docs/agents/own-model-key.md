# The owner's own model key

A shop's helpers run on the deployment's hosted model (OpenRouter, platform-funded) unless the
owner decides otherwise. The owner may add their own OpenRouter key so the shop's chats run on
their account instead. It is the owner's choice alone, and it is off by default.

## Rules

- **Owner only.** `GET`, `PUT` and `DELETE /businesses/:id/own-model-key` need `business:write`
  and an owner membership. Managers and staff get 403 and the app shows them nothing.
- **Off by default.** Saving a key does not turn it on. The owner ticks "Use my key".
- **Never shown again.** The key is sealed with the API's secret envelope (`secret-box.ts`,
  AES-256-GCM, `v1:` format) before it is stored. Responses carry only whether a key is saved,
  whether it is on, and its last four characters. Audit events record on/off and "replaced",
  never the key or its hint. The table refuses an unsealed value (migration 155).
- **Same models only.** The key runs only the deployment's own hosted models
  (`OPENROUTER_MODELS`). It cannot name a model or an address, so it cannot send the shop's
  chats anywhere new.
- **Recovery probation** refuses `PUT` (it changes which account reads the shop's chats) and
  allows `DELETE` (it only returns the shop to the platform's model).
- **No helper tool.** A key must never pass through a chat, so the route group is exempt from
  tool coverage.

## Checked before it is used

Saving a new key, or turning a saved key on, first asks OpenRouter about it
(`GET https://openrouter.ai/api/v1/key`, `inference/openrouter-key-check.ts`). A refused key is
not saved (`own_model_key_rejected`, 400). If OpenRouter cannot be reached, nothing changes and the
owner is asked to try again (`own_model_key_unchecked`, 503). Turning the key off needs no check.

## Spending cap

The cap is the key's own limit, set by the owner on OpenRouter and enforced there, so it holds
even if Soko is wrong about spend. `GET /businesses/:id/own-model-key/spend` asks OpenRouter live
and returns the limit, how often it resets, and spend today and this month (US dollars). The card
shows "Spent this month: $7.50 · limit $20.00 (monthly)", or says the key has no limit, with a
link to set one.

## When the key stops working

During a chat, if OpenRouter refuses the key (HTTP 401/403) or it is out of credit or over its
limit (HTTP 402), the key **pauses itself** (`withOwnKeyFallback`, `own-model-key/fallback.ts`):

- that same reply is made on the platform's model, so a customer is never left without an answer;
- later chats use the platform's model while the key is paused;
- the owner gets one `own_model_key_paused` notice (refreshed, never repeated), and the card says
  why;
- saving the key again (checked with OpenRouter) clears the pause.

A provider outage or timeout is not the key's fault: it passes through unchanged, with no pause.

## How a turn uses it

`Cp2Store` wraps the model resolver. For each resolution it asks `OwnModelKeyDomain.activeKeyFor`
for the shop's key (null when none is saved, it is off or paused, or it no longer decrypts). It
resolves the platform adapter as usual and, when there is a key, the same configured model on it
(`ownApiKey` → `createOpenRouterRuntime().resolve` → `resolveWithKey`, cached per model and key
hash), wrapped in the fallback above. Local and device models ignore the key.

On Edge the resolver runs inside the model-call ledger (`edge-model-deferral.ts`), so deferral
and replay work as before: a recorded refusal replays as the same `ModelRuntimeError`, so the pause
and the fallback call happen the same way in the attempt that commits. The ledger fingerprint holds
the key's sha256, never the key. Edge loads the key wherever the shop is in scope.

With the owner's key, the hosted model is runnable for that shop even where the deployment has
no platform key.

## Which chats use it

Every model call that runs for the shop: its helpers (Daftari, Msemaji and Stoo are names on the
shop's one agent, not separate engines), its storefront replies, shop skills and shop
instructions run by the background lane, and My Assistant while a shop is active (model choice
there is My Assistant's own picker). Every hosted result carries `billedTo` (`owner_key` or
`platform`), and the run trace of a shop's own chat turns keeps it.

Two things stay on the platform's key, on purpose:

- **My Assistant's personal chat** with no shop: it is not the shop's.
- **The live host's script writer**: live host routes never read the database (a viewer's
  question must not hold a connection), so they cannot see the shop's key. The video itself is
  billed to the platform's fal account in any case.

## Data

`cp2_own_model_keys`: one row per shop (`entity_id` = business id). Deleted with the shop and by
the user purge script.
