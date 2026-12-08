import { afterEach, describe, expect, it, vi } from "vitest";

import {
  hasPendingLazyModuleRecovery,
  loadLazyModuleWithRecovery,
  registerPreReloadFlush,
  retryLazyModuleLoad,
  type LazyModuleRecoveryEnvironment
} from "../apps/web/src/lazy-module-recovery";
import {
  holdReload,
  isReloadHeld,
  onReloadHoldChange,
  reloadWhenSafe
} from "../apps/web/src/reload-guard";

/**
 * Deployment recovery must not cut off a voice call: a stale chunk that fails mid-call reloads only
 * once the call ends. These run against the real reload guard (the same one useConversationVoice
 * holds), not a stand-in, so a recovery path that bypasses it fails here.
 */

const staleChunkError = new TypeError(
  "Failed to fetch dynamically imported module: /assets/silero-activity-old.js"
);
const markerKey = "grogoni.deployment-recovery.v1";
const minute = 60 * 1000;

function createEnvironment() {
  const values = new Map<string, string>();
  const clock = { now: 1_000_000, online: true };
  const environment: LazyModuleRecoveryEnvironment & {
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
    reload: ReturnType<typeof vi.fn>;
    log: ReturnType<typeof vi.fn>;
  } = {
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key)
    },
    reload: vi.fn(),
    isOnline: () => clock.online,
    now: () => clock.now,
    log: vi.fn(),
    fetchBuildMeta: async () => null,
    buildId: "build-a",
    offlineModeChosen: () => false
  };
  return { environment, values, clock };
}

/** The same tab after a reload: same sessionStorage and clock, a fresh page (reload, log). */
function reloadedPage(previous: ReturnType<typeof createEnvironment>) {
  const environment = {
    ...previous.environment,
    reload: vi.fn(),
    log: vi.fn()
  };
  return { ...previous, environment };
}

function events(log: ReturnType<typeof vi.fn>): string[] {
  return log.mock.calls.map(([event]) => event as string);
}

function failStaleChunk(environment: LazyModuleRecoveryEnvironment, moduleKey = "silero-activity") {
  return loadLazyModuleWithRecovery(
    moduleKey,
    async () => Promise.reject(staleChunkError),
    environment
  ).catch(() => undefined);
}

const releases: Array<() => void> = [];
function startCall(): () => void {
  const release = holdReload();
  releases.push(release);
  return release;
}

afterEach(() => {
  // Never leave a queued reload or a hold behind for the next test: replace whatever is queued
  // with a no-op, then release.
  reloadWhenSafe(() => undefined);
  for (const release of releases.splice(0)) release();
});

