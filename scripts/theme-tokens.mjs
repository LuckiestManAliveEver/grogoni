// Light mode for the web app (docs/frontend/light-mode.md).
//
// Every literal colour in apps/web/src/*.css becomes a theme token, `var(--gc-<rrggbb>[-a<NN>])`,
// defined in apps/web/src/theme-tokens.css twice: the original value for dark (the default) and a
// light value under `:root[data-theme="light"]`. The light value is derived, not hand-picked:
// OKLCH lightness is mirrored so dark surfaces become light ones and light text becomes dark text,
// which keeps every foreground/background pair in the same order of contrast. A small table of
// overrides below adjusts the few colours where mirroring reads wrong.
//
// Not tokenised: anything inside comments, strings, url(...) and @media print (print stays as it
// is in both themes). Selectors are never touched; only declaration values.
//
// Usage:
//   node scripts/theme-tokens.mjs          rewrite the CSS files and regenerate the token file
//   node scripts/theme-tokens.mjs --check  fail if any CSS file has a literal colour left, or the
//                                          token file is out of date (CI and pre-commit)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sourceDirectory = "apps/web/src";
export const tokenFileName = "theme-tokens.css";

/**
 * Light values chosen by hand, keyed by the token's base name (`--gc-<rrggbb>`); a translucent
 * token of the same base (`-aNN`) takes the same colour at its own alpha. These are the Soko
 * palette (docs/frontend/soko-design-system.md): the brand variables and the most used surfaces
 * and text of the app, so the light theme is the Soko look and not a mirror of the dark one.
 */
const sokoLight = {
  // Brand variables (styles.css, Design D :root).
  "--gc-12151c": "#f6f0e6", // --grogoni-paper: the page
  "--gc-1b202b": "#fffdf8", // --grogoni-paper-dim: cards
  "--gc-f4f2ee": "#2b1d14", // --grogoni-ink
  "--gc-c7cbd4": "#4a3426", // --grogoni-ink-soft
  "--gc-8b93a3": "#6b5b4d", // --grogoni-ink-faint
  "--gc-323a48": "#e6dccb", // --grogoni-line
  "--gc-454e60": "#d8ccb9", // --grogoni-line-strong
  "--gc-e3a13c": "#2f6b4f", // --grogoni-accent: one green for "yes" and agents
  "--gc-3a2707": "#fffdf8", // --grogoni-accent-ink: text on the accent
  "--gc-2f2010": "#dcebe2", // --grogoni-accent-soft
  "--gc-2f6b56": "#2f6b4f", // --grogoni-buy
  "--gc-1f4438": "#dcebe2", // --grogoni-buy-soft
  "--gc-142520": "#eef5f0", // --grogoni-buy-tint
  "--gc-c2543f": "#8a4b2a", // --grogoni-sell: clay
  "--gc-3a1f18": "#efd9c8", // --grogoni-sell-soft
  "--gc-241612": "#fbefe3", // --grogoni-sell-tint
  // The app's most used surfaces, text and borders (styles.css :root and panels).
  "--gc-2b3621": "#f6f0e6", // :root background
  "--gc-242424": "#fffdf8", // panels and cards
  "--gc-dee8e2": "#2b1d14", // :root text
  "--gc-ebebeb": "#2b1d14", // headings
  "--gc-cbdcd2": "#4a3426", // secondary text
  "--gc-9daea4": "#6b5b4d", // muted text
  "--gc-85eec3": "#2f6b4f", // green text and links
  "--gc-344636": "#e6dccb" // panel borders
};

const lightOverrides = Object.fromEntries(
  Object.entries(sokoLight).map(([name, hex]) => [name, parseColor(hex).rgb])
);

/** The hand-set light value of a token, if its base colour has one. */
function lightOverride(name, color) {
  const rgb = lightOverrides[name.replace(/-a\d+$/u, "")];
  return rgb === undefined ? undefined : { rgb, alpha: color.alpha };
}

