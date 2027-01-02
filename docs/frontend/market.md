# The 3D voice market

The market is a voice-first 3D open-air market seen at eye level. Shoppers walk between stalls and
shops, ask prices, and fill a basket by speaking, tapping or typing. Shopkeepers run their stall or
designed shop the same way. It is Grogoni's home (`/`) for both shoppers and shopkeepers. The
conversation (chats, the seller canvas, settings, stock, invoices, orders) opens as a panel over
it.

This series of pull requests brings it in:

1. **Engine**: the market at `/market`, on its own, with the browser's speech and the built-in
   stalls kept on the device.
2. **Grogoni data**: real shops, their goods and orders through the Grogoni API.
3. **Models and voice**: the market model and each shop's own agent through Grogoni,
   and speech through Grogoni's voice stack.
4. **Home** (this PR): the market becomes `/` for shoppers and shopkeepers, the conversation
   becomes its panel, and the buyer home and the in-chat Marketplace sheet are removed.

No step moves money. Orders placed in the market are requests to the shop; payment stays in
Grogoni's existing, separately confirmed flows.

## How it is built

The market was designed as a single page (`design-reference/soko-la-sauti/soko-la-sauti.html`),
first published as a claude.ai artifact. That file is the source of truth for the engine.

```sh
python3 scripts/build-market-engine.py design-reference/soko-la-sauti/soko-la-sauti.html apps/web/src/market/engine
```

regenerates:

- `apps/web/src/market/engine/market-engine.js`: the engine as one module,
  `startMarket(root, runtime)`. It imports three.js from npm, builds its markup inside `root`, finds
  elements only inside `root`, and ignores keys while `root` is inert (covered by a panel).
- `apps/web/src/market/engine/market.css`: the market's styles, every rule scoped under
  `.soko-market`, so nothing leaks into the rest of the app. The market keeps its own palette in
  both themes; the theme-token check covers `apps/web/src/*.css` only.

Both are generated, so lint and Prettier skip them. Edit the prototype and regenerate; never edit
the generated files by hand.

## How it looks

The market aims to read as a real open-air market rather than a drawing. Nothing is downloaded for it: every
surface is computed in the engine, so the content security policy and the network budget are unchanged.
People, animals and goods are modelled shapes, not photographs.

- **Materials.** Each part is given a kind (`KIND`: wood, cloth, tin, skin, peel, jute...): roughness, metalness,
  relief and pattern. `add()` takes it from the colour (`HUE`) or from `as(kind, ...)`. `bake()` carries it per
  vertex, so an object is still one draw call. One 256 px noise texture feeds every pattern.
