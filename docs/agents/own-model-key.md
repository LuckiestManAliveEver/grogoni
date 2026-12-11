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

## How a turn uses it

`Cp2Store` wraps the model resolver. For each resolution it asks `OwnModelKeyDomain.activeKeyFor`
for the shop's key (null when none is saved, it is off, or it no longer decrypts) and passes it as
`ownApiKey`. `createOpenRouterRuntime().resolve` then returns the same configured model on that
key (`resolveWithKey`, cached per model and key hash). Local and device models ignore it.

On Edge the resolver runs inside the model-call ledger (`edge-model-deferral.ts`), so deferral
and replay work as before; the ledger fingerprint holds the key's sha256, never the key. Edge
loads the key wherever the shop is in scope (the default business predicate).

With the owner's key, the hosted model is runnable for that shop even where the deployment has
no platform key.

## Not covered

- The key is not checked with OpenRouter when saved. A wrong key shows up as the provider's
  error on the next reply; the owner can replace or remove it.
- Background daemons and the live host keep using the platform key.
- Usage records do not yet mark which calls ran on the owner's key, and any platform usage
  limits apply to them as before.

## Data

`cp2_own_model_keys`: one row per shop (`entity_id` = business id). Deleted with the shop and by
the user purge script.
