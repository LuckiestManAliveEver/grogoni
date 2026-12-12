# Light mode

Status: implemented and tested (web), 2026-12-04. Not deployed. Since 2026-12-11 (Soko redesign,
PR 2) light is the default and carries the Soko palette.

The app was designed dark. It now also has a light mode, which is the Soko look
([soko-design-system.md](soko-design-system.md)). People choose **Light** (the default), **Dark**
or **Match phone** under Appearance in the menu, and the choice is saved on the device.

## How it works

- **Theme tokens.** No stylesheet in `apps/web/src` uses a literal colour. Each colour is a token,
  `var(--gc-<rrggbb>[-a<NN>])`, defined in the generated `apps/web/src/theme-tokens.css`. That
  file is imported first in `main.tsx`.
- **Two values per token.** `:root` holds the original dark value. `:root[data-theme="light"]`
  holds a light value derived by `scripts/theme-tokens.mjs`:
  - OKLCH lightness is mirrored along a curve. The app's darkest surfaces become near-white and
    its lightest text near-black, so each text/surface pair keeps its order of contrast.
  - Hue is kept, and chroma is softened on the lightest surfaces.
  - Translucent white (highlights) becomes translucent dark. Translucent black (shadows, scrims)
    stays dark and lighter.
  - Greys are tinted warm (cream surfaces, umber text), greens are pulled to the Soko green and
    blues to the Soko indigo (`sokoHue`); lightness is untouched, so contrast order is kept.
  - `sokoLight` in the script holds hand-set light values: the brand variables (`--grogoni-paper`,
    `--grogoni-ink`, `--grogoni-accent`, buy and sell) and the most used surfaces, text and
    borders, set to the Soko palette. A translucent token of the same base takes the same colour at
    its own alpha.
- **Light by design.** A few surfaces were already light in the dark app: the install page, the
  Android device messenger, the Android update notice and the offline-runtime notice. They keep
  their own colours in light mode (`lightByDesign` in the script).
- **Never rewritten:** comments, strings, `url(...)`, selectors, and `@media print`, which prints
  the same in both themes.
- **Choosing the theme.** `apps/web/src/theme.ts` sets `data-theme` on `<html>`.
  `public/theme-boot.js`, a plain script in `<head>` that CSP allows as `'self'`, does the same
  before the first paint, so a light page never flashes dark. "Match phone" follows
  `prefers-color-scheme` live. `tests/theme.test.ts` keeps the boot script in step with
  `theme.ts`.

## Changing styles

Write colours as usual, then run `pnpm theme:tokens`. It rewrites them to tokens and regenerates
`theme-tokens.css`. `pnpm check:theme-tokens` fails on any literal colour or a stale token file.
It runs in `pnpm ci` and in the pre-commit hook for staged stylesheets.

To change a light colour by hand, add it to `sokoLight` and run `pnpm theme:tokens`.

## Not covered

- Colours set in TypeScript (for example `kanga-identity.ts`) and in images or SVG data URLs.
- Making "Match phone" the default. That is a one-line change to `defaultThemePreference`, and to
  `theme-boot.js`.