describe("deployment recovery during a voice call", () => {
  it("waits for the call to end, then reloads once and marks the panel to reopen", async () => {
    const { environment, values } = createEnvironment();
    const endCall = startCall();

    await failStaleChunk(environment);

    expect(environment.reload).not.toHaveBeenCalled();
    expect(events(environment.log)).toEqual([
      "frontend.chunk_load_failed",
      "frontend.stale_build_detected",
      "frontend.recovery_deferred"
    ]);
    expect(environment.log).toHaveBeenCalledWith(
      "frontend.recovery_deferred",
      expect.objectContaining({ component: "silero-activity", reason: "voice_call" })
    );
    // Nothing is written until the reload really happens.
    expect(values.has(markerKey)).toBe(false);
    expect(hasPendingLazyModuleRecovery("silero-activity", environment)).toBe(false);

    endCall();

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(hasPendingLazyModuleRecovery("silero-activity", environment)).toBe(true);
    expect(JSON.parse(values.get(markerKey) ?? "null")).toMatchObject({
      buildId: "build-a",
      attempts: 1
    });
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_started",
      expect.objectContaining({ attempt: 1, deferredFor: "voice_call" })
    );
  });

  it("reloads straight away when no call is in progress", async () => {
    const { environment } = createEnvironment();

    await failStaleChunk(environment);

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(events(environment.log)).not.toContain("frontend.recovery_deferred");
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_started",
      expect.not.objectContaining({ deferredFor: expect.anything() })
    );
  });

  // A marker written when the chunk failed would be older than its 5-minute window by the time a
  // 20-minute call ended. The reloaded page, still on the same build, would then see no live marker
  // and reload again on the next failure, and again after that.
  it("starts the loop-guard window when the reload happens, so a long call cannot cause a loop", async () => {
    const page = createEnvironment();
    const { environment, clock } = page;
    const endCall = startCall();
    await failStaleChunk(environment);

    clock.now += 20 * minute;
    endCall();
    expect(environment.reload).toHaveBeenCalledTimes(1);

    // The reloaded page (same sessionStorage) is still on build-a and the chunk fails again.
    clock.now += 5_000;
    const after = reloadedPage(page).environment;
    await failStaleChunk(after);

    expect(after.reload).not.toHaveBeenCalled();
    expect(after.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "loop_guard" })
    );
  });

  it("drops the queued reload if the device went offline during the call, leaving nothing behind", async () => {
    const { environment, values, clock } = createEnvironment();
    const endCall = startCall();
    await failStaleChunk(environment);

    clock.online = false;
    endCall();

    expect(environment.reload).not.toHaveBeenCalled();
    expect(values.has(markerKey)).toBe(false);
    // A leftover reopen key would send the next ordinary page load to this panel.
    expect(hasPendingLazyModuleRecovery("silero-activity", environment)).toBe(false);
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "offline_when_due" })
    );
  });

  it("saves drafts typed during the call, at the moment of the reload", async () => {
    const { environment } = createEnvironment();
    let draft = "before the failure";
    const saved: string[] = [];
    const unregister = registerPreReloadFlush(() => saved.push(draft));
    try {
      const endCall = startCall();
      await failStaleChunk(environment);
      draft = "typed during the call";
      expect(saved).toEqual([]);

      endCall();

      expect(saved).toEqual(["typed during the call"]);
      expect(environment.reload).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it("reloads once for several chunk failures during one call", async () => {
    const { environment } = createEnvironment();
    const endCall = startCall();

    await failStaleChunk(environment, "silero-activity");
    await failStaleChunk(environment, "agent-profile");
    endCall();

    expect(environment.reload).toHaveBeenCalledTimes(1);
    // The last failure queued is the one that reloads, so its panel is the one reopened.
    expect(hasPendingLazyModuleRecovery("agent-profile", environment)).toBe(true);
  });

  // The voice module itself being stale: the call cannot start, the hook moves from "opening" to
  // "failed", which releases its hold, and the reload must run right then, not wait forever.
  it("reloads as soon as a call that could not start releases its hold", async () => {
    const { environment } = createEnvironment();
    const callFailedToStart = startCall();

    await failStaleChunk(environment, "conversation-voice");
    expect(environment.reload).not.toHaveBeenCalled();
    callFailedToStart();

    expect(environment.reload).toHaveBeenCalledTimes(1);
  });
});

describe("the loop-guard window", () => {
  // Before this fix an expired marker kept its old firstAttemptAt, so it stayed expired for good:
  // on a genuinely broken build, every page load after five minutes reloaded again, endlessly.
  it("replaces an expired marker with a fresh window instead of counting on an expired one", async () => {
    const page = createEnvironment();
    const { environment, values, clock } = page;
    values.set(markerKey, JSON.stringify({ buildId: "build-a", attempts: 1, firstAttemptAt: 0 }));
    clock.now = 10 * minute;

    await failStaleChunk(environment);
    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(JSON.parse(values.get(markerKey) ?? "null")).toEqual({
      buildId: "build-a",
      attempts: 1,
      firstAttemptAt: 10 * minute
    });

    // The reloaded page is still the broken build-a: it must stop and ask, not reload again.
    clock.now += 2_000;
    const after = reloadedPage(page).environment;
    await failStaleChunk(after);
    expect(after.reload).not.toHaveBeenCalled();
    expect(after.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "loop_guard" })
    );
  });
});

