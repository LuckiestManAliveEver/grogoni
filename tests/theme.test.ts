// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  defaultThemePreference,
  readThemePreference,
  resolveTheme,
  saveThemePreference,
  themeStorageKey
} from "../apps/web/src/theme";
// @ts-expect-error -- plain .mjs script without type declarations
import * as tokens from "../scripts/theme-tokens.mjs";

// Light mode (docs/frontend/light-mode.md).

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (x! + 0.05) / (y! + 0.05);
};
const light = (hex: string) => tokens.lightValue(tokens.parseColor(hex)).rgb as number[];
const rgb = (hex: string) => tokens.parseColor(hex).rgb as number[];

function matchMediaReturning(matches: boolean) {
  return vi.fn(() => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }));
}

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

describe("theme preference", () => {
  it("defaults to dark and ignores anything it did not write", () => {
    expect(defaultThemePreference).toBe("dark");
    expect(readThemePreference()).toBe("dark");
    localStorage.setItem(themeStorageKey, "sepia");
    expect(readThemePreference()).toBe("dark");
  });

  it("follows the phone only when asked to", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
  });

  it("saves the choice and sets data-theme on <html>", () => {
    vi.stubGlobal("matchMedia", matchMediaReturning(true));
    expect(saveThemePreference("light")).toBe("light");
    expect(localStorage.getItem(themeStorageKey)).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    saveThemePreference("system");
    expect(document.documentElement.dataset.theme).toBe("light");
    vi.stubGlobal("matchMedia", matchMediaReturning(false));
    expect(applyTheme()).toBe("dark");
  });

  it("boot script picks the same theme as theme.ts before the first paint", () => {
    const boot = readFileSync("apps/web/public/theme-boot.js", "utf8");
    for (const stored of [null, "dark", "light", "system", "nonsense"])
      for (const systemLight of [true, false]) {
        localStorage.clear();
        if (stored !== null) localStorage.setItem(themeStorageKey, stored);
        vi.stubGlobal("matchMedia", matchMediaReturning(systemLight));
        document.documentElement.removeAttribute("data-theme");
        new Function(boot)();
        expect(document.documentElement.dataset.theme, `${stored} ${systemLight}`).toBe(
          resolveTheme(readThemePreference(), systemLight)
        );
      }
    expect(readFileSync("apps/web/index.html", "utf8")).toContain(
      '<script src="/theme-boot.js"></script>'
    );
  });
});

describe("theme tokens", () => {
  it("reads every colour syntax the stylesheets use", () => {
    expect(tokens.parseColor("#FFF")).toEqual({ rgb: [255, 255, 255], alpha: 1 });
    expect(tokens.parseColor("#11223380").alpha).toBeCloseTo(0.502, 2);
    expect(tokens.parseColor("rgba(17, 122, 79, 0.35)")).toEqual({
      rgb: [17, 122, 79],
      alpha: 0.35
    });
    expect(tokens.parseColor("rgb(5 6 10 / 45%)")).toEqual({ rgb: [5, 6, 10], alpha: 0.45 });
    expect(tokens.parseColor("white")).toEqual({ rgb: [255, 255, 255], alpha: 1 });
    expect(tokens.tokenName({ rgb: [5, 6, 10], alpha: 0.45 })).toBe("--gc-05060a-a45");
  });

  it("rewrites declaration values only, never selectors, comments, strings, urls or print", () => {
    const css = `/* don't touch #123456 */
.a:hover #abc, .white-space { color: #FFF; border: 1px solid rgba(0, 0, 0, 0.2); white-space: nowrap; }
.b { background: url("data:image/svg+xml,%23fff") #000; content: "#ccc"; }
@media print { .c { color: black; } }
.d { --x: var(--y, #fafafa); }`;
    const { text } = tokens.tokenizeStylesheet(css);
    expect(text).toContain("/* don't touch #123456 */");
    expect(text).toContain(".a:hover #abc, .white-space {");
    expect(text).toContain("color: var(--gc-ffffff);");
    expect(text).toContain("border: 1px solid var(--gc-000000-a20);");
    expect(text).toContain("white-space: nowrap;");
    expect(text).toContain('url("data:image/svg+xml,%23fff") var(--gc-000000)');
    expect(text).toContain('content: "#ccc"');
    expect(text).toContain("@media print { .c { color: black; } }");
    expect(text).toContain("var(--y, var(--gc-fafafa))");
  });

  it("mirrors lightness so every text and surface pair keeps readable contrast", () => {
    // Pairs the dark theme already uses: [text, surface].
    for (const [text, surface] of [
      ["#f4f2ee", "#12151c"],
      ["#c7cbd4", "#12151c"],
      ["#8b93a3", "#12151c"],
      ["#dee8e2", "#24281f"],
      ["#9daea4", "#24281f"],
      ["#85eec3", "#242424"],
      ["#3a2707", "#e3a13c"]
    ]) {
      // Mirrored: whichever of the two was lighter is now the darker one.
      expect(luminance(light(text!)) > luminance(light(surface!))).toBe(
        luminance(rgb(text!)) < luminance(rgb(surface!))
      );
      expect(contrast(light(text!), light(surface!))).toBeGreaterThanOrEqual(
        Math.min(4.5, contrast(rgb(text!), rgb(surface!)) * 0.75)
      );
    }
    // The app's darkest surface becomes near-white; its lightest text near-black.
    expect(luminance(light("#05060a"))).toBeGreaterThan(0.9);
    expect(luminance(light("#f4f2ee"))).toBeLessThan(0.02);
  });

  it("keeps shadows dark and turns white highlights into dark ones", () => {
    expect(tokens.lightValue(tokens.parseColor("rgb(0 0 0 / 30%)"))).toEqual({
      rgb: [0, 0, 0],
      alpha: 0.18
    });
    const highlight = tokens.lightValue(tokens.parseColor("rgba(255, 255, 255, 0.1)"));
    expect(luminance(highlight.rgb)).toBeLessThan(0.05);
  });

  it("is up to date: no literal colour is left in the app's stylesheets", () => {
    const { files, tokens: generated } = tokens.buildTheme();
    expect(
      files.filter((file: { text: string; before: string }) => file.text !== file.before)
    ).toEqual([]);
    expect(readFileSync("apps/web/src/theme-tokens.css", "utf8")).toBe(generated);
  });
});
