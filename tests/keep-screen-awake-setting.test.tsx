// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Settings → Display → "Keep screen awake while using Grogoni" (docs/frontend/screen-wake-lock.md).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderDisplaySettings() {
  const { DisplaySettings } = await import("../apps/web/src/DisplaySettings");
  act(() => root.render(<DisplaySettings />));
  return container.querySelector<HTMLInputElement>('input[role="switch"]')!;
}

describe("Display settings", () => {
  it("shows the keep-awake switch, on by default, next to Appearance", async () => {
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: vi.fn(() => new Promise(() => undefined)) }
    });
    const toggle = await renderDisplaySettings();
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    expect(container.textContent).toContain("Appearance");
    expect(container.textContent).toContain("Keep screen awake while using Grogoni");
    expect(toggle.checked).toBe(true);
    expect(container.textContent).toContain("still locks with the power button");
  });

  it("saves the choice on the device", async () => {
    const toggle = await renderDisplaySettings();
    act(() => toggle.click());
    expect(toggle.checked).toBe(false);
    expect(localStorage.getItem("grogoni.keep-screen-awake")).toBe("off");
    expect(container.textContent).toContain("normal screen timeout applies");
    act(() => toggle.click());
    expect(localStorage.getItem("grogoni.keep-screen-awake")).toBe("on");
  });

  it("says so when the browser cannot keep the screen awake", async () => {
    // jsdom has no navigator.wakeLock, like Firefox before 126 or an old Android WebView.
    const hooks = await import("../apps/web/src/wake-lock/screen-wake-lock");
    hooks.screenWakeLock().setAuthenticated(true);
    await renderDisplaySettings();
    expect(container.textContent).toContain("This browser cannot keep the screen awake");
    hooks.screenWakeLock().dispose();
  });

  it("gives each Appearance group its own radio name", async () => {
    const { DisplaySettings } = await import("../apps/web/src/DisplaySettings");
    act(() =>
      root.render(
        <>
          <DisplaySettings />
          <DisplaySettings />
        </>
      )
    );
    const names = new Set(
      [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((r) => r.name)
    );
    expect(names.size).toBe(2);
  });
});
