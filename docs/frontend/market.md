# The 3D voice market

The market is a voice-first 3D open-air market seen at eye level. Shoppers walk between stalls and
shops, ask prices, and fill a basket by speaking, tapping or typing. Shopkeepers run their stall or
designed shop the same way. It is becoming Grogoni's home for both shoppers and shopkeepers. The
conversation (chats, the seller canvas, settings, stock, invoices, orders) opens as a panel over
it.

This series of pull requests brings it in:

1. **Engine**: the market at `/market`, on its own, with the browser's speech and the built-in
   stalls kept on the device.
2. **Grogoni data**: real shops, their goods and orders through the Grogoni API.
3. **Models and voice** (this PR): the market model and each shop's own agent through Grogoni,
   and speech through Grogoni's voice stack.
4. **Home**: the market becomes `/` for shoppers and shopkeepers, the conversation becomes its
   panel, and the buyer home is removed.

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

## Grogoni's shops in the market

`/market` loads the public storefront directory (`GET /public/storefronts?limit=50`) before it
builds the world, and hands it to the engine as `runtime.preload`. Only goods with a selling price
come in.

- **Category stalls.** The six plaza stalls become Vegetables (Mboga), Fruit (Matunda), Grains
  (Nafaka), Crafts (Ufundi), Cloth (Vitambaa) and Kitchen (Jikoni). Each is stocked with every
  shop's goods of that kind, matched by name in English and Swahili. A stall with nothing to sell
  is left out, so the plaza never shows an empty stall. Each item names its shop ("From Wambui
  Greens"), and the price is the shop's own: there is no haggling or market discount on a real
  shop's goods.
- **Walk-in shops.** Every shop with priced goods also gets its own walk-in shop on the market
  street, laid out from its catalogue. The street has eleven plots; the first eleven shops stand
  there, and every shop's goods are still on the category stalls and in All goods.
- **Orders.** "Send my order" splits the basket by shop and places one storefront order per shop:
  `POST /public/storefronts/:agentId/sessions`, then `POST /public/storefronts/:agentId/orders`
  with the buyer's name and phone. That creates the shop's order and an unpaid invoice; no money
  moves. The market asks for name and phone once per visit, only when an order needs them.
  Storefront orders take whole quantities, so the market asks before rounding a half kilo up.
  If one shop refuses, the others still go through and that shop's goods stay in the basket.
- **Selling.** "Sell" goes to Grogoni's seller side (`/sell`); the market's own stall-keeping is
  for the built-in market only.
- If the directory cannot load, or no shop has goods that fit a stall, the market opens on its
  built-in stalls.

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
| `sell`      | Opening the seller side (a function)           | Goes to `/sell`              |
| `askShop`   | A question to one shop's agent (a function)    | Storefront messages          |
| `user`      | Who is shopping or selling                     | None                         |
| `sample`    | The market model                               | `POST /v1/market/generate`   |
| `mcp`       | Grogoni shops and catalogue search             | None                         |

`apps/web/src/market/market-runtime.ts` defines the interface and the browser runtime;
`apps/web/src/market/grogoni-market.ts` adds Grogoni's shops, orders, the market model, shop
agents and the seller hand-off, and `apps/web/src/market/market-voice.ts` the voice.

## Loading

`MarketHome` imports the engine and three.js lazily, in their own chunk, so the owner route's
initial bundle does not grow. The engine runs once per page: hiding the market keeps the world,
the basket and any live voice session as they were.
