import { describe, expect, it, vi } from "vitest";
import {
  maxSystemReleasesPerForeground,
  retryBaseMs,
  WakeLockManager,
  type NativeScreenWake,
  type WakeLockEnvironment,
  type WakeLockSentinelLike
} from "../apps/web/src/wake-lock/wake-lock-manager";

// Screen wake lock lifecycle (docs/frontend/screen-wake-lock.md).

class FakeSentinel implements WakeLockSentinelLike {
  released = false;
  private readonly target = new EventTarget();
  release = vi.fn(async () => {
    if (this.released) return;
    this.released = true;
    this.target.dispatchEvent(new Event("release"));
  });
  addEventListener(type: "release", listener: () => void) {
    this.target.addEventListener(type, listener);
  }
  removeEventListener(type: "release", listener: () => void) {
    this.target.removeEventListener(type, listener);
  }
  /** The browser dropping the lock on its own (page hidden, battery saver). */
  systemRelease() {
    this.released = true;
    this.target.dispatchEvent(new Event("release"));
  }
}

function domError(name: string) {
  return Object.assign(new Error(name), { name });
}

function setup(
  options: {
    api?: boolean;
    native?: NativeScreenWake | null;
    request?: () => Promise<WakeLockSentinelLike>;
  } = {}
) {
  const doc = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState
  });
  const win = new EventTarget();
  let clock = 0;
  const sentinels: FakeSentinel[] = [];
  const request = vi.fn(
    options.request ??
      (async () => {
        const sentinel = new FakeSentinel();
        sentinels.push(sentinel);
        return sentinel;
      })
  );
  const env: WakeLockEnvironment = {
    document: doc,
    window: win,
    native: options.native ?? null,
    requestScreenLock: options.api === false ? undefined : request,
    now: () => clock
  };
  const manager = new WakeLockManager(env);
  const setVisibility = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return {
    manager,
    request,
    sentinels,
    doc,
    win,
    setVisibility,
    advance: (ms: number) => {
      clock += ms;
    },
    live: () => sentinels.filter((sentinel) => !sentinel.released)
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("WakeLockManager (web Screen Wake Lock API)", () => {
  it("acquires only when signed in, visible, enabled and claimed", async () => {
    const t = setup();
    const release = t.manager.hold("app-foreground");
    await flush();
    expect(t.request).not.toHaveBeenCalled();
    expect(t.manager.getSnapshot().status).toBe("idle");

    t.manager.setAuthenticated(true);
    await flush();
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.manager.getSnapshot().status).toBe("active");

    release();
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(t.manager.getSnapshot().status).toBe("idle");
  });

  it("shares one lock between many claims and never sends duplicate requests", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    const releases = [
      t.manager.hold("voice-call"),
      t.manager.hold("agent-task"),
      t.manager.hold("voice-call"),
      t.manager.hold("messaging")
    ];
    await flush();
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.manager.getSnapshot().holders).toEqual(["agent-task", "messaging", "voice-call"]);

    releases[0]!();
    releases[0]!(); // idempotent
    releases[1]!();
    releases[3]!();
    await flush();
    expect(t.live()).toHaveLength(1);
    releases[2]!();
    await flush();
    expect(t.live()).toHaveLength(0);
  });

  it("stays awake without any touch input for as long as it is visible", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("voice-call");
    await flush();
    t.advance(60 * 60_000);
    await flush();
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.live()).toHaveLength(1);
    expect(t.manager.getSnapshot().status).toBe("active");
  });

  it("lets the screen sleep when backgrounded and reacquires on return", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();

    // Spec order: the document is already hidden when the browser releases the lock.
    t.doc.visibilityState = "hidden";
    t.sentinels[0]!.systemRelease();
    t.setVisibility("hidden");
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(t.manager.getSnapshot().status).toBe("idle");
    expect(t.request).toHaveBeenCalledTimes(1);

    t.setVisibility("visible");
    await flush();
    expect(t.request).toHaveBeenCalledTimes(2);
    expect(t.manager.getSnapshot().status).toBe("active");
  });

  it("releases on pagehide and freeze, and reacquires on pageshow and resume", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();

    t.win.dispatchEvent(new Event("pagehide"));
    await flush();
    expect(t.live()).toHaveLength(0);
    t.win.dispatchEvent(new Event("pageshow"));
    await flush();
    expect(t.live()).toHaveLength(1);

    t.doc.dispatchEvent(new Event("freeze"));
    await flush();
    expect(t.live()).toHaveLength(0);
    t.doc.dispatchEvent(new Event("resume"));
    await flush();
    expect(t.live()).toHaveLength(1);
  });

  it("releases at once on sign-out, session expiry or revocation", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("financial-transaction");
    await flush();
    t.manager.setAuthenticated(false);
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(t.manager.getSnapshot().authenticated).toBe(false);
  });

  it("releases at once when the setting is turned off and resumes when turned on", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    t.manager.setEnabled(false);
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(t.manager.getSnapshot().status).toBe("disabled");
    t.manager.setEnabled(true);
    await flush();
    expect(t.live()).toHaveLength(1);
  });

  it("drops a lock that arrives after it stopped being wanted", async () => {
    let resolve: (sentinel: WakeLockSentinelLike) => void = () => undefined;
    const late = new FakeSentinel();
    const t = setup({
      request: () => new Promise<WakeLockSentinelLike>((done) => (resolve = done))
    });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    t.setVisibility("hidden");
    resolve(late);
    await flush();
    expect(late.release).toHaveBeenCalled();
    expect(t.manager.getSnapshot().status).toBe("idle");
  });

  it("marks unsupported browsers and never asks again", async () => {
    const t = setup({ api: false });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    expect(t.manager.getSnapshot()).toMatchObject({ status: "unsupported", backend: "none" });

    const policy = setup({ request: () => Promise.reject(domError("NotSupportedError")) });
    policy.manager.setAuthenticated(true);
    policy.manager.hold("app-foreground");
    await flush();
    policy.setVisibility("hidden");
    policy.setVisibility("visible");
    await flush();
    expect(policy.request).toHaveBeenCalledTimes(1);
    expect(policy.manager.getSnapshot().status).toBe("unsupported");
  });

  it("backs off after a refusal and retries only on a lifecycle signal", async () => {
    const t = setup({ request: () => Promise.reject(domError("NotAllowedError")) });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.manager.getSnapshot().status).toBe("blocked");

    // No timers: time passing alone never retries.
    t.advance(10 * 60_000);
    await flush();
    expect(t.request).toHaveBeenCalledTimes(1);

    // A genuine interaction is a signal; it may retry once the backoff has passed.
    t.win.dispatchEvent(new Event("pointerdown"));
    await flush();
    expect(t.request).toHaveBeenCalledTimes(2);
    t.win.dispatchEvent(new Event("pointerdown"));
    t.win.dispatchEvent(new Event("keydown"));
    await flush();
    expect(t.request).toHaveBeenCalledTimes(2); // within the doubled backoff
    t.advance(retryBaseMs * 2);
    t.win.dispatchEvent(new Event("focus"));
    await flush();
    expect(t.request).toHaveBeenCalledTimes(3);
  });

  it("stops chasing a lock the system keeps dropping while visible", async () => {
    const t = setup();
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    for (let i = 0; i < maxSystemReleasesPerForeground + 2; i += 1) {
      t.live()[0]?.systemRelease();
      await flush();
    }
    expect(t.request).toHaveBeenCalledTimes(maxSystemReleasesPerForeground);
    expect(t.manager.getSnapshot().status).toBe("blocked");
    t.setVisibility("hidden");
    t.setVisibility("visible");
    await flush();
    expect(t.live()).toHaveLength(1);
  });

  it("handles a synchronous throw from the browser without wedging", async () => {
    const t = setup({
      request: () => {
        throw domError("NotAllowedError");
      }
    });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    expect(t.manager.getSnapshot().status).toBe("blocked");
    t.setVisibility("hidden");
    t.setVisibility("visible");
    await flush();
    expect(t.request).toHaveBeenCalledTimes(2);
  });

  it("removes every listener on dispose", async () => {
    const t = setup();
    const removeDoc = vi.spyOn(t.doc, "removeEventListener");
    const removeWin = vi.spyOn(t.win, "removeEventListener");
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    t.manager.dispose();
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(removeDoc.mock.calls.map(([type]) => type).sort()).toEqual([
      "freeze",
      "resume",
      "visibilitychange"
    ]);
    expect(removeWin.mock.calls.map(([type]) => type).sort()).toEqual([
      "focus",
      "pagehide",
      "pageshow"
    ]);
  });
});