describe("Reload and try again during a voice call", () => {
  it("waits for the call to end, says so, then clears the guard and reloads", () => {
    const { environment, values } = createEnvironment();
    values.set("grogoni.lazy-module-recovery.v1.agent-profile", "pending");
    values.set(markerKey, JSON.stringify({ buildId: "build-a", attempts: 1, firstAttemptAt: 0 }));
    const endCall = startCall();

    expect(retryLazyModuleLoad("agent-profile", environment)).toBe("after_call");
    expect(environment.reload).not.toHaveBeenCalled();
    expect(environment.log).toHaveBeenCalledWith(
      "frontend.recovery_deferred",
      expect.objectContaining({ trigger: "manual", reason: "voice_call" })
    );

    endCall();

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(values.has(markerKey)).toBe(false);
    expect(hasPendingLazyModuleRecovery("agent-profile", environment)).toBe(false);
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_started",
      expect.objectContaining({ trigger: "manual", deferredFor: "voice_call" })
    );
  });

  it("reloads at once outside a call", () => {
    const { environment } = createEnvironment();
    expect(retryLazyModuleLoad("agent-profile", environment)).toBe("now");
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });
});

describe("reloads queued behind one call", () => {
  // A service worker update queues its reload once and never again. A stale chunk then queues a
  // recovery reload on top. If the call ends offline, recovery declines; the update must still
  // get its turn, or the tab stays on the old build for the rest of the session.
  it("runs the earlier reload when the newest one declines", async () => {
    const { environment, clock } = createEnvironment();
    const endCall = startCall();
    const serviceWorkerReload = vi.fn();
    reloadWhenSafe(serviceWorkerReload);
    await failStaleChunk(environment);

    clock.online = false;
    endCall();

    expect(environment.reload).not.toHaveBeenCalled();
    expect(serviceWorkerReload).toHaveBeenCalledTimes(1);
  });

  it("runs only the newest reload when it goes ahead", async () => {
    const { environment } = createEnvironment();
    const endCall = startCall();
    const serviceWorkerReload = vi.fn();
    reloadWhenSafe(serviceWorkerReload);
    await failStaleChunk(environment);

    endCall();

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(serviceWorkerReload).not.toHaveBeenCalled();
  });

  it("drops the recovery reload in offline mode, chosen during the call", async () => {
    let offlineMode = false;
    const { environment, values } = createEnvironment();
    environment.offlineModeChosen = () => offlineMode;
    const endCall = startCall();
    await failStaleChunk(environment);

    offlineMode = true;
    endCall();

    expect(environment.reload).not.toHaveBeenCalled();
    expect(values.has(markerKey)).toBe(false);
  });

  // The hold is released inside React's effect cleanup: a throw there would take the chat down.
  it("declines, without throwing out of the call's cleanup, when storage refuses the marker", async () => {
    const { environment } = createEnvironment();
    environment.storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const earlier = vi.fn();
    const endCall = startCall();
    reloadWhenSafe(earlier);
    await failStaleChunk(environment);

    expect(() => endCall()).not.toThrow();

    // Without the loop-guard marker an automatic reload could repeat, so it does not run.
    expect(environment.reload).not.toHaveBeenCalled();
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "storage" })
    );
    expect(earlier).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("keeps going past a queued reload that throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const earlier = vi.fn();
    const endCall = startCall();
    reloadWhenSafe(earlier);
    reloadWhenSafe(() => {
      throw new Error("navigation blocked");
    });

    expect(() => endCall()).not.toThrow();
    expect(earlier).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("the manual reload still runs when storage refuses to clear", () => {
    const { environment } = createEnvironment();
    environment.storage.removeItem = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    expect(retryLazyModuleLoad("agent-profile", environment)).toBe("now");
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });
});

describe("a clock set back", () => {
  it("does not let a marker from the future block recovery", async () => {
    const { environment, values, clock } = createEnvironment();
    values.set(
      markerKey,
      JSON.stringify({ buildId: "build-a", attempts: 1, firstAttemptAt: clock.now + 60 * minute })
    );

    await failStaleChunk(environment);

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(JSON.parse(values.get(markerKey) ?? "null")).toMatchObject({
      attempts: 1,
      firstAttemptAt: clock.now
    });
  });
});