- **Light.** The sky is a shader (the world's colours, cloud, sun) and is also what smooth surfaces reflect. Rough
  ones use three colours of soft light instead (`uA`), which costs far less. A shop has its own (`roomlight`).
- **Corners.** `bake(group, cell)` darkens each vertex by how enclosed it is. Whoever walks carries a soft shadow
  (`grounded`), because the sun's shadow map is only redrawn when something is built.
- **Foliage** is cards of leaves laid over simple solids (kind `crown`).
- **Packs in a shop** are printed with the good's own name (`sheet`, `label`).
- **Slow devices.** The engine averages real frame times and steps down (`steps`): fine relief first, then
  one small cut in sharpness: 0.85 on a plain screen, 0.8 of a dense one but not below 1.5. Only when
  pictures still take over 40 ms do the surface patterns go too. A machine with no graphics chip (`SOFT`) starts
  that way, without smoothed edges or reflections: drawn in full, one picture took it six seconds. Inside a
  shop, where price cards are small and seen at a slant, the screen keeps every dot it has. `market.W.look()` tells the current step.

A world that throws while it is built falls back to no 3D without failing anything else, so
`e2e/market-look.spec.ts` insists the world is there, with the built-in stalls and with real shops only.

## Grogoni's shops in the market

`/market` loads the public storefront directory (`GET /public/storefronts?limit=50`) before it
builds the world, and hands it to the engine as `runtime.preload`. Only goods with a selling price
come in.

- **No categories.** The market does not sort real goods into kinds. With Grogoni's shops the plaza
  holds no built-in stalls: each shop is a place on the street, its goods arranged as its
  shopkeeper lists them, and each item names its shop ("From Wambui Greens"). The price is the
  shop's own: there is no haggling or market discount on a real shop's goods.
- **Walk-in shops.** Every shop with priced goods also gets its own walk-in shop on the market
  street, laid out from its catalogue. The street has eleven plots; the first eleven shops stand
  there, and every shop's goods are still found by name and in All goods.
- **Orders.** "Send my order" splits the basket by shop and places one storefront order per shop:
  `POST /public/storefronts/:agentId/sessions`, then `POST /public/storefronts/:agentId/orders`
  with the buyer's name and phone. That creates the shop's order and an unpaid invoice; no money
  moves. The market asks for name and phone once per visit, only when an order needs them.
  Storefront orders take whole quantities, so the market asks before rounding a half kilo up.
  If one shop refuses, the others still go through and that shop's goods stay in the basket.
- **Selling.** "Sell" (the button, the menu, or saying "sell" / "nataka kuuza") goes straight to
  Grogoni's seller side (`/sell`); the market's own "design a shop or take a ready stall" is for the
  built-in market only.
- **Grogoni Shop is left out.** Its prices are made up (`domains/system-shop`), and the market tells
  shoppers their orders go to real shops. `loadMarketShops` drops it, and a buyer's product search
  does too (`withoutShowcase`). It stays reachable where it is labelled as a demo.
- **Your orders.** A guest has no account to look an order up under, so the market keeps what this
  device ordered (`market-orders.ts`, the last 20, never the phone number) and shows it under the
  basket, in "My basket and orders" and when asked for "my orders". Opening it reads each shop's
  answer again: `GET /public/storefronts/:agentId/orders` gives where the guest's own orders stand,
  and the storefront conversation what a person at the shop wrote. Signing out clears the list.
- **One count.** Once a good is in the basket its card shows and changes that number, with "See my
  basket"; "Add to basket" only shows for a good that is not in it. Chips that ask "which one?" give
  the price, the pack size when it is not in the name, and the shop when two would read the same.
- **Everything for sale** has a search box (goods and shops) and one name for each good, in the
  language chosen.
- **No fees a shop did not set.** With real shops, boda and lorry carry no price: the buyer agrees
  the fee with the shop. The built-in demo market keeps its demo fees and lorry loads.
- If the directory cannot load, or no shop has priced goods, the market opens on its built-in
  stalls, which say they are a demo.

## The market model, shop agents and voice

Grogoni keeps the hierarchy the market was designed with: one model runs the market, and each shop
answers with its own agent, on the model the shopkeeper chose for it.

- **The market model** designs worlds and walk-in shops, and its host answers shoppers. The engine
  sends each request to `POST /v1/market/generate` (`services/api/src/cp2/domains/market`) with its
  purpose (`world`, `shop` or `host`). The server runs it on the platform's default model with that
  purpose's own instructions, accepts only a signed-in caller, caps the request at 12,000
  characters and the answer at one JSON object of 32,000, and allows 30 requests per account in any
  10 minutes. The engine validates every field before it draws or says anything. Signed out, the
  market keeps to its rules and built-in designs. Photo inventory is not offered: the endpoint takes
  text only.
- **Each shop's own agent.** Inside a Grogoni shop's walk-in shop, a question the market's rules
  do not understand goes to that shop's storefront agent (`POST /public/storefronts/:agentId/messages`
  on one storefront session per shop), so it is answered on the shop's own model binding. A reply
  that quotes a price not on the shop's list is not repeated; the market points to the good's price
  instead. When a person at the shop will answer, the market says so.
- **Voice out** goes through Grogoni's speech player (`speakReply`): server voices when signed in,
  the device's voice otherwise.
- **Voice in** uses the browser's live speech recognition where it exists, because it gives words
  while the person is still talking. Where it does not (Grogoni's Android app runs in a WebView
  without it), the market records, cuts each phrase at the same pause a hands-free call uses
  (`watchVoiceActivity`) and has `POST /v1/voice/transcribe` transcribe it. Those phrases arrive
  whole, so the market acts on each one but cannot turn towards a place mid-sentence.

## The home and its panel

`GrogoniApplication` starts the market on the first visit to `/`, then keeps it mounted under the
shell for the life of the page and shows it whenever the path is `/`. A direct link to a chat or `/sell`
never downloads the 3D engine, and the hidden market never speaks over the conversation. At `/` the shell's header and footer are hidden. Every other owner
path (`/marketplace`, `/sell`, a conversation, a module) opens Grogoni's conversation as a panel
over the market, with **Back to the market** at its top. Behind the panel the market is hidden and
inert and its render loop pauses, so the world, the basket and a live voice session wait as they
were. The panel's own styles are in `home-reference.css`, which always loads: the way back takes its
height, and the chat fills exactly the rest (`e2e/mobile-chat-navigation.spec.ts`).

