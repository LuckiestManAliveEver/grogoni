// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isInstalledAppDisplay } from "../apps/web/src/lib/installed-app";
import { currentDeviceRuntime } from "../apps/web/src/device-models";
import { isStandaloneWebApp } from "../apps/web/src/misc-browser-utils";

function displayMode(mode: "fullscreen" | "standalone" | "browser", iosStandalone = false) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === `(display-mode: ${mode})`,
    media: query
  }));
  Object.defineProperty(window.navigator, "standalone", {
    value: iosStandalone,
    configurable: true
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window.navigator, "standalone", { value: undefined, configurable: true });
});

describe("the installed app runs headless (fullscreen) and is still recognised as installed", () => {
  it.each([
    ["fullscreen", false, true],
    ["standalone", false, true],
    ["browser", true, true],
    ["browser", false, false]
  ] as const)("display-mode %s, iOS standalone %s -> installed %s", (mode, ios, installed) => {
    displayMode(mode, ios);
    expect(isInstalledAppDisplay()).toBe(installed);
    expect(isStandaloneWebApp()).toBe(installed);
    expect(currentDeviceRuntime()).toBe(installed ? "installed-app" : "browser-local");
  });

  it("works where window has no navigator (a request made outside a browser page)", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(isInstalledAppDisplay()).toBe(false);
  });

  it("no source file checks only for standalone any more", () => {
    for (const file of [
      "apps/web/src/misc-browser-utils.ts",
      "apps/web/src/InstallPage.tsx",
      "apps/web/src/device-models.ts",
      "apps/web/src/lib/api.ts"
    ])
      expect(readFileSync(file, "utf8")).not.toContain("(display-mode: standalone)");
  });
});