describe("the reload guard's release", () => {
  it("does not reload under a hold a listener takes as it hears the release", () => {
    const reload = vi.fn(() => {
      expect(isReloadHeld()).toBe(false);
    });
    const endCall = startCall();
    reloadWhenSafe(reload);
    let secondCall: (() => void) | null = null;
    const unsubscribe = onReloadHoldChange((held) => {
      if (!held && secondCall === null) {
        secondCall = holdReload();
        releases.push(secondCall);
      }
    });
    try {
      endCall();
      expect(reload).not.toHaveBeenCalled();
      expect(isReloadHeld()).toBe(true);

      secondCall!();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  it("runs one reload, one flush pass, when a listener asks for a reload as it hears the release", () => {
    const flush = vi.fn();
    const unregister = registerPreReloadFlush(flush);
    const queued = vi.fn();
    const askedDuringRelease = vi.fn();
    const endCall = startCall();
    reloadWhenSafe(queued);
    const unsubscribe = onReloadHoldChange((held) => {
      if (!held) reloadWhenSafe(askedDuringRelease);
    });
    try {
      endCall();
      expect(flush).toHaveBeenCalledTimes(1);
      expect(askedDuringRelease).toHaveBeenCalledTimes(1);
      expect(queued).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      unregister();
    }
  });

  it("tells every listener each change in order, even when one takes a new hold", () => {
    const heard: string[] = [];
    const endCall = startCall();
    const first = onReloadHoldChange((held) => {
      heard.push(`first:${held}`);
      if (!held) releases.push(holdReload());
    });
    const second = onReloadHoldChange((held) => heard.push(`second:${held}`));
    try {
      endCall();
      // Every listener hears the release, then the new hold, in that order.
      expect(heard).toEqual(["first:false", "second:false", "first:true", "second:true"]);
    } finally {
      first();
      second();
    }
  });
});

describe("a recovery reload a newer reload replaced", () => {
  // A service worker update (or Refresh, or a tap) queued after recovery wins; it loads the new
  // build all the same, but the panel the person was opening must still reopen.
  it("still marks the panel to reopen, without a loop-guard marker", async () => {
    const { environment, values } = createEnvironment();
    const endCall = startCall();
    await failStaleChunk(environment, "agent-profile");
    const serviceWorkerReload = vi.fn();
    reloadWhenSafe(serviceWorkerReload);

    endCall();

    expect(serviceWorkerReload).toHaveBeenCalledTimes(1);
    expect(environment.reload).not.toHaveBeenCalled();
    expect(hasPendingLazyModuleRecovery("agent-profile", environment)).toBe(true);
    expect(values.has(markerKey)).toBe(false);
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_superseded",
      expect.objectContaining({ component: "agent-profile" })
    );
  });
});

describe("a chunk failing while this page's recovery reload is under way", () => {
  // A call that failed on a stale panel renders that panel once more before the page goes. That
  // failure is the same recovery, not a second attempt that failed.
  it("is logged as reload_in_progress, never as a loop-guard failure", async () => {
    const { environment } = createEnvironment();
    await failStaleChunk(environment, "voice-call");
    expect(environment.reload).toHaveBeenCalledTimes(1);

    await failStaleChunk(environment, "voice-call");

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(events(environment.log)).not.toContain("frontend.recovery_failed");
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.chunk_load_failed",
      expect.objectContaining({ category: "reload_in_progress" })
    );
  });
});

describe("the reload guard under nested releases", () => {
  // A listener that holds and releases within its own callback must not run the queue before the
  // other listeners have heard the outer release, or let a later reload run on its own.
  it("runs the queue once, after every listener, when a listener holds and releases inside its callback", () => {
    const heard: string[] = [];
    const flush = vi.fn();
    const unregister = registerPreReloadFlush(flush);
    const queued = vi.fn(() => void heard.push("queued-reload"));
    const late = vi.fn(() => void heard.push("late-reload"));
    const endCall = startCall();
    reloadWhenSafe(queued);
    let nested = false;
    const first = onReloadHoldChange((held) => {
      heard.push(`first:${held}`);
      if (!held && !nested) {
        nested = true;
        holdReload()();
      }
    });
    const second = onReloadHoldChange((held) => {
      heard.push(`second:${held}`);
      if (!held && heard.filter((entry) => entry === "second:false").length === 1) {
        reloadWhenSafe(late);
      }
    });
    try {
      endCall();
      expect(flush).toHaveBeenCalledTimes(1);
      expect(late).toHaveBeenCalledTimes(1);
      expect(queued).not.toHaveBeenCalled();
      // The reload runs only after both listeners heard the release (and the nested hold).
      expect(heard.indexOf("late-reload")).toBe(heard.length - 1);
      expect(heard.slice(0, 2)).toEqual(["first:false", "second:false"]);
    } finally {
      first();
      second();
      unregister();
    }
  });
});

describe("how long a recovery reload counts as under way", () => {
  // A reload that never happened (Stop, Back to a same-app entry, a back-forward cache restore)
  // must not switch automatic recovery off for the rest of the page's life.
  it("only for the moments the page takes to go, then recovery works again", async () => {
    const { environment, clock } = createEnvironment();
    await failStaleChunk(environment);
    expect(environment.reload).toHaveBeenCalledTimes(1);

    clock.now += 5_000;
    await failStaleChunk(environment);
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.chunk_load_failed",
      expect.objectContaining({ category: "reload_in_progress" })
    );

    // A minute on, the page is evidently still here: the loop guard decides, as on any page.
    clock.now += 60_000;
    await failStaleChunk(environment);
    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "loop_guard" })
    );

    // Past the loop-guard window, a fresh automatic recovery runs.
    clock.now += 10 * minute;
    await failStaleChunk(environment);
    expect(environment.reload).toHaveBeenCalledTimes(2);
  });
});

