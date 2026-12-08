// @vitest-environment jsdom
/**
 * The real (uninjected) gates of the web update notice: where it may run at all, and what counts
 * as offline mode. The notice tests inject both, so these keep the production wiring honest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { WebUpdateNotice } from "../apps/web/src/WebUpdateNotice";
import { browserWebUpdateEnvironment, webUpdatesApply } from "../apps/web/src/web-update";
import { hasOfflineModeSetting } from "../apps/web/src/offline-runtime";

const modeKey = "grogoni.offline-runtime.active.v1";

beforeEach(() => {
  localStorage.clear();
  document.head.querySelector('meta[name="grogoni-native-channel"]')?.remove();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("webUpdatesApply", () => {
  it("runs in a production web build", () => {
    vi.stubEnv("PROD", true);
    expect(webUpdatesApply()).toBe(true);
  });

  it("is off in development", () => {
    vi.stubEnv("PROD", false);
    expect(webUpdatesApply()).toBe(false);
  });

  it("is off in the Android app, which serves its own signed build", () => {
    vi.stubEnv("PROD", true);
    const meta = document.createElement("meta");
    meta.name = "grogoni-native-channel";
    meta.content = "android";
    document.head.append(meta);
    expect(webUpdatesApply()).toBe(false);
  });
});

describe("hasOfflineModeSetting", () => {
  it("is false when the device never chose offline mode", () => {
    expect(hasOfflineModeSetting()).toBe(false);
  });

  it("is true whenever the setting exists, even for another or signed-out account", () => {
    localStorage.setItem(
      modeKey,
      JSON.stringify({ accountId: "someone-else", storeId: "s1", deviceId: "d1" })
    );
    expect(hasOfflineModeSetting()).toBe(true);
  });

  it("is false when storage cannot be read (offline mode needs storage)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(hasOfflineModeSetting()).toBe(false);
  });
});

describe("browserWebUpdateEnvironment", () => {
  it("reads offline mode from the real setting and the build id compiled into this bundle", () => {
    const environment = browserWebUpdateEnvironment();
    expect(environment.clientBuildId).toBe("test");
    expect(environment.offlineModeChosen()).toBe(false);
    localStorage.setItem(modeKey, JSON.stringify({ accountId: "a", storeId: "s", deviceId: "d" }));
    expect(environment.offlineModeChosen()).toBe(true);
  });
});

describe("WebUpdateNotice defaults", () => {
  it("checks nothing outside a production web build when no gate is passed", async () => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubEnv("PROD", false);
    const fetchServerBuildId = vi.fn(async () => "b".repeat(40));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <WebUpdateNotice
          environment={{
            clientBuildId: "a".repeat(40),
            fetchServerBuildId,
            isOnline: () => true,
            offlineModeChosen: () => false
          }}
        />
      )
    );
    expect(fetchServerBuildId).not.toHaveBeenCalled();
    expect(host.querySelector(".web-update-notice")).toBeNull();
    act(() => root.unmount());
    host.remove();
  });
});
