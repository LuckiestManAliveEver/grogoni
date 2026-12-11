/**
 * Light and dark mode (docs/frontend/light-mode.md). The stylesheet reads colours from theme
 * tokens (theme-tokens.css); this module only decides which set is active, by setting
 * `data-theme` on <html>. public/theme-boot.js does the same before the first paint, so a light
 * page never flashes dark; keep the two in step.
 */
export type ThemePreference = "dark" | "light" | "system";
export type AppliedTheme = "dark" | "light";

export const themeStorageKey = "grogoni.theme";
/**
 * Light is the default: it is the Soko look (docs/frontend/soko-design-system.md). Dark stays a
 * choice under Appearance.
 */
export const defaultThemePreference: ThemePreference = "light";
const lightQuery = "(prefers-color-scheme: light)";

export function readThemePreference(storage: Pick<Storage, "getItem"> = localStorage) {
  try {
    const stored = storage.getItem(themeStorageKey);
    return stored === "dark" || stored === "light" || stored === "system"
      ? stored
      : defaultThemePreference;
  } catch {
    return defaultThemePreference;
  }
}

export function resolveTheme(preference: ThemePreference, systemPrefersLight: boolean) {
  if (preference === "system") return systemPrefersLight ? "light" : "dark";
  return preference;
}

function systemPrefersLight() {
  return typeof matchMedia === "function" && matchMedia(lightQuery).matches;
}

export function applyTheme(preference: ThemePreference = readThemePreference()): AppliedTheme {
  const theme = resolveTheme(preference, systemPrefersLight());
  document.documentElement.dataset.theme = theme;
  return theme;
}

export function saveThemePreference(preference: ThemePreference): AppliedTheme {
  try {
    localStorage.setItem(themeStorageKey, preference);
  } catch {
    // Private mode or storage full: the choice still applies until the page reloads.
  }
  return applyTheme(preference);
}

/** Follows the phone's setting while the preference is "system". Returns an unsubscribe. */
export function followSystemTheme(): () => void {
  if (typeof matchMedia !== "function") return () => undefined;
  const query = matchMedia(lightQuery);
  const onChange = () => {
    if (readThemePreference() === "system") applyTheme("system");
  };
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
