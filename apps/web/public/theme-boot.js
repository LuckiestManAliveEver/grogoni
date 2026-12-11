// Sets light or dark mode before the first paint (docs/frontend/light-mode.md). A plain script,
// not a module, so it runs before the stylesheet paints; CSP allows it as 'self'. Mirrors
// readThemePreference and resolveTheme in apps/web/src/theme.ts (tests/theme.test.ts).
/* global document, localStorage, matchMedia */
(function () {
  var preference = "light";
  try {
    var stored = localStorage.getItem("grogoni.theme");
    if (stored === "dark" || stored === "light" || stored === "system") preference = stored;
  } catch {
    // Storage unavailable: keep the default.
  }
  var light =
    preference === "light" ||
    (preference === "system" &&
      typeof matchMedia === "function" &&
      matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
})();
