// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Shared WakeLockManager through the React hooks (docs/frontend/screen-wake-lock.md).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Sentinel {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: () => void;
  removeEventListener: () => void;
}

let sentinels: Sentinel[];
let request: ReturnType<typeof vi.fn>;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sentinels = [];
  request = vi.fn(async () => {
    const sentinel: Sentinel = {
      released: false,
      release: vi.fn(async () => {
        sentinel.released = true;
      }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    };
    sentinels.push(sentinel);
    return sentinel;
  });
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (navigator as { wakeLock?: unknown }).wakeLock;
});

const live = () => sentinels.filter((sentinel) => !sentinel.released);
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

async function load() {
  const hooks = await import("../apps/web/src/wake-lock/screen-wake-lock");
  const preference = await import("../apps/web/src/wake-lock/screen-wake-preference");
  function Shell({ signedIn, voice, task }: { signedIn: boolean; voice: boolean; task: boolean }) {
    hooks.useWakeLockAuthentication(signedIn);
    hooks.useScreenWakeLock("app-foreground");
    return (
      <>
        {voice ? <Feature name="voice-call" /> : null}
        {task ? <Feature name="agent-task" /> : null}
        <Status />
      </>
    );
  }
  function Feature({ name }: { name: "voice-call" | "agent-task" }) {
    hooks.useScreenWakeLock(name);
    return null;
  }
  function Status() {
    const snapshot = hooks.useWakeLockSnapshot();
    return <output data-status={snapshot.status}>{snapshot.holders.join(",")}</output>;
  }
  const render = (props: { signedIn: boolean; voice: boolean; task: boolean }) =>
    act(() =>
      root.render(
        <StrictMode>
          <Shell {...props} />
        </StrictMode>
      )
    );
  const status = () => container.querySelector("output")!;
  return { render, status, preference, manager: hooks.screenWakeLock() };
}

describe("screen wake lock hooks", () => {
  it("requests one lock for the whole signed-in app, even under StrictMode", async () => {
    const { render, status } = await load();
    await render({ signedIn: true, voice: true, task: true });
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(live()).toHaveLength(1);
    expect(status().dataset.status).toBe("active");
    expect(status().textContent).toBe("agent-task,app-foreground,voice-call");
  });

  it("releases feature claims on unmount and the lock on sign-out", async () => {
    const { render, status } = await load();
    await render({ signedIn: true, voice: true, task: true });
    await settle();
    await render({ signedIn: true, voice: false, task: false });
    await settle();
    expect(status().textContent).toBe("app-foreground");
    expect(live()).toHaveLength(1);

    await render({ signedIn: false, voice: true, task: false });
    await settle();
    expect(live()).toHaveLength(0);
    expect(status().dataset.status).toBe("idle");
  });

  it("follows Settings → Display immediately", async () => {
    const { render, status, preference } = await load();
    await render({ signedIn: true, voice: false, task: false });
    await settle();
    act(() => preference.saveKeepScreenAwake(false));
    await settle();
    expect(live()).toHaveLength(0);
    expect(status().dataset.status).toBe("disabled");
    act(() => preference.saveKeepScreenAwake(true));
    await settle();
    expect(live()).toHaveLength(1);
  });

  it("starts disabled when the saved setting is off", async () => {
    localStorage.setItem("grogoni.keep-screen-awake", "off");
    const { render } = await load();
    await render({ signedIn: true, voice: true, task: false });
    await settle();
    expect(request).not.toHaveBeenCalled();
  });
});