- **One look.** The market's buttons use the app's own green (light accent in `theme-tokens.css`), both use
  the same two typefaces, and the way back is the market's own button.
- The market's menu has **Messages, orders and account**, and saying "messages", "my orders" or
  "account" does the same: it opens the panel where the person last was (their last mode, view and
  conversation).
- Sell opens the seller conversation (`/sell`), with its canvas and cards.
- A signed-in person with a name and phone orders under them; anyone else is asked once per
  visit.
- A session restored at `/` remembers the last place for the panel and keeps the market on
  screen (`session-restore-place.ts`); `/chat` still opens the last place.
- "Browse shops" anywhere in the conversation goes back to the market.

Removed with this step: the buyer home (`BuyerHome`), whose data helpers moved to
`buyer-home-data.ts` for the public shop page and order details, and the Marketplace sheet
(`MarketplaceModeCard`). Sign-in, account deletion, legal pages, public shop and pay links, and
the install page are unchanged.

`/market` still serves the market on its own, outside the shell, for anyone with the link.

## Real catalogues

Checked against grogoni.com's public directory (December 2026): one general store of about 500
brand-named goods sold by the unit (groceries, toiletries, hardware, stationery, over-the-counter
medicines) and one shop with no goods yet.

- **Every good is findable.** A walk-in shop shows 36 goods on its shelves (6 shelves of 6); the rest
  wait in the **back room**: found by voice and in the list, added and ordered like any other, with
  no shelf to light up.
- **Everyday names.** Each good answers to its full name, each word of it (brands included) and the
  Swahili names of everyday goods (`SYN` in the engine: sukari, unga, maziwa, mkate, chumvi…). A
  brand fused with its kind ("Kensalt") still answers to the kind ("salt").
- **Which one?** A word that fits several goods is answered like a shopkeeper would: the kinds,
  cheapest first, with chips to tap. An everyday word lists only what the good is ("milk" is
  Brookside Milk, not Body Milk Lotion); a brand lists every good of that brand. An amount said with
  the question ("sukari kilo mbili") carries over to the answer; "the cheapest" takes the first.
- **Not on the list.** A good the shop does not list is said in the market; only questions go to the
  shop's people, because a guest cannot read the shop's chat from the market.
- **Amounts are not names.** Counting and filler words (mbili, moja, kilo, nataka…) never name a good, so
  "sukari kilo mbili" is two of a sugar, not Simba Mbili Curry Powder. When one word of a longer request
  fits several goods, the market asks which one before adding anything.
- **No sorting.** Real goods are never sorted into the plaza's produce stalls. Each good stays in its
  own shop, in the order and sections its shopkeeper gives it, and shoppers find it by name, by voice,
  under a price ("under 100") or in All goods. The built-in stalls appear only when there are no real
  shops.
- **No 3D, no gaps.** Where 3D is unavailable there are no pictures, and cards and the welcome use the
  full width instead of keeping an empty picture column.
- **Clean rows.** Rows without a real name ("500g", "(unidentified item…)") are left out, and generic
  units ("unit", "pcs") read as "each".
- **Honest copy.** With real shops the market never calls itself a demo: orders go to real shops and
  nothing is charged in the market.
- **Guests** use the engine's rules; the market model needs a session.

`e2e/market-real-catalogue.spec.ts` keeps these working on a catalogue of the same shape.

## Shelves

The market never sorts a shop's goods itself. A shopkeeper who wants shelves adds a product field in
their catalogue ("+ Add field") named **Shelf** (or Rafu, Section, Sehemu, Category, Aisle) and
fills it in for their goods. The public storefront carries each good's `shelf`
(`services/api/src/cp2/domains/market/shelf.ts`), and inside the shop:

- the shelves are the names the shopkeeper gave, in the order their goods are listed, up to the six
  a shop shows, with six goods each;
- goods without a shelf go on a general shelf ("More goods");
- everything else waits in the back room, found by voice and in All goods.

A shop whose goods have no shelf keeps the listing order on numbered shelves (Shelf 1, Shelf 2…,
Rafu 1, Rafu 2…), so each can be named and reached. Product names keep up to 60 characters.