describe("WakeLockManager (Android FLAG_KEEP_SCREEN_ON channel)", () => {
  function nativeHost(fail = false) {
    const calls: boolean[] = [];
    const native: NativeScreenWake = {
      setKeepScreenOn: vi.fn(async (keepOn: boolean) => {
        calls.push(keepOn);
        if (fail) throw new Error("Unknown device method");
      })
    };
    return { native, calls };
  }

  it("prefers the native flag and sends only changes", async () => {
    const host = nativeHost();
    const t = setup({ native: host.native });
    t.manager.setAuthenticated(true);
    const a = t.manager.hold("voice-call");
    const b = t.manager.hold("agent-task");
    await flush();
    expect(host.calls).toEqual([true]);
    expect(t.request).not.toHaveBeenCalled();
    expect(t.manager.getSnapshot()).toMatchObject({ backend: "native", status: "active" });

    a();
    await flush();
    expect(host.calls).toEqual([true]);
    t.setVisibility("hidden");
    await flush();
    expect(host.calls).toEqual([true, false]);
    t.setVisibility("visible");
    await flush();
    expect(host.calls).toEqual([true, false, true]);
    b();
    await flush();
    expect(host.calls).toEqual([true, false, true, false]);
  });

  it("falls back to the web API when an older app build lacks the method", async () => {
    const host = nativeHost(true);
    const t = setup({ native: host.native });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    await flush();
    expect(host.calls).toEqual([true]);
    expect(t.manager.getSnapshot().backend).toBe("web");
    expect(t.request).toHaveBeenCalledTimes(1);
  });

  it("reports unsupported when neither the flag nor the API exists", async () => {
    const t = setup({ native: nativeHost(true).native, api: false });
    t.manager.setAuthenticated(true);
    t.manager.hold("app-foreground");
    await flush();
    expect(t.manager.getSnapshot()).toMatchObject({ backend: "none", status: "unsupported" });
  });
});