describe("a queued reload that holds or asks for reloads itself", () => {
  it("never runs the earlier reload under a hold the newer one took before declining", () => {
    const heldWhenRun: boolean[] = [];
    const earlier = vi.fn(() => void heldWhenRun.push(isReloadHeld()));
    let laterHold: (() => void) | null = null;
    const endCall = startCall();
    reloadWhenSafe(earlier);
    reloadWhenSafe(() => {
      laterHold = holdReload();
      releases.push(laterHold);
      return false;
    });

    endCall();
    expect(earlier).not.toHaveBeenCalled();

    laterHold!();
    expect(heldWhenRun).toEqual([false]);
  });

  it("saves drafts once and notes the reload it asked for as superseded when it goes ahead", () => {
    const flush = vi.fn();
    const unregister = registerPreReloadFlush(flush);
    const askedFor = vi.fn();
    const askedForSuperseded = vi.fn();
    const endCall = startCall();
    reloadWhenSafe(() => {
      reloadWhenSafe(askedFor, askedForSuperseded);
    });
    try {
      endCall();
      expect(flush).toHaveBeenCalledTimes(1);
      expect(askedFor).not.toHaveBeenCalled();
      expect(askedForSuperseded).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it("tries the reload it asked for once every queued one declined", () => {
    const askedFor = vi.fn();
    const endCall = startCall();
    reloadWhenSafe(() => {
      reloadWhenSafe(askedFor);
      return false;
    });

    endCall();

    expect(askedFor).toHaveBeenCalledTimes(1);
  });
});

describe("telemetry for a loop-guard stop on a page that already reloaded", () => {
  it("says how long ago this page issued its recovery reload", async () => {
    const { environment, clock } = createEnvironment();
    await failStaleChunk(environment);
    clock.now += 45_000;

    await failStaleChunk(environment);

    expect(environment.log).toHaveBeenLastCalledWith(
      "frontend.recovery_failed",
      expect.objectContaining({ reason: "loop_guard", msSinceRecoveryReload: 45_000 })
    );
  });
});

describe("a queued reload that keeps asking for itself and declining", () => {
  it("stops after a few passes instead of freezing the tab", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let runs = 0;
    const greedy = (): false => {
      runs += 1;
      reloadWhenSafe(greedy);
      return false;
    };
    const endCall = startCall();
    reloadWhenSafe(greedy);

    endCall();

    expect(runs).toBeLessThanOrEqual(8);
    expect(warn).toHaveBeenCalledWith(
      "[Grogoni] Queued reloads kept asking for more reloads; stopping."
    );
    warn.mockRestore();
  });
});
