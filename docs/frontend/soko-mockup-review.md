# Soko mockups vs the grogoni web app: review

Date: 2026-12-11. Reviewed against `main` at `9cdc57d` (PR #141) and the unmerged live-host branch
`ccr-41969220-hqajai` (`e4a0c27`, `34727c7`).

The 35 phone mockups ("Soko shared commerce workspace" design canvas) are the target for the
redesign. Their sources are in `design-reference/soko-canvas/`. This document says, screen by
screen, what the app already does, what looks different and what does not exist yet. The design
rules the mockups follow are in [soko-design-system.md](soko-design-system.md); the delivery plan is
"Soko redesign" in [frontend.md](frontend.md).

Status words: **Built** (behaviour exists, only the look differs), **Partly** (some of the
behaviour exists), **New** (nothing in the app yet), **Branch** (exists on an unmerged branch),
**Done** (behaviour and look both match the mockup).

## Whole-app differences (every screen)

| Area       | App today                                                                       | Mockups                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme      | Dark by default; light mode derived by mirroring every token (`light-mode.md`). | Light only: cream ground `#F6F0E6`, paper `#FFFDF8`, umber ink `#2B1D14`, muted `#6B5B4D`, line `#E6DCCB`.                                  |
| Accents    | Many greens (`#117a4f`, `#168354` …), sell red `#c2543f`, amber.                | One green `#2F6B4F` for agents and "yes", clay `#8A4B2A` for people, ochre `#7A5C14` for businesses, indigo `#3D4A8A` for models and tools. |
| Type       | Sora headings, IBM Plex Sans body (self-hosted).                                | Fraunces headings, Inter body. Both OFL; must be self-hosted (CSP `font-src 'self'`).                                                       |
| Who is who | Initials; kanga avatar for shops (Design D).                                    | Shape and colour per kind: people round (clay), businesses kanga frame, agents rounded square with their own glyph, models indigo ring.     |
| Agents     | One "msaidizi" (helper) per shop, jobs in Kazi.                                 | Three named agents with personalities: Dots (books), Duets (customers), Instinct (stock). See the design system.                            |
| Icons      | Lucide-style strokes; `ShopHubIcon` kiondo, `MatatuIcon`.                       | Kiosk with scalloped awning (shop), kiondo (basket, cart), boda boda (delivery), phone with coin (M-Pesa).                                  |
| Language   | English and Swahili chrome (`merchant-copy.ts`), mostly English elsewhere.      | Swahili first, warm and plain; agents speak in quotes and in the first person.                                                              |
| Voice      | Voice notes, calls, read-aloud, voice navigation during calls.                  | A mic on every input, search and form field; "Sikiliza" (listen) on reports and agent explanations.                                         |
| Bottom bar | Leo · Kazi · Duka · Mimi for shop owners (Phase 8).                             | Same bar, restyled. Leo opens Today; chats open from Today's chat button.                                                                   |

## Screen by screen

| #   | Mockup                          | App surface today                                                                       | Status | Main gaps                                                                                                                                                                            |
| --- | ------------------------------- | --------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Chats (Wateja)                  | `ConversationListPanel.tsx`, `inbox-priority.ts`                                        | Built  | Kinds and type done (PR 3a); agents and models as contacts; voice search; contacts button.                                                                                           |
| 2   | Group chat (shop room)          | `ShopRoomSetup.tsx`, `shop-room.ts`, `DiscussionMembersButton.tsx`, `RoomApprovals.tsx` | Built  | PR 6b–6c: start a room from the contact book; members and helper glyphs under the title; helper asks with Allow / Refuse in the room.                                                |
| 3   | Live voice call                 | `LiveStorefrontChats.tsx`, `StorefrontCallBar.tsx`, `useStorefrontCall.ts`              | Built  | PR 13 and 14: customers call the shop hands-free; the owner sees the live call, listens, takes over (Nichukue) and is heard by the customer (docs/commerce/live-storefront.md).      |
| 4   | Contacts (Anwani)               | `ContactBook.tsx`, `contact-book.ts`, `ConversationListPanel.tsx`                       | Built  | PR 6: one A–Z book of helpers, people and businesses from chats and the phonebook; filters, letter index. Models (Akili) wait for PR 10; voice search uses the composer mic for now. |
| 5   | Agent job + approval (Kazi)     | `AgentJobsPanel.tsx`, `agent-jobs.ts`                                                   | Built  | Paper waiting card and risiti receipts done (PR 3b); hold-to-say-Ndiyo.                                                                                                              |
| 6   | Agent contact card + brain      | `AgentProfileSurface.tsx`, `HelperContactActions.tsx`, `HelperBrainCard.tsx`            | Built  | PR 13: voice line, Ujumbe / Piga simu / Sikia sauti, and Akili in plain words (what it is good at, who pays, where it runs).                                                         |
| 7   | Add stock sheet                 | `AddStockSheet.tsx`, `ChatComposerActions.tsx`                                          | Built  | PR 7: one sheet with Just say it and the four sources, Dots' promise line; tile icons are SVG.                                                                                       |
| 8   | From gallery photos             | `GalleryBatchPanel.tsx`, `ProductCapturePanel.tsx`                                      | Built  | Look; rows Dots is unsure about, fixed by voice.                                                                                                                                     |
| 9   | From your records               | `ImportSurface.tsx`, `ImportManagementCard.tsx` (document imports)                      | Built  | Look; column mapping in plain words; Google Sheets and "other app" sources.                                                                                                          |
| 10  | Copy from another shop          | `CatalogueBrowsePanel.tsx`, `stock-groups.ts`                                           | Done   | PR 7, 12a and 12b: pick by category, copy a whole group, pack sizes, prices off unless asked, and \"Omba\" to ask a shop for its list.                                               |
| 11  | Shared market list              | `CatalogueBrowsePanel.tsx` (`source=\"market\"`), `stock-groups.ts`                     | Done   | PR 7, 12a and 12b: categories, pack sizes and the usual price range (three shops or more).                                                                                           |
| 12  | Ask an agent for a page         | `pages.make` tool, `shop-page-copy.ts` (`withShopPageLink`)                             | Built  | PR 8b: \"Dots, nipe ripoti ya wiki\" plans the page; the owner confirms; the reply carries the link.                                                                                 |
| 13  | Mini page: weekly report        | `PublicShopPage.tsx`, `domains/shop-pages`                                              | Built  | PR 8–8b: `/p/<token>`, week sales, day bars, best sellers, offline copy, Sikiliza, Tuma. No names.                                                                                   |
| 14  | Mini page: customer price list  | `PublicStorefrontPanel.tsx`, `PublicStorefrontChat.tsx`                                 | Built  | Look; "Agiza kwa sauti" (order by voice); "Watch live" button (Branch).                                                                                                              |
| 15  | Your pages (shelf)              | `ShopPagesShelf.tsx`                                                                    | Built  | PR 8–8b: helper, date, shared or not, opens, new link, stop sharing, price list link.                                                                                                |
| 16  | First run                       | `MarketplaceOnboardingCard.tsx`, `PhoneFirstAuthentication.tsx`                         | Built  | Picture squares done (PR 3b); listen button per answer; sign-in on the same screen.                                                                                                  |
| 17  | Leo: today                      | `SellerToday.tsx`, `merchant-briefing.ts`                                               | Built  | Look; the briefing names which agent did what.                                                                                                                                       |
| 18  | Customer chat: helper suggests  | `HelperSuggestion.tsx`, `order-suggestion.ts`, credit requests                          | Built  | Done (PR 3b); carries Duets (PR 4).                                                                                                                                                  |
| 19  | Customer profile                | `CustomerProfile.tsx`                                                                   | Built  | Avatar and money done (PR 3b); message, call and offer buttons in the header.                                                                                                        |
| 20  | Tuma ofa                        | `OfferComposer.tsx`                                                                     | Built  | Look; speak the offer; send as a voice note.                                                                                                                                         |
| 21  | Duka (Shop Hub)                 | `ShopHub.tsx`                                                                           | Built  | Tile icons done (PR 3a); live host row (Branch).                                                                                                                                     |
| 22  | Mimi                            | `owner-workspace-screens.tsx`, `HelperQuickSettings.tsx`                                | Built  | Switches and agent avatar (PR 3a); the three named helpers listed (PR 4).                                                                                                            |
| 23  | Uza sasa (POS)                  | `PosTerminal.tsx`                                                                       | Built  | Paper tiles and prices done (PR 3b); "say what you're selling"; grid of tiles.                                                                                                       |
| 24  | Buyer home + basket             | `BuyerHome.tsx`, `UnifiedCartSummary.tsx`                                               | Built  | Look; voice search.                                                                                                                                                                  |
| 25  | Deliveries by corridor          | `CorridorDispatchCard.tsx`, `PoolLorryGauge.tsx`, `DriverManifestsCard.tsx`             | Built  | Done (PR 3c).                                                                                                                                                                        |
| 26  | Owner: AI live host setup       | `LiveHostSettingsCard.tsx`, `live-host-copy.ts`                                         | Built  | PR 9: merged; Swahili for a Swahili owner; Sema / Say it fills the long fields by voice.                                                                                             |
| 27  | Buyer: Watch live               | `LiveHostFeed.tsx`, `live-host-copy.ts`                                                 | Built  | PR 9: merged; Swahili when the visitor's browser prefers it; Soko green Add to cart.                                                                                                 |
| 28  | Buyer asks, host answers        | `LiveHostFeed.tsx`, `live-host/live-stream.ts`                                          | Built  | PR 9: a mic in the ask box sends a spoken question like a typed one.                                                                                                                 |
| 29  | Kazi: add a helper              | `AgentJobsPanel.tsx` hire sheet (`merchantCopy.hire`)                                   | Built  | Agents shown on each job (PR 4); a stock job that restocks (Instinct) does not exist.                                                                                                |
| 30  | Connect your own agent          | `ConnectAgentForm.tsx`, `AgentsWorkingForYouPanel.tsx`                                  | Built  | Look; PIN as four boxes.                                                                                                                                                             |
| 31  | Secret shown once               | `ConnectAgentForm.tsx` result state                                                     | Built  | Look.                                                                                                                                                                                |
| 32  | Models: on-device + own API key | `AiProvidersPanel.tsx`, `OnDeviceModelsCard.tsx`, `OwnModelKeyCard.tsx`                 | Done   | PR 10: the owner may add their own OpenRouter key; off by default, owner only (docs/agents/own-model-key.md).                                                                        |
| 33  | Tools in use (trace on)         | `AgentStepTrace.tsx`, `soko-steps.ts`, `ChatSurface.tsx`                                | Built  | PR 5: Kazi "Every step" list (done, working, waiting, stopped) with plain names, `/command` and the agent; chat trace shows glyph + `/command`.                                      |
| 34  | "/" shop tools picker           | `ChatHashtagCapabilityPicker.tsx`, `runtimeHashtagCapabilities`                         | Built  | Look; plain Swahili names; read-only / changes / asks-first badges; a visible "/" button.                                                                                            |
| 35  | Which tools an agent may use    | `HelperToolPermissions.tsx`, `soko-steps.ts`, `agent-policy-save.ts`                    | Built  | PR 5 and 11: Ndiyo / Uliza / Hapana per tool; always-ask tools Uliza / Hapana; Hapana is enforced by the server.                                                                     |

Totals: 32 Built, 3 Done (of 35). Built means the behaviour exists; the look of a few screens still differs in small ways noted per row.

## New behaviour the mockups need

Each of these is a feature, not a restyle, and gets its own pull request:

1. **Named agents with personalities** (screens 1, 2, 4–6, 17, 29, 35). _First part in PR 4: names, glyphs and roles over the existing jobs; per-agent prompts and tone are next._ Today one helper does
   every job. Needs an agent identity per job group (name, glyph, voice, tone in prompts) on the
   existing agent profile and jobs, without a second permission system.
2. **Shop room** (2, 3). A conversation whose participants include staff, a supplier and the
   shop's agents, with agent cards that carry their own approve buttons.
3. **One contact book** (1, 4). People, shops, agents and models in one A–Z list built from the
   phonebook (`device-contacts.ts`), network contacts and the shop's agents.
4. **Stock from four sources** (7, 10, 11). The sheet, copy-from-a-shop (request, pick
   categories, copy without prices by default) and the market list pick screen.
5. **Agent-made mini pages** (12, 13, 15). A page type the agents generate (report, price list,
   invoice), served at a short link, offline-capable and installable, plus the shelf.
6. **Step trace and per-tool permissions** (33, 35). Show every tool call of an agent turn with
   its state, and let the owner set each tool to yes, ask or no per agent. Payments, messages to
   people, deletions and supplier orders stay "always asks".
7. **Own model key** (32). Decided: at the owner's discretion. Built in PR 10: off by default,
   owner only, sealed server-side, checked with OpenRouter, pauses itself and falls back to the
   platform when refused or out of credit, spend shown against the key's own OpenRouter limit
   (docs/agents/own-model-key.md). Model choice stays per shop and per My Assistant: the named
   helpers are one agent.
8. **Live host** (26–28). Merge `ccr-41969220-hqajai`, then add voice questions and Swahili copy.

## Accessibility and low-end phones

Found while reviewing the mockups; the restyle must fix these, not copy them:

- **Small text.** Several mockup labels are 10–11 px (badges, legends, the A–Z index). Keep
  badges at 11 px minimum and give every number that matters at least 12 px.
- **Contrast.** Muted text `#6B5B4D` is 6.4:1 on `#FFFDF8`, 5.7:1 on `#F6F0E6` and 5.5:1 on
  `#F2EBDF`. White on the live badge red `#C2361F` is 5.4:1; paper text on green `#2F6B4F` is
  6.2:1. Taupe `#A8998A` is 2.7:1, so it is used only for borders and disabled states, never text.
- **Touch targets.** Every button in the mockups is at least 44 px tall except the "Ficha" and
  "Futa" text buttons (36 px). Raise those to 44.
- **Colour alone.** People, businesses, agents and models differ in shape as well as colour; keep
  that. Status chips carry words ("Tayari kutumwa"), not colour alone.
- **Swahili length.** Swahili strings run about 20–30 % longer than English. Layouts must wrap,
  not truncate, for actions; truncation is only for chat previews.
- **Bundle size.** Two new font families add weight. Subset Fraunces to Latin and one or two
  weights, and keep `check:web-bundle-budgets` green.
- **Voice everywhere.** Mic buttons must work with the existing `VoiceNoteBar` and permission
  flow, and every voice action needs a typed fallback.
