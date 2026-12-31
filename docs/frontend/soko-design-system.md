# Soko design system

Status: agreed design, 2026-12-11. Colour, type and the Shop Hub and bar icons are in the app
(PR 2: `scripts/theme-tokens.mjs` `sokoLight`, `styles.css` fonts, `soko-icons.ts`). The
composer, bottom bar, Shop Hub tiles, Mimi switches and the chat list follow the patterns below
(PR 3a: `soko.css`). Implementation is tracked in "Soko redesign" in
[frontend.md](frontend.md); what the app already has is in
[soko-mockup-review.md](soko-mockup-review.md). The mockups are in `design-reference/soko-canvas/`.

Soko is for shop owners who talk more than they type and who are not technical. Everything here
serves three ideas: **it should feel like the phone's own contacts and chat apps**, **every person,
shop, agent and model looks different at a glance**, and **voice works everywhere**.

## Colour

Light only. One green means "agent" and "yes"; every other accent names a kind of participant.

| Token (role)     | Value     | Use                                                          |
| ---------------- | --------- | ------------------------------------------------------------ |
| `ground`         | `#F6F0E6` | Page background                                              |
| `paper`          | `#FFFDF8` | Cards, lists, sheets, bars                                   |
| `wash`           | `#F2EBDF` | Search fields, chips, inactive tiles                         |
| `chat`           | `#EFE7DA` | Behind chat bubbles                                          |
| `line`           | `#E6DCCB` | Borders and dividers                                         |
| `ink`            | `#2B1D14` | Text, primary dark buttons                                   |
| `muted`          | `#6B5B4D` | Secondary text (5.5:1 or better on every ground above)       |
| `taupe`          | `#A8998A` | Borders and disabled only, never text                        |
| `agent` / `yes`  | `#2F6B4F` | Agents, approve buttons, mic, unread badges; tint `#DCEBE2`  |
| `person`         | `#8A4B2A` | People; tint `#EFD9C8`                                       |
| `business`       | `#7A5C14` | Shops and suppliers; tint `#F1E6C8`                          |
| `model` / `tool` | `#3D4A8A` | Models, tool names and commands; tint `#E3E6F5`              |
| `warn`           | `#9A3F22` | Debts, low stock, things that need checking; tint `#FBEFE3`  |
| `live`           | `#C2361F` | Live video badge only                                        |
| `night`          | `#2B1D14` | Calls and live video (cream text `#F6F0E6`, muted `#CDBFAE`) |

No gradients for decoration. Kanga patterns are the only repeating fills.

## Type

- **Fraunces** (600) for screen titles, names on profile screens and big numbers:
  `--grogoni-title-font`.
- **Inter** (400/500/600/700) for everything else, including names in lists, labels and buttons:
  `--grogoni-display-font` and the base font.
- Sizes: title 24–30, name 16, body 14–15, secondary 12–13, labels 11 bold with 0.06em tracking.
  Nothing that carries meaning below 11 px.
- Self-host both (CSP is `font-src 'self'`), subset to Latin, and keep the web bundle budget.

## Who is who

| Kind     | Shape                                                                  | Colour                | Example                |
| -------- | ---------------------------------------------------------------------- | --------------------- | ---------------------- |
| Person   | Circle with initials                                                   | `person` on its tint  | Otieno, Mama Wanjiru   |
| Business | Rounded square in a **kanga frame** with a kiosk icon on a paper plate | kanga palette (below) | Kariuki Wholesale      |
| Agent    | Rounded square (radius ≈ 30 %) with the agent's **glyph**              | `agent` on its tint   | Daftari, Msemaji, Stoo |
| Model    | Circle with a 2 px ring and two letters                                | `model` ring on paper | Opus, DeepSeek, Qwen   |

**Kanga frames** reuse Design D (`kanga-identity.ts`): the pattern is picked from the shop id, so a
shop looks the same everywhere. The mockups use three motifs: diagonal stripes (`#C2543F` on
`#3A1F18`), dots (`#F1E6C8` on `#2F6B4F`) and lines (`#E3A13C` on `#2F2010`).

## Agents and their personalities

