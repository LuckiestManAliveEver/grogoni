# The 3D voice market

The market is a voice-first 3D open-air market seen at eye level. Shoppers walk between stalls and
shops, ask prices, and fill a basket by speaking, tapping or typing. Shopkeepers run their stall or
designed shop the same way. It is becoming Grogoni's home for both shoppers and shopkeepers. The
conversation (chats, the seller canvas, settings, stock, invoices, orders) opens as a panel over
it.

This series of pull requests brings it in:

1. **Engine** (this PR): the market at `/market`, on its own, with the browser's speech and the
   built-in stalls kept on the device.
2. **Grogoni data**: real shops, catalogues and orders through the Grogoni API, and one shared
   market for everyone.
3. **Models and voice**: the market model and each shop's agent through Grogoni's model bindings,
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

## The runtime

The engine asks its host for capabilities through `runtime.use(name)`, the same calls it makes on
claude.ai, and works without any of them:

| Capability  | Used for                                       | This PR                     |
| ----------- | ---------------------------------------------- | --------------------------- |
| `dictation` | Live voice: words while speaking, then phrases | Browser speech recognition  |
| `tts`       | Spoken replies                                 | Browser speech synthesis    |
| `db`        | The shared market: stalls, shops, orders       | None: built-in, this device |
| `user`      | Who is shopping or selling                     | None                        |
| `sample`    | The market model and shop agents               | None: rules only            |
| `mcp`       | Grogoni shops and catalogue search             | None                        |

`apps/web/src/market/market-runtime.ts` defines the interface and the browser runtime. Later PRs add
a Grogoni runtime that answers `db`, `user`, `sample` and Grogoni data from the API.

## Loading

`MarketHome` imports the engine and three.js lazily, in their own chunk, so the owner route's
initial bundle does not grow. The engine runs once per page: hiding the market keeps the world,
the basket and any live voice session as they were.
