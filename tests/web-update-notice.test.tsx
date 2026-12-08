// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebUpdateNotice } from "../apps/web/src/WebUpdateNotice";
import { applyWebUpdate, updateCheckIntervalMs } from "../apps/web/src/web-update";
import type * as WebUpdateModule from "../apps/web/src/web-update";
import { holdReload } from "../apps/web/src/reload-guard";
import { offlineModeEvent } from "../apps/web/src/offline-runtime";

vi.mock("../apps/web/src/web-update", async (importOriginal) => ({
  ...(await importOriginal<typeof WebUpdateModule>()),
  applyWebUpdate: vi.fn(async (): Promise<"reloading" | "unavailable"> => "reloading")
}));

const oldBuild = "a".repeat(40);
const newBuild = "b".repeat(40);
let root: Root;
let host: HTMLDivElement;
let serverBuildId: string | null;
let offlineModeChosen: boolean;
let online: boolean;
let visibility: DocumentVisibilityState;
const fetchServerBuildId = vi.fn(async () => serverBuildId);
const environment = {
  clientBuildId: oldBuild,
  fetchServerBuildId,
  isOnline: () => online,
  offlineModeChosen: () => offlineModeChosen
};

async function render(enabled = true) {
  await act(async () =>
    root.render(<WebUpdateNotice environment={environment} enabled={enabled} />)
  );
}
function notice() {
  return host.querySelector(".web-update-notice");
}
function liveRegion() {
  return host.querySelector('[role="status"]');
}
function button(name: string) {
  return [...host.querySelectorAll("button")].find((b) => b.textContent === name);
}
async function focusWindow() {
  await act(async () => window.dispatchEvent(new Event("focus")));
}

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  sessionStorage.clear();
  serverBuildId = newBuild;
  offlineModeChosen = false;
  online = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WebUpdateNotice", () => {
  it("offers Refresh when a different build is deployed", async () => {
    await render();
    expect(notice()?.textContent).toContain("An updated version of Grogoni is ready.");
    expect(button("Refresh")).toBeDefined();
  });

  it("announces through a live region that was already mounted, with no buttons inside it", async () => {
    serverBuildId = oldBuild;
    await render();
    expect(liveRegion()?.textContent).toBe("");
    serverBuildId = newBuild;
    await focusWindow();
    expect(liveRegion()?.textContent).toBe("An updated version of Grogoni is ready.");
    expect(liveRegion()?.querySelector("button")).toBeNull();
  });

  it("stays hidden when this tab already runs the deployed build", async () => {
    serverBuildId = oldBuild;
    await render();
    expect(notice()).toBeNull();
  });

  it("withdraws the offer when a rollback makes this tab current again", async () => {
    await render();
    expect(notice()).not.toBeNull();
    serverBuildId = oldBuild;
    await focusWindow();
    expect(notice()).toBeNull();
  });

  it("keeps the offer through a failed check", async () => {
    await render();
    fetchServerBuildId.mockRejectedValueOnce(new TypeError("fetch failed"));
    await focusWindow();
    expect(notice()).not.toBeNull();
  });

  it("never checks or offers in offline mode, where Refresh could not change the build", async () => {
    offlineModeChosen = true;
    await render();
    expect(fetchServerBuildId).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it("stays hidden where updates do not apply (Android app, development)", async () => {
    await render(false);
    expect(notice()).toBeNull();
    expect(fetchServerBuildId).not.toHaveBeenCalled();
  });

  it("refreshes onto the deployed build once, however often it is tapped", async () => {
    await render();
    await act(async () => button("Refresh")!.click());
    expect(applyWebUpdate).toHaveBeenCalledWith(oldBuild, newBuild);
    expect(button("Refreshing…")?.disabled).toBe(true);
    await act(async () => button("Refreshing…")!.click());
    expect(applyWebUpdate).toHaveBeenCalledTimes(1);
  });

  it("hides during a voice call so it never covers call controls, and returns after", async () => {
    const release = holdReload();
    await render();
    expect(notice()).toBeNull();
    await act(async () => release());
    expect(notice()).not.toBeNull();
    let releaseAgain = () => undefined as void;
    await act(async () => {
      releaseAgain = holdReload();
    });
    expect(notice()).toBeNull();
    await act(async () => releaseAgain());
  });

  it("hides when the device goes offline or offline mode is turned on, and returns after", async () => {
    await render();
    expect(notice()).not.toBeNull();
    online = false;
    await act(async () => window.dispatchEvent(new Event("offline")));
    expect(notice()).toBeNull();
    expect(liveRegion()?.textContent).toBe("");
    online = true;
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(notice()).not.toBeNull();
    offlineModeChosen = true;
    await act(async () => window.dispatchEvent(new Event(offlineModeEvent)));
    expect(notice()).toBeNull();
  });

  it("hides when offline mode is turned on in another tab", async () => {
    await render();
    offlineModeChosen = true;
    await act(async () => window.dispatchEvent(new StorageEvent("storage")));
    expect(notice()).toBeNull();
  });

  it("Later holds for this page even when sessionStorage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    await render();
    await act(async () => button("Later")!.click());
    await focusWindow();
    expect(notice()).toBeNull();
  });

  it("offers Refresh again when the update could not start", async () => {
    vi.mocked(applyWebUpdate).mockResolvedValueOnce("unavailable");
    await render();
    await act(async () => button("Refresh")!.click());
    expect(button("Refresh")?.disabled).toBe(false);
  });

  it("offers Refresh again if the page is still here long after a reload was asked for", async () => {
    vi.useFakeTimers();
    await render();
    await act(async () => button("Refresh")!.click());
    expect(button("Refreshing…")).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(button("Refresh")?.disabled).toBe(false);
    expect(button("Later")).toBeDefined();
  });

  it("Later hides it for this build only", async () => {
    await render();
    await act(async () => button("Later")!.click());
    expect(notice()).toBeNull();
    await focusWindow();
    expect(notice()).toBeNull();
    serverBuildId = "c".repeat(40);
    await focusWindow();
    expect(notice()).not.toBeNull();
  });

  it("finds a deployment that lands while the tab is open", async () => {
    vi.useFakeTimers();
    serverBuildId = oldBuild;
    await render();
    expect(notice()).toBeNull();
    serverBuildId = newBuild;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(updateCheckIntervalMs);
    });
    expect(notice()).not.toBeNull();
  });

  it("skips interval checks while the tab is hidden", async () => {
    vi.useFakeTimers();
    await render();
    expect(fetchServerBuildId).toHaveBeenCalledTimes(1);
    visibility = "hidden";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(updateCheckIntervalMs * 3);
    });
    expect(fetchServerBuildId).toHaveBeenCalledTimes(1);
  });

  it("rechecks when the person comes back to the tab or the device reconnects", async () => {
    serverBuildId = oldBuild;
    await render();
    serverBuildId = newBuild;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(notice()).not.toBeNull();
    expect(fetchServerBuildId).toHaveBeenCalledTimes(2);
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(fetchServerBuildId).toHaveBeenCalledTimes(3);
  });

  it("does not check while hidden in the background", async () => {
    visibility = "hidden";
    await render();
    expect(fetchServerBuildId).not.toHaveBeenCalled();
  });
});
