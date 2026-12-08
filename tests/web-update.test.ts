import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyWebUpdate,
  checkForWebUpdate,
  isDifferentBuildDeployed,
  type ApplyWebUpdateEnvironment,
  type WebUpdateEnvironment
} from "../apps/web/src/web-update";
import { holdReload, reloadWhenSafe } from "../apps/web/src/reload-guard";
import { registerPreReloadFlush } from "../apps/web/src/lazy-module-recovery";

const oldBuild = "a".repeat(40);
const newBuild = "b".repeat(40);
const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

describe("isDifferentBuildDeployed", () => {
  it("offers an update only between two different deployment commits", () => {
    expect(isDifferentBuildDeployed(oldBuild, newBuild)).toBe(true);
    expect(isDifferentBuildDeployed(oldBuild, oldBuild)).toBe(false);
  });

  it.each([
    ["local", newBuild],
    ["test", newBuild],
    [oldBuild, "local"],
    [oldBuild, null],
    [oldBuild, undefined],
    [oldBuild, 42],
    [oldBuild, newBuild.toUpperCase()],
    [oldBuild, `${newBuild}0`],
    [oldBuild, "<html>"]
  ])("never prompts for %s -> %s", (client, server) => {
    expect(isDifferentBuildDeployed(client as string, server)).toBe(false);
  });
});

function checkEnvironment(overrides: Partial<WebUpdateEnvironment> = {}): WebUpdateEnvironment {
  return {
    clientBuildId: oldBuild,
    fetchServerBuildId: async () => newBuild,
    isOnline: () => true,
    offlineModeChosen: () => false,
    ...overrides
  };
}

describe("checkForWebUpdate", () => {
  it("reports a different deployed build", async () => {
    await expect(checkForWebUpdate(checkEnvironment())).resolves.toEqual({
      status: "update",
      buildId: newBuild
    });
  });

  it("reports current when this tab runs the deployed build (e.g. after a rollback)", async () => {
    await expect(
      checkForWebUpdate(checkEnvironment({ fetchServerBuildId: async () => oldBuild }))
    ).resolves.toEqual({ status: "current" });
  });

  it("does not ask while offline or in offline mode, which runs its saved build on purpose", async () => {
    for (const overrides of [{ isOnline: () => false }, { offlineModeChosen: () => true }]) {
      const fetchServerBuildId = vi.fn(async () => newBuild);
      await expect(
        checkForWebUpdate(checkEnvironment({ ...overrides, fetchServerBuildId }))
      ).resolves.toEqual({ status: "unknown" });
      expect(fetchServerBuildId).not.toHaveBeenCalled();
    }
  });

  it("treats a failed, empty or malformed answer as unknown, never as current", async () => {
    for (const fetchServerBuildId of [
      async () => {
        throw new TypeError("fetch failed");
      },
      async () => null,
      async () => "local"
    ]) {
      await expect(checkForWebUpdate(checkEnvironment({ fetchServerBuildId }))).resolves.toEqual({
        status: "unknown"
      });
    }
  });
});

function applyEnvironment(overrides: Partial<ApplyWebUpdateEnvironment> = {}) {
  const calls: string[] = [];
  const environment: ApplyWebUpdateEnvironment = {
    isOnline: () => true,
    offlineModeChosen: () => false,
    deploymentReachable: async () => true,
    clearOfflineShell: async () => {
      calls.push("clear-offline-shell");
    },
    reloadWhenSafe,
    reload: () => calls.push("reload"),
    log: (event) => calls.push(event),
    ...overrides
  };
  cleanups.push(registerPreReloadFlush(() => calls.push("flush")));
  return { calls, environment };
}

describe("applyWebUpdate", () => {
  it("clears a leftover offline shell, saves drafts, then reloads", async () => {
    const { calls, environment } = applyEnvironment();
    await expect(applyWebUpdate(oldBuild, newBuild, environment)).resolves.toBe("reloading");
    expect(calls).toEqual(["clear-offline-shell", "flush", "frontend.update_applied", "reload"]);
  });

  it("refuses offline or in offline mode, touching neither the saved build nor the page", async () => {
    for (const overrides of [
      { isOnline: () => false },
      { offlineModeChosen: () => true },
      // navigator.onLine says online, but the link is dead (captive portal, no data).
      { deploymentReachable: async () => false }
    ]) {
      const { calls, environment } = applyEnvironment(overrides);
      await expect(applyWebUpdate(oldBuild, newBuild, environment)).resolves.toBe("unavailable");
      expect(calls).toEqual([]);
    }
  });

  it("still reloads when clearing the offline shell fails", async () => {
    const { calls, environment } = applyEnvironment({
      clearOfflineShell: async () => {
        throw new Error("caches unavailable");
      }
    });
    await applyWebUpdate(oldBuild, newBuild, environment);
    expect(calls.at(-1)).toBe("reload");
  });

  it("waits for a voice call to end, saving drafts and logging only when it reloads", async () => {
    const release = holdReload();
    const { calls, environment } = applyEnvironment();
    await applyWebUpdate(oldBuild, newBuild, environment);
    expect(calls).toEqual(["clear-offline-shell"]);
    release();
    expect(calls).toEqual(["clear-offline-shell", "flush", "frontend.update_applied", "reload"]);
  });

  it("does not reload if the device went offline or into offline mode during the call", async () => {
    for (const change of ["offline", "offline-mode"]) {
      let online = true;
      let offlineMode = false;
      const release = holdReload();
      const { calls, environment } = applyEnvironment({
        isOnline: () => online,
        offlineModeChosen: () => offlineMode
      });
      await expect(applyWebUpdate(oldBuild, newBuild, environment)).resolves.toBe("reloading");
      if (change === "offline") online = false;
      else offlineMode = true;
      release();
      expect(calls).not.toContain("reload");
    }
  });
});

describe("reload-guard", () => {
  it("saves drafts whichever queued reload wins (Refresh mid-call, then a service worker takeover)", async () => {
    const release = holdReload();
    const { calls, environment } = applyEnvironment();
    await applyWebUpdate(oldBuild, newBuild, environment);
    // service-worker.ts's controllerchange reload is newer, so it runs; it passes no flush.
    reloadWhenSafe(() => void calls.push("service-worker-reload"));
    release();
    expect(calls.slice(-2)).toEqual(["flush", "service-worker-reload"]);
  });
});
