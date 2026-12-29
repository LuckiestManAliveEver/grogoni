# Production readiness

The one current answer to "is it ready, and what is left?". Reviewed 2026-12-29 at `e0d2ac3` plus the
fixes below. Older checklists are evidence of their own date, not of today.

## The product, in one line

One market, by voice, for shoppers and shopkeepers; everything else opens inside it
([market](frontend/market.md)). New work should make that better or wait.

## Must happen before inviting real shops

Only someone with the production accounts can do these.

1. **Bring production up to date.** Migration `156_storefront_wants.sql` is not applied, while the web app
   that uses it has been live since 2026-12-23. The shop and account purges have failed since then. Whether
   the matching API is deployed could not be checked from the review. Follow
   [Release order](../deployment.md#release-order), then run both purges by hand from the Actions tab.
2. **Turn on automatic API deployment** (same page), so this cannot recur.
3. **Stock a real shop.** The public directory lists Grogoni Shop and one shop with no goods.
4. **Approve the legal pages.** The privacy policy and terms are drafts without a legal entity or contacts.
   `pnpm android:legal:gate` lists every missing field. Google Play also needs `pnpm android:identity:gate`.
5. **Try it on a cheap Android phone on Safaricom and Airtel.** Speed and voice have never been measured
   from Kenya.

## Fixed in this review

| What people met                                                                            | Cause                                                                                                      |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| A direct link to a chat used 40% of the screen, or ran 54 px off the bottom of a phone     | The market's panel broke the layout; its styles loaded with the 3D                                         |
| A direct link to a chat downloaded the 3D engine, and the hidden market could speak        | The market started behind every page                                                                       |
| Opening the shop right after launch waited behind about 25 background reads (24 s in test) | One request runs at a time and polling ranked with saves; now saves, then what the person opened, go first |
| "Soko" in shopkeepers' settings in both languages, an "S" as Grogoni's mark                | Left from the rename                                                                                       |
| Production fell behind for days while its health check said "ok"                           | The check never compared migrations; now it and both purges do                                             |
| Security scans red on every push                                                           | A vulnerable document reader (updated); three made-up test keys                                            |
| Ten browser tests broken unseen, sign-up among them                                        | CI ran five named files; now it runs them all                                                              |
| Unit tests failing on small machines                                                       | They read the computer's own core count                                                                    |
| A deployment guide whose settings stop the API or break passkeys                           | It described retired hosting                                                                               |

## Fixed after the UX review

Walked as a buyer on the live site and as a seller and buyer on a local stack, then fixed in phases.

| What people met                                                                   | Now                                                                                   |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Grogoni Shop's made-up prices, and boda and lorry fees no shop set, shown as real | Left out of the market and of product search; the buyer agrees the fee                |
| Tapping the "Sugar" answer asked the same question again, for ever                | The tap picks that good                                                               |
| A buyer's orders vanished once sent                                               | Kept on the device, with the shop's answer and what it wrote                          |
| A seller could accept an order without knowing how to reach the buyer or deliver  | The order shows the phone number and pickup, boda or lorry                            |
| After "Added 2" the card still said "1, Add to basket", so a tap ordered three    | The card shows and changes what is in the basket                                      |
| 700 goods in one list, each named twice, with nothing to search by                | A search box, one name each, in the language chosen                                   |
| "Which sugar?" without sizes or shops; English buttons in Kiswahili               | Size and shop shown; the market's own words follow the language                       |
| Unchosen delivery options looked chosen                                           | They look empty                                                                       |
| Opening a shop from the market ended on a chat card                               | It ends behind the new shop's counter                                                 |
| The first order came with a log-in form over a third of the screen                | One line; the form opens on a tap                                                     |
| Accepting told the buyer "It is ready for you"                                    | It says the order is accepted and what is left to agree                               |
| Answered orders still counted as unconfirmed in the chat                          | They stop counting; accepted ones show as "to hand over"                              |
| A seller speaking Kiswahili was answered in English                               | Answered in the language they speak                                                   |
| A near-blank screen until the welcome, about 7 s on a slow network, 14 s live     | A picture at once, the welcome at about 4.6 s in the same test; live not yet measured |
| The counter of a shop with no goods took 5 s or more to open for nothing          | It opens as soon as the shop's day is read                                            |
| The Android update box covered the talk bar                                       | Smaller, near the top, clear of the controls                                          |
| The market was purple and the chat green, like two apps                           | One green, one way back                                                               |

## Evidence

- Unit suite, static checks, bundle budgets: `pnpm run ci`.
- PostgreSQL 16, freshly migrated: 72 files, 565 tests, all passing.
- Browser specs: every file in `e2e/`.
- Not checked here: the live site in a browser, production settings, Android builds, live models and voice.

## Known gaps, in the order worth doing

1. **Reply speed.** About 0.2 s of each request is query planning; the fix is a design decision
   ([details](audits/instant-messaging-remaining-2026-11-19.md)).
2. **Receipts to several accounts.** Reading a receipt into one's own shop works; posting it to the
   supplier's books too does not ([checklist](audits/receipt-to-commerce-checklist-2026-11-16.md)).
3. **Voice without a network.** Not built.
4. **A resend that starts too early.** A message left unsent by a closed page goes again when its chat
   opens. When the chat loaded ahead of the startup reads, that resend did not arrive in half of test runs
   (`e2e/instant-messaging-certification.spec.ts`, "a page left before the send…"). Chats therefore keep
   their old place in the request queue. Make the resend wait for sign-in to settle before speeding them up.
5. **Two moderate advisories** in `glob`, through `@fastify/static` 10. Version 11 fixes them; it is a
   major upgrade that needs its own change.

Money movement in the market stays out on purpose until everything above is settled.