Each agent is a set of jobs with a name, a glyph and a way of talking. In the app:
`soko-agents.ts` (`agentForJob`, `agentForTool`, `agentVoice`) and `AgentChip.tsx`. Permissions stay those of
the jobs underneath; the personality changes words, never what an agent may do. In code their ids are still `dots`,
`duets` and `instinct`, their first names, because shop pages store them. The ids are never shown.

| Agent       | Swahili role                      | Jobs                                       | Glyph                              | Voice                                                     |
| ----------- | --------------------------------- | ------------------------------------------ | ---------------------------------- | --------------------------------------------------------- |
| **Daftari** | Anatunza hesabu (book-keeper)     | Customer records, invoices, reports, pages | Three dots joined by a dotted line | Calm and exact. "Nimeiandika kwenye daftari la leo."      |
| **Msemaji** | Anaongea na wateja (talker)       | Answering customers, offers, calls         | Two overlapping speech bubbles     | Warm and quick, mixes Sheng. "Sawa sawa! Niachie wateja." |
| **Stoo**    | Anaangalia bidhaa (stock-watcher) | Stock, receipts, restock suggestions       | An eye with a small spark          | Brief, looks ahead. "Nimeona sukari itaisha Ijumaa."      |

Agents speak in the first person and in quotes when they suggest something. A suggestion always
says what will happen, in steps, and what waits for the owner.

## Contacts

The contact book (Daftari la anwani, `ContactBook.tsx`, `contact-book.ts`) is one A–Z list of
everyone the shop talks to, opened from the chat list:

- **Helpers** (Daftari, Msemaji, Stoo) file under their names with their role in green; tapping
  one opens the assistant chat, since the helpers are voices of that one agent.
- **People** are chats with a person, including customers writing to the shop, and saved phone
  contacts not yet in a chat (tapping starts the chat, as the phonebook list already did).
- **Businesses** are chats whose other side is another shop; they keep their kanga avatar.
- Agent sessions and help topics are not contacts. Filters: Wote / Watu / Biashara / Wasaidizi.
  The letter index lists only letters that have someone, so each target stays at least 28 px.
- Nothing new is reachable from the book: every row uses a handler the chat list already had.

## Shop room

A shop room (Chumba cha duka, `ShopRoomSetup.tsx`, `shop-room.ts`) is one group chat for the
owner, staff, suppliers and the helpers, started from the contact book (shops only):

- Members come from the phone's saved contacts or a typed phone number or email. Each is added
  with the existing participants route, so the server decides who may join (a Grogoni account the
  owner may contact). Anyone it refuses is listed with the reason; the room still opens.
- "Add Daftari, Msemaji and Stoo" adds the shop's one agent, which the three helpers speak for.
  They read the room and ask before acting, as everywhere else.
- It is an ordinary personal discussion: encryption and history rules are those of
  `ChatParticipantsPanel.tsx`.
- People from an existing chat are added as `conversation:<id>`: the server adds the one other
  person in a chat the owner is in, so no number changes hands, and its contact rules still apply.
- Refusals are worded in the shop's language from the error code (`room.reason`).
- Inside the room, the title line names everyone, with the helpers' glyphs when the agent is in
  (`DiscussionMembersButton.tsx`). Helper jobs from this chat that wait for the owner show above
  the composer with Allow / Refuse and their `/command` (`RoomApprovals.tsx`), the same calls as
  Kazi.

## Add stock

"Add stock" (Ongeza bidhaa, `AddStockSheet.tsx`) sits first in the composer's + sheet for a shop
and replaces the action grid in place (a second sheet on top would not take focus):

- **Sema tu / Just say it** puts "Nina …" in the composer; the helper turns what the owner says
  into products only after a confirmation.
- **Picha** is the gallery batch panel; **Daftari lako** reads a CSV or spreadsheet into the same
  product-catalogue import the Imports screen starts, then shows its review card.
- **Duka lingine** and **Orodha ya Soko** are the shared-catalogue browser limited to shops, or
  to the starter dataset (opened straight away). Copies start with no price and a count of 0.
- Daftari's line closes the sheet: nothing is added until the owner says Ndiyo.

## Tools in use

Every helper step is visible, in shop words first and the command second
(`AgentStepTrace.tsx`, `soko-steps.ts`):