The arrows step through those shelves. With a single place (or shelf) there is one arrow, not a
"Previous" and a "Next" pointing at the same thing, and none back to where you already are.

A shop can also fix the order its shelves are walked in: the shelf field's `options`, saved with
the catalogue's fields (`POST /businesses/:businessId/products/fields`, at most 40 names of up to 34
characters). The storefront carries them as `shelves`; shelves named only on goods follow, in
listing order.

## Selling

A shopkeeper opens the app behind their own counter: when the signed-in person has a shop, the
market starts once sign-in settles (see [Starting](#starting)), walks them into their shop and speaks as "You · seller"
(`apps/web/src/market/market-keeper.ts`, the engine's "shopkeeper's side"; tests:
`tests/market-keeper.test.ts`, `e2e/market-seller.spec.ts`). The same rules as the shopper's side:
the shop lives in the market, talking comes first and every chip is the same thing said, the
shelves and words are the shopkeeper's own, and nothing changes until they say yes.

- **Home.** One line of what needs them: orders waiting, shoppers at the stall, what is running
  low, and whether the shop is closed. The basket button shows today's takings and opens
  "Today's count". Chips: Orders, at your stall, Add goods, My shelves, Today's count, Go shopping.
- **Orders** are market order requests. The card shows what was asked at today's prices and what
  is short, how the buyer wants it (pickup, boda or which lorry) and their phone number to tap. Accept
  or Decline politely answers it (no money moves, the invoice stays a draft);
  the market then offers a message to the customer ("Shall I tell Akinyi…"), sent only on yes. It says
  the order is accepted and what is left to agree, never that it is ready: only the shop knows that.
- **Language.** The counter answers in the language spoken to it. Goods' names alone do not change it.
- **Add goods** by saying it: "nina Kabras sukari kilo mbili, kumi na mbili, mia tatu arobaini kila
  moja, weka kwenye rafu ya sukari na unga". The stock clerk model reads it when the owner is
  signed in; the engine's rules (Swahili and English numbers, sizes, shelves) read it otherwise.
  A number the model gives that was not said is dropped. A receipt card shows it back; a missing
  price or count is asked for, and the good is added only on yes.
- **My shelves** lists the shop's shelves in its order, with ▲▼ to reorder and the strip shoppers
  see. "Move Blueband to Breakfast" names the goods first and moves them on yes (each product is
  sent back whole, so nothing else changes); "put Breakfast first" reorders; "+ New shelf" makes
  one. A shop without a shelf field gets one ("Shelf", or "Rafu" in Swahili) the first time.
- **At your stall**: a shopper chatting with the shop now, what they asked and what the helper
  said. "Talk to them" takes over (the helper goes quiet) and what the owner says or types goes to
  the shopper; "Let the helper answer" hands back.
- **Today's count**: sales confirmed in Grogoni today, orders answered, what sold most, what is
  running low and what shoppers asked for that the shop does not list (with "Add it"), then
  Listen and "Close the shop for today" (or Open). Money taken outside Grogoni is not counted.
- **Talk to my assistant** is a conversation with the shop's own assistant, spoken and answered
  aloud (`keeper.ask`, `apps/web/src/market/counter-assistant.ts`). It is the same permanent chat as
  in Grogoni's messages (`POST /v1/messages` with an `agent` block): what is said here and every
  answer are saved there, and the assistant knows what was said in either place. The chip also turns the microphone on. At the counter, any request that is not one of the counter's
  own jobs goes to the assistant too; only walking the market, buying, and a good or shop said by
  its name alone stay with the market. Marketplace words ("marketplace", "shops", "copy",
  "sokoni", "maduka", "nakili") always reach the assistant. What it prepares needs a tap on "Confirm": a spoken yes only says where to tap, because a microphone in a shop hears everyone. The tap and what came of it are saved in the chat too, and the request there then offers no buttons.
- **Go shopping** turns them into a shopper; "my shop" (or Sell) goes back behind the counter.

On the shopper's side, a good a shop does not list is said in the market as before, and its words
are also sent to the shop as a want (below). Leo in the seller's bar now goes to the stall; the
chat's Leo card keeps what the market does not show (the briefing, waiting jobs, unconfirmed
orders, pay-later requests). Opening a shop from the market ends behind its new
counter: the form stays, busy, while the shop is set up, then the home loads again (`openCounter` in
`useBusinessSetupState.ts`). A shop opened elsewhere during the visit gets its counter when Sell is
tapped, which loads the home again.

A request the shop answered is not an "unconfirmed order" in the chat, though its invoice stays a draft:
invoices are listed with `requestAnswer`, and an accepted one shows as "to hand over" until its sale is
confirmed.

The seller's side of the market needs three things from the API (`tests/market-seller-api.test.ts`):

- **Answering a market order.** `PATCH /businesses/:businessId/storefront/orders/:orderId` with
  `{"status":"accepted"}` or `{"status":"rejected"}`, by anyone with `invoice:write`. Only a
  request can be answered, once. Nothing is confirmed or charged: the order's invoice stays a
  draft and its goods stay in stock; payment is agreed with the customer in Grogoni's separate,
  confirmed flows.
- **The shelf order** above.
- **Reading a stock line.** The market model has a fourth purpose, `keeper` (the stock clerk): it
  turns what a shopkeeper said they have into one good. Its instructions keep numbers, prices and
  counts to the shopkeeper's own words; anything not said is null.
- **What shoppers asked for that the shop does not list.** The market sends the shopper's words
  to `POST /public/storefronts/:agentId/wants` with its storefront session. One record per
  shopper, words and day (`cp2_public_storefront_wants`, migration 156), at most 30 a day per
  shopper. The shopper is kept only as a hash of the visitor and the day.
  `GET /businesses/:businessId/storefront/wants` gives the shop the last seven days, most asked
  first (at most 20): the words, how many shoppers, and when last, never who.

## The runtime

The engine asks its host for capabilities through `runtime.use(name)`, the same calls it makes on
claude.ai, and works without any of them:

| Capability  | Used for                                       | In Grogoni today             |
| ----------- | ---------------------------------------------- | ---------------------------- |
| `dictation` | Live voice: words while speaking, then phrases | Browser, else server phrases |
| `tts`       | Spoken replies                                 | Grogoni's speech player      |
| `db`        | The shared market: stalls, shops, orders       | None: built-in, this device  |
| `preload`   | Grogoni's shops and goods (a property)         | Public storefront directory  |
| `order`     | One shop's storefront order (a function)       | Storefront session + order   |
| `sell`      | Opening the seller side (a function)           | Seller panel (`/sell`)       |
| `panel`     | Messages, orders and account (a function)      | Panel at the last place      |
| `askShop`   | A question to one shop's agent (a function)    | Storefront messages          |
| `user`      | Who is shopping or selling                     | None                         |
| `sample`    | The market model                               | `POST /v1/market/generate`   |
| `mcp`       | Grogoni shops and catalogue search             | None                         |

`apps/web/src/market/market-runtime.ts` defines the interface and the browser runtime;
`apps/web/src/market/grogoni-market.ts` adds Grogoni's shops, orders, the market model, shop
agents and the seller hand-off, and `apps/web/src/market/market-voice.ts` the voice.

## Starting

Opening `/` used to show a mostly blank screen while requests followed one another: the app, sign-in
(four requests), the shops, then the 3D. Now (`market-start.ts`, `tests/market-start.test.ts`):

- **`index.html` paints the first screen** before any script, in the market's dusk colours at `/`
  (`theme-boot.js` sets `data-launch`). `NativeLaunchScreen` is the same picture, so it does not jump.
- **Everything is asked for at once**, from the entry bundle: the engine, the market's code and the
  public list of shops, which needs no session.
- **Someone new does not wait for sign-in.** Nobody has signed in on the device, so nobody there keeps
  a shop: the market opens on the shopper's side and the market model joins once sign-in settles. Sell,
  tapped before that, waits for it. Anyone else waits for sign-in, to open on the right side of the counter.
- **Words before the world.** The welcome is drawn before the 3D is built.
- **A shopkeeper's day is read while the 3D loads.** The counter waits for their stall only when the
  shop has goods; without any there is no stall.

On a slow phone network (1.6 Mbit/s, 150 ms, 600 ms a request) the first picture went from 1.2 s to
about 0.5 s and the welcome from 7.3 s to 4.6 s. What is left is mostly the 3D engine's download
(273 kB compressed).

## Loading

`MarketHome` imports the engine and three.js lazily, in their own chunk, so the owner route's
initial bundle does not grow. The engine runs once per page: hiding the market keeps the world,
the basket and any live voice session as they were.
