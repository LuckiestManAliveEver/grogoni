# The owner-route bundle budget

`pnpm check:web-bundle-budgets` (`scripts/check-web-bundle-budgets.mjs`, run in CI) fails when
opening the owner app downloads more than its budget: the `GrogoniApplication` chunk plus every
chunk it statically imports that the first page has not already loaded
(`scripts/web-bundle-measurements.mjs`). Moving code into a sibling chunk that loads with it saves
the user nothing, so it does not count as a saving.

Deferring code the first screen does not need is the first answer to growth. The budget has been
raised before, but only with the owner's approval and only after deferring was tried.

## Where it stands

| Date       | Owner route | Budget  | What changed                                                      |
| ---------- | ----------- | ------- | ----------------------------------------------------------------- |
| 2026-12-04 | 189.37 KiB  | 210 KiB | Budget raised with the owner's approval                           |
| 2026-12-08 | 209.41 KiB  | 210 KiB | Normal feature growth; 0.6 KiB left                               |
| 2026-12-08 | 175.18 KiB  | 210 KiB | Phone parsing, business setup and the new-message picker deferred |

## Phone parsing loads on demand

`libphonenumber-js` with its country metadata is about 29 KiB gzip. It was the largest single
piece of the owner route, and every use of it runs after the person acts or a request returns:

| Use                                                  | Now                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| Shop setup (`BusinessSetupPanel`)                    | Lazy panel, loads when setup opens                                                |
| New message (`RecipientPicker`)                      | Lazy panel, "Opening contacts…" while it loads                                    |
| Shop phone on registration (`useBusinessSetupState`) | `await loadPhoneTools()` before registering                                       |
| Start a chat by number (`useChatInboxState`)         | `await loadPhoneTools()` before creating it                                       |
| Phonebook sync and device copy (`useNetworkState`)   | Read once loaded; dropped after sign-out; a failed load retries on the next graph |
| Native contact picker (`contacts-access.ts`)         | Loaded alongside the device's contact list                                        |
| SMS handoff (`smsComposerRoute.ts`)                  | Built once loaded; a failed load shows a dialog; dropped if the chat changed      |

`loadPhoneTools()` (`apps/web/src/phone-tools-loader.ts`) loads `apps/web/src/phone-tools.ts`, the
one module that gathers these functions, through deployment recovery
(`ownerModuleKeys.phoneTools`). The phonebook's storage-only helpers moved to
`phonebook-device-storage.ts`, so signing out still clears the device copy synchronously.

The SMS handoff and the new-message picker often run offline, and each deploy renames their
chunks. So the composer fetches both once the page is idle (`scheduleMessagingWarmup` in
`apps/web/src/prefetch.ts`), whatever the data-saving profile: they are in the browser cache before
the connection drops. Offline mode also precaches them with every other `assets/` chunk. If the
handoff still cannot load, a dialog says so where it would have opened
(`messaging/SmsHandoffUnavailable.tsx`, in the main bundle so it can show), with wording for
offline and for a newer build being set up, and the draft is kept. A contact sync loads phone
parsing before it writes to the server, so a failed load syncs nothing rather than syncing behind
an error, and one that finishes after sign-out does not write the device copy back.

The budget check also fails if phone parsing comes back into the owner route or the initial page
(`findEagerlyLoadedDeferredLibraries`: it looks for `country_calling_codes`, a key of the phone
metadata, and fails too if no built file has it, so an upgrade that renames it cannot switch the
check off). A static import of `libphonenumber-js` or `phone-tools.ts` from always-loaded code
would otherwise add 29 KiB that both budgets have room for, with no error anywhere. The message
names `loadPhoneTools()` as the fix.

## Finding what to defer

```
pnpm analyze:owner-route                         # the largest modules and npm packages
pnpm analyze:owner-route --top 60
pnpm analyze:owner-route --trace <package>       # the import chains that pull a package in
pnpm analyze:owner-route --no-build --trace <package>   # reuse the last analysis build
```

It builds with `apps/web/vite.analyze.config.ts` (the production config plus a record of every
chunk's modules and imports, written to `node_modules/.cache/owner-route-analysis/` with a copy of
that build's manifest, never to `dist`, which a publish uploads whole). `--no-build` reuses those
records and refuses them if they do not match their manifest. Per-module gzip sizes add up to more than the chunk's real
gzip, so use them to rank, and the budget check for the total. `--trace` first says whether the
package actually ships in the owner route: Rollup drops a chain whose functions nothing calls.
After a change, the budget check is the final word.

Then defer the largest piece the first screen does not need: a panel through `lazy()` with
`loadLazyModuleWithRecovery` and a `LazyModuleErrorBoundary`, or a function through a loader like
`loadPhoneTools()` awaited where it runs. Add a test that the deferred path still works.

## Tests

- `tests/web-bundle-budget.test.ts`: what the budget measures, and the deferred-library check
  (owner route and initial page).
- `tests/owner-route-analysis.test.ts`: the analysis behind `pnpm analyze:owner-route`, including
  exact package matching for `--trace` and refusing records from another build.
- `tests/lazy-phone-panels.test.tsx`: the new-message picker loads when opened and still starts
  a chat.
- `tests/use-network-state-phonebook.test.tsx`: the device copy appears once phone parsing loads,
  not after sign-out (also mid-sync), and again on the next graph after a failed load; a sync
  whose phone parsing fails posts nothing.
- `tests/business-setup-phone-deferred.test.tsx`: shop registration from the form and from chat
  still sends the normalized number; a failed load on the form says so.
- `tests/sms-composer-route-deferred.test.tsx`: the SMS handoff opens once loaded, never over a
  conversation the person switched to, only for the newest request (even when the older one
  loads last), and with a dialog when the load fails.
- `tests/messaging-warmup.test.ts`: the idle warm-up fetches phone parsing and the picker once,
  retries after a failure, and fetches nothing when cancelled.
