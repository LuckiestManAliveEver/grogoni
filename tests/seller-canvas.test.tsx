// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultSellerCanvas,
  readSellerCanvas,
  saveSellerCanvas,
  sellerCanvasStorageKey,
  subscribeSellerCanvas
} from "../apps/web/src/seller-canvas-preference";
import { SellerCanvasSetting } from "../apps/web/src/SellerCanvasSetting";
import { DisplaySettings } from "../apps/web/src/DisplaySettings";
import { SellerHomeOpening } from "../apps/web/src/SellerHomeOpening";
import { detectNavigation } from "../apps/web/src/messaging/voice-navigation";
import { voiceDestinationsFor } from "../apps/web/src/messaging/voice-destinations";
import { openCanvasDestination } from "../apps/web/src/seller-canvas-navigation";

// The one-canvas seller home (docs/frontend/frontend.md, "Seller canvas"): a shop owner's seller
// side is one conversation. Only the composer is fixed; screens open by asking.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const grogoniApplication = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
const chatSurface = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  localStorage.clear();
});

function render(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(element));
  return host;
}

describe("seller canvas preference", () => {
  it("is on by default", () => {
    expect(defaultSellerCanvas).toBe(true);
    expect(readSellerCanvas()).toBe(true);
  });

  it("is saved on the device, read back, and survives bad or blocked storage", () => {
    saveSellerCanvas(false);
    expect(localStorage.getItem(sellerCanvasStorageKey)).toBe("off");
    expect(readSellerCanvas()).toBe(false);
    saveSellerCanvas(true);
    expect(readSellerCanvas()).toBe(true);
    localStorage.setItem(sellerCanvasStorageKey, "maybe");
    expect(readSellerCanvas()).toBe(true);
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      }
    };
    expect(readSellerCanvas(blocked)).toBe(true);
  });

  it("notifies this tab and other tabs, and unsubscribes cleanly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSellerCanvas(listener);
    saveSellerCanvas(false);
    expect(listener).toHaveBeenLastCalledWith(false);
    localStorage.setItem(sellerCanvasStorageKey, "on");
    window.dispatchEvent(new StorageEvent("storage", { key: sellerCanvasStorageKey }));
    expect(listener).toHaveBeenLastCalledWith(true);
    unsubscribe();
    saveSellerCanvas(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("the switch in Settings → Display", () => {
  it("turns the canvas off and on", () => {
    const view = render(<SellerCanvasSetting />);
    const toggle = view.querySelector<HTMLInputElement>('input[role="switch"]')!;
    expect(toggle.checked).toBe(true);
    act(() => toggle.click());
    expect(readSellerCanvas()).toBe(false);
    expect(view.textContent).toContain("Leo · Kazi · Duka · Mimi");
  });

  it("shows only on the shop owner's settings, not in the buyers' menu", () => {
    expect(render(<DisplaySettings />).textContent).not.toContain("One-canvas home");
    act(() => root?.unmount());
    expect(render(<DisplaySettings sellerCanvas />).textContent).toContain("One-canvas home");
    expect(readFileSync("apps/web/src/AgentProfileSurface.tsx", "utf8")).toContain(
      "<DisplaySettings sellerCanvas />"
    );
  });
});

describe("asking for a screen on the canvas", () => {
  const canvasDestinations = new Set(
    voiceDestinationsFor({ seller: true, hasShop: true, merchantTabs: true, screenOpen: false })
  );

  it("opens settings, jobs, the shop and today by name, in Swahili or English", () => {
    expect(detectNavigation("fungua mipangilio", canvasDestinations)?.destination).toBe("settings");
    expect(detectNavigation("open my settings", canvasDestinations)?.destination).toBe("settings");
    expect(detectNavigation("fungua kazi", canvasDestinations)?.destination).toBe("jobs");
    expect(detectNavigation("nipeleke kwa duka", canvasDestinations)?.destination).toBe("shop");
    expect(detectNavigation("open customers", canvasDestinations)?.destination).toBe("customers");
  });

  it("leaves ordinary messages to the agent", () => {
    expect(detectNavigation("una sukari 1kg?", canvasDestinations)).toBeNull();
    expect(detectNavigation("mipangilio", canvasDestinations)).toBeNull();
    expect(detectNavigation("show me customers who owe me", canvasDestinations)).toBeNull();
  });

  it("opens the module from a typed phrase and sends everything else", async () => {
    const go = vi.fn();
    const navigation = { available: [...canvasDestinations], go };
    await expect(openCanvasDestination("fungua mipangilio", navigation)).resolves.toBe(true);
    expect(go).toHaveBeenCalledWith("settings");
    await expect(openCanvasDestination("nataka sukari tatu", navigation)).resolves.toBe(false);
    await expect(openCanvasDestination("fungua mipangilio", { available: [], go })).resolves.toBe(
      false
    );
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("is wired to the canvas's send, with the bar's destinations open to voice", () => {
    expect(grogoniApplication).toContain("merchantTabs: merchantShell,");
    expect(grogoniApplication).toContain(
      "if (!sellerCanvas || pendingAttachments.length > 0) return send();"
    );
    expect(grogoniApplication).toMatch(
      /openCanvasDestination\(draft, canvasNavigation, \[agentSettings\.name\]\)\.then\(\s*\(opened\) => opened \|\| send\(\)/u
    );
  });
});

describe("the canvas shell", () => {
  it("has no top bar or credits and marks the frame", () => {
    expect(grogoniApplication).toContain('data-seller-canvas={sellerCanvas ? "on" : undefined}');
    expect(grogoniApplication).toContain("canvas={sellerCanvas}");
    expect(readFileSync("apps/web/src/soko.css", "utf8")).toMatch(
      /:root \.app-frame\[data-seller-canvas\] > \.top-bar,\s*:root \.app-frame\[data-seller-canvas\] > \.app-credits \{\s*display: none;/u
    );
  });

  it("opens on today's summary as a block in the conversation, without the inbox or strip", () => {
    const view = render(
      <SellerHomeOpening canvas inbox={{} as never}>
        <p>Today</p>
      </SellerHomeOpening>
    );
    const opening = view.querySelector("section.seller-canvas-opening");
    expect(opening?.getAttribute("aria-label")).toBe("Today");
    expect(opening?.textContent).toBe("Today");
    expect(chatSurface).toMatch(/<SellerHomeOpening canvas=\{canvas\} inbox=\{todayInboxProps\}>/u);
    expect(chatSurface).toMatch(/!showSellerToday &&\s*!canvas \? \(\s*<SellerWaitingStrip/u);
  });
});