/**
 * Surfaces already designed light (install page, sign-in, the Android device messenger and two
 * notices). In light mode they keep their own colours: the dark-mode token values are declared
 * on them again, so they are not mirrored into dark ones.
 */
export const lightByDesign = [
  ".install-page-shell",
  ".device-messenger",
  ".android-update-notice",
  ".offline-runtime-notice",
  ".live-host-overlay"
];

// --- colour maths (sRGB <-> OKLab, https://bottosson.github.io/posts/oklab/) -------------------

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function rgbToOklch([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map((value) => toLinear(value / 255));
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function oklchToLinear({ L, C, h }) {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ];
}

export function oklchToRgb(color) {
  // Reduce chroma until the colour is inside sRGB, keeping lightness and hue.
  let low = 0;
  let high = color.C;
  let linear = oklchToLinear(color);
  const inGamut = (values) => values.every((value) => value >= -1e-4 && value <= 1 + 1e-4);
  if (!inGamut(linear)) {
    for (let step = 0; step < 24; step += 1) {
      const middle = (low + high) / 2;
      if (inGamut(oklchToLinear({ ...color, C: middle }))) low = middle;
      else high = middle;
    }
    linear = oklchToLinear({ ...color, C: low });
  }
  return linear.map((value) =>
    Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, value))))) * 255)
  );
}

/**
 * Dark-mode OKLCH lightness to light-mode lightness. Decreasing, so every pair keeps its order of
 * contrast. Steep where the app's surfaces sit (0.12-0.35 become 0.99-0.91, near-white rather than
 * grey) and even across text and accents.
 */
const lightnessCurve = [
  [0, 0.995],
  [0.12, 0.99],
  [0.25, 0.955],
  [0.35, 0.91],
  [0.5, 0.72],
  [0.7, 0.5],
  [0.85, 0.32],
  [1, 0.18]
];

