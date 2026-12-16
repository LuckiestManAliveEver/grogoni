// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  it("opens the module from a typed phrase and sends everything else", () => {
    const go = vi.fn();
    const navigation = { available: [...canvasDestinations], go };
    expect(openCanvasDestination("fungua mipangilio", navigation)).toBe(true);
    expect(go).toHaveBeenCalledWith("settings");
    expect(openCanvasDestination("nataka sukari tatu", navigation)).toBe(false);
    expect(openCanvasDestination("fungua mipangilio", { available: [], go })).toBe(false);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("is wired to the canvas's send, with the owner's modules open to voice", () => {
    expect(grogoniApplication).toContain("merchantTabs: merchantShell,");
    expect(grogoniApplication).toContain(
      "if (!sellerCanvas || pendingAttachments.length > 0) return send();"
    );
    expect(grogoniApplication).toContain(
      "if (!openCanvasDestination(draft, canvasNavigation, [agentSettings.name])) send();"
    );
  });
});

describe("the canvas shell", () => {
  it("left the Display settings' styles as they were when the canvas switch was removed", () => {
    // PR 5 removed the switch's selectors from a shared rule list; a bad edit once turned
    // ".keep-screen-awake input" into ".keep-screen-awake input input", shrinking the switch to a
    // 13 px target that failed the WCAG touch-target certification.
    const css = readFileSync("apps/web/src/menu-download.css", "utf8");
    for (const rule of ["label", "input", "input:focus-visible", "small"])
      expect(css).toContain(`.keep-screen-awake ${rule} {`);
    expect(css).not.toMatch(/\.keep-screen-awake (\S+) \1 \{/u);
    expect(css).not.toContain("seller-canvas-setting");
  });

  it("has no top bar or credits and marks the frame", () => {
    expect(grogoniApplication).toContain('data-seller-canvas={sellerCanvas ? "on" : undefined}');
    expect(grogoniApplication).toContain("canvas={sellerCanvas}");
    expect(readFileSync("apps/web/src/soko.css", "utf8")).toMatch(
      /:root \.app-frame\[data-seller-canvas\] > \.top-bar,\s*:root \.app-frame\[data-seller-canvas\] > \.app-credits \{\s*display: none;/u
    );
  });

  it("opens on today's summary as a block in the conversation, without the strip", () => {
    const view = render(
      <SellerHomeOpening>
        <p>Today</p>
      </SellerHomeOpening>
    );
    const opening = view.querySelector("section.seller-canvas-opening");
    expect(opening?.getAttribute("aria-label")).toBe("Today");
    expect(opening?.textContent).toBe("Today");
    expect(chatSurface).toContain("<SellerHomeOpening>");
    expect(chatSurface).toMatch(/!showSellerToday &&\s*!canvas \? \(\s*<SellerWaitingStrip/u);
  });
});
