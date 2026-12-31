// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Soko redesign foundation (docs/frontend/soko-design-system.md): local icons and agent glyphs.

const { AgentGlyph, SokoIconGlyph } = await import("../apps/web/src/AgentGlyph");
const { agentGlyphs, agentRoles, sokoIconPaths } = await import("../apps/web/src/soko-icons");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("Soko icons", () => {
  it("draws every local icon as one stroke path in a 24 x 24 box", () => {
    for (const icon of Object.keys(sokoIconPaths) as (keyof typeof sokoIconPaths)[]) {
      act(() => root.render(<SokoIconGlyph icon={icon} size={20} />));
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.querySelectorAll("path")).toHaveLength(1);
      expect(svg?.querySelector("path")?.getAttribute("d")).toBe(sokoIconPaths[icon]);
    }
  });
});

describe("AgentGlyph", () => {
  it("gives each agent its own marks and hides them from assistive technology by default", () => {
    for (const agent of ["dots", "duets", "instinct"] as const) {
      act(() => root.render(<AgentGlyph agent={agent} />));
      const svg = container.querySelector("svg");
      expect(svg?.dataset.agent).toBe(agent);
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.querySelectorAll("path")).toHaveLength(agentGlyphs[agent].length);
    }
  });

  it("fills the dots and dashes Daftari's line", () => {
    act(() => root.render(<AgentGlyph agent="dots" />));
    const paths = [...container.querySelectorAll("path")];
    expect(paths.filter((path) => path.getAttribute("fill") === "currentColor")).toHaveLength(3);
    expect(paths[0]?.getAttribute("stroke-dasharray")).toBe("0.1 3.6");
  });

  it("can stand alone as a labelled image", () => {
    act(() => root.render(<AgentGlyph agent="instinct" label="Stoo" />));
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toBe("Stoo");
    expect(svg?.hasAttribute("aria-hidden")).toBe(false);
  });

  it("names every agent with a Swahili role", () => {
    expect(agentRoles.dots.role.sw).toBe("Anatunza hesabu");
    expect(agentRoles.duets.role.sw).toBe("Anaongea na wateja");
    expect(agentRoles.instinct.role.sw).toBe("Anaangalia bidhaa");
  });
});

describe("Shop Hub quick jobs", () => {
  it("gives every quick job an icon path", async () => {
    const { shopHubQuickJobs } = await import("../apps/web/src/ShopHub");
    expect(shopHubQuickJobs.map((job) => job.id)).toEqual([
      "sell",
      "products",
      "money",
      "people",
      "deliveries",
      "report"
    ]);
    for (const job of shopHubQuickJobs) expect(job.icon).toMatch(/^M/u);
    expect(shopHubQuickJobs.find((job) => job.id === "deliveries")?.icon).toBe(sokoIconPaths.boda);
  });
});