export function mirroredLightness(L) {
  const clamped = Math.min(1, Math.max(0, L));
  for (let index = 1; index < lightnessCurve.length; index += 1) {
    const [x1, y1] = lightnessCurve[index];
    if (clamped <= x1) {
      const [x0, y0] = lightnessCurve[index - 1];
      return y0 + ((clamped - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return lightnessCurve.at(-1)[1];
}

/**
 * The light-mode counterpart of a dark-mode colour: lightness mirrored (its darkest surface
 * becomes near-white, its lightest text near-black), hue kept, chroma softened on the lightest
 * surfaces so tinted backgrounds stay calm.
 */
export function lightCounterpart(rgb) {
  const color = rgbToOklch(rgb);
  const L = mirroredLightness(color.L);
  const C = L > 0.9 ? color.C * 0.6 : color.C;
  return oklchToRgb(sokoHue({ L, C, h: color.h }));
}

const degrees = (value) => (value * Math.PI) / 180;
/** Soko hues (docs/frontend/soko-design-system.md): cream/umber, green, clay, indigo. */
const sokoHues = {
  warm: degrees(81),
  umber: degrees(54),
  green: degrees(161),
  indigo: degrees(-87)
};

/**
 * Pull a light colour toward the Soko palette without changing its lightness, so contrast order
 * is kept: greys become warm (cream surfaces, umber text), greens become the Soko green and blues
 * the Soko indigo. Reds, ambers and other accents keep their hue.
 */
export function sokoHue({ L, C, h }) {
  const hue = ((h * 180) / Math.PI + 360) % 360;
  if (C < 0.03) {
    return L > 0.7
      ? { L, C: 0.012, h: sokoHues.warm }
      : { L, C: Math.max(C, 0.024), h: L < 0.45 ? sokoHues.umber : sokoHues.warm };
  }
  if (hue >= 120 && hue <= 185) return { L, C: L > 0.9 ? Math.min(C, 0.02) : C, h: sokoHues.green };
  if (hue >= 230 && hue <= 300) return { L, C, h: sokoHues.indigo };
  return { L, C, h };
}

// --- literals ----------------------------------------------------------------------------------

const hex2 = (value) => value.toString(16).padStart(2, "0");

/** A colour literal as { rgb, alpha }, or null when the text is not one. */
export function parseColor(text) {
  const literal = text.trim().toLowerCase();
  if (literal === "white") return { rgb: [255, 255, 255], alpha: 1 };
  if (literal === "black") return { rgb: [0, 0, 0], alpha: 1 };
  const hex = /^#([0-9a-f]{3,8})$/u.exec(literal)?.[1];
  if (hex !== undefined) {
    if (![3, 4, 6, 8].includes(hex.length)) return null;
    const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
    const channels = full.match(/../gu).map((pair) => parseInt(pair, 16));
    return { rgb: channels.slice(0, 3), alpha: channels.length === 4 ? channels[3] / 255 : 1 };
  }
  const functional = /^rgba?\(([^)]*)\)$/u.exec(literal)?.[1];
  if (functional === undefined) return null;
  const parts = functional
    .replace("/", " / ")
    .split(/[\s,]+/u)
    .filter((part) => part.length > 0 && part !== "/");
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (part) =>
    part.endsWith("%") ? Math.round((Number(part.slice(0, -1)) / 100) * 255) : Number(part);
  const rgb = parts.slice(0, 3).map(channel);
  const alphaPart = parts[3];
  const alpha =
    alphaPart === undefined
      ? 1
      : alphaPart.endsWith("%")
        ? Number(alphaPart.slice(0, -1)) / 100
        : Number(alphaPart);
  if ([...rgb, alpha].some((value) => !Number.isFinite(value))) return null;
  return { rgb, alpha };
}

export function tokenName({ rgb, alpha }) {
  const base = `--gc-${rgb.map(hex2).join("")}`;
  return alpha >= 1 ? base : `${base}-a${String(Math.round(alpha * 100)).padStart(2, "0")}`;
}

function formatColor({ rgb, alpha }) {
  if (alpha >= 1) return `#${rgb.map(hex2).join("")}`;
  return `rgb(${rgb.join(" ")} / ${Math.round(alpha * 100)}%)`;
}

/** The light-mode value of a token. */
export function lightValue(color) {
  const { L, C } = rgbToOklch(color.rgb);
  if (color.alpha < 1) {
    // Translucent white lightens a dark surface; on a light one the same job is done by black.
    if (L > 0.95 && C < 0.02) return { rgb: [23, 33, 27], alpha: color.alpha * 0.8 };
    // Translucent black is a shadow or a scrim: keep it dark, and lighter on a light page.
    if (L < 0.15) return { rgb: color.rgb, alpha: color.alpha * 0.6 };
  }
  return { rgb: lightCounterpart(color.rgb), alpha: color.alpha };
}

// --- rewriting ---------------------------------------------------------------------------------

/** Index ranges that are never rewritten: comments, strings, url(...) and @media print blocks. */
function protectedRanges(css) {
  const ranges = [];
  // One pass, so a quote inside a comment ("don't") never opens a string, and the reverse.
  for (let index = 0; index < css.length;) {
    const start = index;
    if (css.startsWith("/*", index)) {
      const close = css.indexOf("*/", index + 2);
      index = close === -1 ? css.length : close + 2;
    } else if (css[index] === '"' || css[index] === "'") {
      const quote = css[index];
      index += 1;
      while (index < css.length && css[index] !== quote) index += css[index] === "\\" ? 2 : 1;
      index += 1;
    } else if (/^url\(/iu.test(css.slice(index, index + 4))) {
      const close = css.indexOf(")", index);
      index = close === -1 ? css.length : close + 1;
    } else if (/^@media\s+print\b/iu.test(css.slice(index, index + 20))) {
      index = css.indexOf("{", index) + 1;
      for (let depth = 1; index < css.length && depth > 0; index += 1) {
        if (css[index] === "{") depth += 1;
        else if (css[index] === "}") depth -= 1;
      }
    } else {
      index += 1;
      continue;
    }
    ranges.push([start, index]);
  }
  return ranges;
}

/** True when `index` is inside a declaration value (after `property:`), not a selector. */
function inDeclarationValue(css, index) {
  const before = css.slice(Math.max(0, index - 4000), index);
  const open = Math.max(before.lastIndexOf("{"), before.lastIndexOf(";"));
  if (open < before.lastIndexOf("}") || open === -1) return false;
  return before.slice(open + 1).includes(":");
}

const literalPattern = /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])/gu;

/** Rewrites one stylesheet. Returns the new text and the colours it now uses. */
export function tokenizeStylesheet(css) {
  const ranges = protectedRanges(css);
  const used = new Map();
  const text = css.replace(literalPattern, (match, offset) => {
    if (ranges.some(([start, end]) => offset >= start && offset < end)) return match;
    if (!inDeclarationValue(css, offset)) return match;
    const color = parseColor(match);
    if (color === null) return match;
    const name = tokenName(color);
    used.set(name, color);
    return `var(${name})`;
  });
  return { text, used };
}

export function renderTokenFile(colors) {
  const names = [...colors.keys()].sort();
  const lines = (pick) =>
    names.map((name) => `  ${name}: ${formatColor(pick(name, colors.get(name)))};`).join("\n");
  return `/* Generated by scripts/theme-tokens.mjs. Do not edit by hand: change the stylesheets (or
   the script's light overrides) and run \`pnpm theme:tokens\`. docs/frontend/light-mode.md */
:root,
:root[data-theme="light"] :is(${lightByDesign.join(", ")}) {
${lines((_name, color) => color)}
}

:root[data-theme="light"] {
${lines((name, color) => lightOverride(name, color) ?? lightValue(color))}
}
`;
}

function stylesheets() {
  return readdirSync(sourceDirectory)
    .filter((name) => name.endsWith(".css") && name !== tokenFileName)
    .sort()
    .map((name) => join(sourceDirectory, name));
}

/** Tokenises every stylesheet. Tokens already in use (`var(--gc-…)`) are kept in the palette. */
export function buildTheme(read = (path) => readFileSync(path, "utf8")) {
  const colors = new Map();
  const files = stylesheets().map((path) => {
    const before = read(path);
    const { text, used } = tokenizeStylesheet(before);
    for (const [name, color] of used) colors.set(name, color);
    for (const match of text.matchAll(/var\((--gc-([0-9a-f]{6})(?:-a(\d{2,3}))?)\)/gu)) {
      const [, name, hex, alpha] = match;
      if (!colors.has(name))
        colors.set(name, {
          rgb: hex.match(/../gu).map((pair) => parseInt(pair, 16)),
          alpha: alpha === undefined ? 1 : Number(alpha) / 100
        });
    }
    return { path, before, text };
  });
  return { files, tokens: renderTokenFile(colors) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes("--check");
  const { files, tokens } = buildTheme();
  const tokenPath = join(sourceDirectory, tokenFileName);
  let current = "";
  try {
    current = readFileSync(tokenPath, "utf8");
  } catch {
    current = "";
  }
  const stale = files.filter((file) => file.text !== file.before).map((file) => file.path);
  if (check) {
    const problems = [
      ...stale.map((path) => `${path} has literal colours; use theme tokens`),
      ...(current === tokens ? [] : [`${tokenPath} is out of date`])
    ];
    if (problems.length > 0) {
      console.error(`${problems.join("\n")}\nRun: pnpm theme:tokens`);
      process.exit(1);
    }
    console.log("Theme tokens are up to date.");
  } else {
    for (const file of files) if (file.text !== file.before) writeFileSync(file.path, file.text);
    writeFileSync(tokenPath, tokens);
    console.log(`Tokenised ${stale.length} stylesheets; wrote ${tokenPath}.`);
  }
}
