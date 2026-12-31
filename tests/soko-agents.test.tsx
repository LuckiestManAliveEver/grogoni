// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

// Named agents (docs/frontend/soko-design-system.md, "Agents and their personalities"): names and
// voices over the existing jobs and tools, never new permissions.

const { agentForJob, agentForTool, agentLabel, agentVoice } =
  await import("../apps/web/src/soko-agents");
const { AgentChip } = await import("../apps/web/src/AgentChip");
const { hireJobTools } = await import("../apps/web/src/AgentJobsPanel");

describe("named agents", () => {
  it("gives each hire job one agent and keeps the job's own tools", () => {
    expect(agentForJob).toEqual({
      answer: "duets",
      stock: "instinct",
      customers: "dots",
      invoices: "dots"
    });
    // The job's standing grants are unchanged: a personality never widens what may be done.
    expect(Object.keys(agentForJob).sort()).toEqual(Object.keys(hireJobTools).sort());
    for (const [job, tools] of Object.entries(hireJobTools))
      for (const tool of tools)
        if (job !== "answer") expect(agentForTool(tool)).toBe(agentForJob[job as "stock"]);
  });

  it("names who did a job from its tool", () => {
    expect(agentForTool("product.stock_adjust")).toBe("instinct");
    expect(agentForTool("procurement.submit")).toBe("instinct");
    expect(agentForTool("messaging.send")).toBe("duets");
    expect(agentForTool("payment.record")).toBe("dots");
    expect(agentForTool("unknown.clarify")).toBe("dots");
    expect(agentForTool(null)).toBe("dots");
  });

  it("speaks Swahili and English", () => {
    expect(agentLabel("instinct", "sw")).toBe("Stoo · Anaangalia bidhaa");
    expect(agentLabel("dots", "en")).toBe("Daftari · Book-keeper");
    for (const voice of Object.values(agentVoice)) {
      expect(voice.en.length).toBeGreaterThan(0);
      expect(voice.sw.length).toBeGreaterThan(0);
    }
  });

  it("draws a chip with the glyph and the name", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<AgentChip agent="duets" language="sw" />));
    expect(host.textContent).toBe("Msemaji · Anaongea na wateja");
    expect(host.querySelector("svg")?.getAttribute("data-agent")).toBe("duets");
    act(() => root.render(<AgentChip agent="duets" language="sw" short />));
    expect(host.textContent).toBe("Msemaji");
    act(() => root.unmount());
    host.remove();
  });
});
