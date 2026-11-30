/**
 * Whether Grogoni runs as the installed app. The manifest asks for "fullscreen" (no browser UI and
 * no status bar), falling back to "standalone" where fullscreen is not supported; iOS reports its
 * home-screen app through navigator.standalone. Chromium also matches "fullscreen" for a browser
 * tab made fullscreen with F11, so such a tab counts as the app (it has no browser UI either).
 */
export function isInstalledAppDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const matches = (mode: string) => window.matchMedia?.(`(display-mode: ${mode})`).matches === true;
  return (
    matches("fullscreen") ||
    matches("standalone") ||
    (window.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone === true
  );
}