- **Every step** (Kila hatua) on Kazi lists today's steps: waiting for you first, then working,
  done and stopped. Each row has the plain name, the `/tool.name` that runs the same tool, the
  state in words (never colour alone) and the helper's glyph. Waiting rows keep Ruhusu / Kataa and
  say "Nothing in the shop has changed yet."
- **Tools and permissions** (Zana na ruhusa, `HelperToolPermissions.tsx`) groups tools under Daftari,
  Msemaji and Stoo. Ndiyo saves a 30-day standing grant; Uliza removes it. Payments, messages,
  SMS, supplier orders and deletions are shown locked as "Huuliza kila mara", because the server
  never lets a grant cover them. Only the owner or a manager can change a switch.
- **Hapana (no)** turns a tool off. It is saved in the agent policy's `restrictedActions`, which
  the planner refuses on proposal and again on confirmation (`enforceAgentPolicy`), so a job
  already waiting does not run either; the helper says the owner turned the tool off. Tools that
  always ask offer Uliza / Hapana; the others Ndiyo / Uliza / Hapana. Choosing Hapana drops any
  grant for that tool.
- The chat's trace toggle shows the helper glyph and `/command` under a generated card.

## Icons

Stroke icons, 2 px, round caps, `currentColor`, 24 × 24 viewBox. Local ones replace generic ones:

| Meaning      | Icon                            | Path source                  |
| ------------ | ------------------------------- | ---------------------------- |
| Shop         | Kiosk with a scalloped awning   | `soko-icons.ts` (`kiosk`)    |
| Basket, cart | Kiondo                          | `ShopHubIcon.tsx` (`kiondo`) |
| Delivery     | Boda boda                       | `soko-icons.ts` (`boda`)     |
| Money        | Phone with a coin (M-Pesa)      | `soko-icons.ts` (`mpesa`)    |
| Tools        | Spanner                         | `soko-icons.ts` (`tool`)     |
| Talk         | Microphone, always filled green | existing                     |

The matatu (`MatatuIcon.tsx`) stays for corridor deliveries.

## Layout patterns

- **Chat list like the phone's messenger.** Avatar, name with a kind label ("· agent"), last
  message or "Voice note · 0:14", time, unread count. Agents and models are contacts too.
- **Contact book.** A–Z with letter headers and a side index; add buttons on top; a legend of
  the four kinds at the bottom.
- **Contact card.** Big avatar, name in Fraunces, role line, then three actions: Ujumbe
  (message), Piga simu (call), Sikia sauti (hear voice).
- **Agent suggestion card.** Green border, agent glyph and name, model chip, the suggestion in
  the agent's words, then Ndiyo / Baadaye. A tool chip ("Zana 3: …") opens the step list.
- **Step list.** One row per tool call: done (green tick), working (ring), waiting for you
  (pause, with Ruhusu / Kataa). Plain name on top, `/command` underneath in indigo mono.
- **Receipts** for finished agent work look like a paper risiti: dashed border, square corners.
- **Bottom sheets** for choices (add stock, tools), with the chat dimmed behind.
- **Night screens** (calls, live video) use `night` with captions of what is being said.
- **Mini pages** made by agents have their own small app bar (icon, title, short link,
  "Offline ✓") so they read as separate apps.

## Words

- Swahili first; English in a smaller line underneath where a customer or supplier said it.
- Plain and warm: "Mama Wanjiru, mteja wa kila Ijumaa", not "Customer · Kasarani".
- Thank and celebrate in small ways ("asante kwa oda!", "hongera").
- Buttons are verbs: Ndiyo, Baadaye, Ruhusu, Kataa kwa upole, Sikiliza, Tuma.
- Never blame the user in errors; say what to do next.
- Prices and other facts the shop has not given are never invented.

## Voice

- A mic sits at the end of every search, message box and long text field.
- Hold to talk; the big mic is green on paper, dark on night screens.
- Reports, agent explanations and offers have "Sikiliza" (listen).
- Approvals can be spoken ("Shika useme Ndiyo") with a tap fallback.

## Accessibility

- 44 px minimum touch targets; 4.5:1 text contrast (all pairs above pass).
- Kind is shown by shape and words, not colour alone.
- Swahili runs 20–30 % longer than English: wrap actions, truncate only chat previews.
