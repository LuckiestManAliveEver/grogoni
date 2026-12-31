// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentJobSummary, PublicDaemonTask } from "@grogoni/shared-types";

// The step trace and per-helper tool permissions (docs/frontend/soko-design-system.md, "Tools in
// use"): views over agent jobs, daemon tasks and standing grants, never a new permission.

const saveAgentSettings = vi.fn();
vi.mock("../apps/web/src/agent-policy-save", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  saveAgentSettings: (...args: unknown[]) => saveAgentSettings(...args)
}));

const { stepsForToday, helperTools, toolCommand, agentForWorkingTask, alwaysAskTools } =
  await import("../apps/web/src/soko-steps");
const { AgentStepTrace } = await import("../apps/web/src/AgentStepTrace");
const { HelperToolPermissions, helperToolGrantDays } =
  await import("../apps/web/src/HelperToolPermissions");
const { askedLine } = await import("../apps/web/src/agent-jobs");
const { merchantCopy } = await import("../apps/web/src/merchant-copy");
const { createDefaultAgent } = await import("../apps/web/src/owner-app-bootstrap");
const { setToolPermission } = await import("../apps/web/src/agent-policy-save");
const { delegableTools } = await import("../apps/web/src/StandingDelegationsPanel");

const now = new Date("2026-12-11T12:00:00");
const copy = merchantCopy("en");
const business = {
  id: "shop-a",
  name: "Mama Njeri's Duka",
  grogoniId: "grogoni.mama-njeri",
  role: "owner"
} as unknown as Parameters<typeof HelperToolPermissions>[0]["business"];

function job(overrides: Partial<AgentJobSummary>): AgentJobSummary {
  return {
    turnId: "turn-1",
    runtimeSessionId: "session-1",
    conversationId: null,
    state: "done",
    toolName: "product.update",
    label: { en: "Update a product", sw: "Badilisha bidhaa" },
    risk: "low",
    message: "Sugar is out",
    response: "Done",
    createdAt: "2026-12-11T09:00:00",
    executedAt: "2026-12-11T09:00:05",
    confirmationToken: null,
    receipt: null,
    outsideAgent: null,
    ...overrides
  };
}

function task(overrides: Partial<PublicDaemonTask>): PublicDaemonTask {
  return {
    id: "task-1",
    status: "running",
    createdAt: "2026-12-11T11:00:00",
    payload: {
      kind: "agent",
      message: "Reply to Otieno",
      modelId: "qwen",
      agentAdapterId: "grogoni",
      conversation: { id: "c1", clientMessageId: "m1", scope: "s", kind: "reply" }
    },
    ...overrides
  } as PublicDaemonTask;
}

describe("step trace", () => {
  it("puts waiting steps first, then working, done and stopped, newest first", () => {
    const steps = stepsForToday(
      [
        job({ turnId: "done-early", executedAt: "2026-12-11T08:00:00" }),
        job({ turnId: "done-late", executedAt: "2026-12-11T10:00:00" }),
        job({ turnId: "blocked", state: "blocked", toolName: "invoice.draft" }),
        job({
          turnId: "waiting",
          state: "waiting",
          toolName: "procurement.submit",
          executedAt: null,
          confirmationToken: "token"
        }),
        job({ turnId: "yesterday", executedAt: "2026-12-10T10:00:00" })
      ],
      [task({})],
      copy,
      "en",
      now
    );
    expect(steps.map((step) => [step.id, step.state])).toEqual([
      ["waiting", "waiting"],
      ["task-1", "working"],
      ["done-late", "done"],
      ["done-early", "done"],
      ["blocked", "blocked"]
    ]);
    expect(steps[0]).toMatchObject({ agent: "instinct", command: "/procurement.submit" });
    expect(steps[4]).toMatchObject({ agent: "dots", command: "/invoice.draft" });
    expect(steps[1]).toMatchObject({ agent: "duets", command: null });
  });

  it("names the command and who runs a background task", () => {
    expect(toolCommand("reports.summary")).toBe("/reports.summary");
    expect(toolCommand(null)).toBeNull();
    expect(agentForWorkingTask(task({}))).toBe("duets");
    expect(
      agentForWorkingTask(task({ payload: { kind: "maintenance", job: "sync" } } as never))
    ).toBe("dots");
  });
});

describe("helper tool permissions", () => {
  it("splits the delegable tools between helpers and keeps money, messages and orders locked", () => {
    const policy = createDefaultAgent(business).instructionPolicy;
    const all = (["dots", "duets", "instinct"] as const).flatMap((helper) =>
      helperTools(helper, { ...policy, standingDelegations: [] }, now)
    );
    // Every tool a grant may cover appears exactly once, as "ask" while no grant is in force.
    expect(
      all
        .filter((tool) => !tool.alwaysAsks)
        .map((tool) => tool.tool)
        .sort()
    ).toEqual(delegableTools.map((item) => item.tool).sort());
    expect(all.filter((tool) => tool.permission === "yes")).toEqual([]);
    // None of the always-ask tools is delegable on the server's list.
    for (const item of alwaysAskTools)
      expect(delegableTools.some((tool) => tool.tool === item.tool)).toBe(false);
    // Always-ask tools can be asked or turned off, never allowed without asking.
    expect(
      helperTools("duets", policy, now).map((tool) => [tool.tool, tool.permission, tool.choices])
    ).toEqual([
      ["messaging.send", "ask", ["ask", "no"]],
      ["sms.send", "ask", ["ask", "no"]]
    ]);
  });

  it("reads No from the policy's restricted actions, for any tool", () => {
    const policy = createDefaultAgent(business).instructionPolicy;
    const off = helperTools(
      "dots",
      { ...policy, restrictedActions: ["invoice.draft", "payment.record"] as never },
      now
    );
    expect(off.find((tool) => tool.tool === "invoice.draft")).toMatchObject({
      permission: "no",
      choices: ["yes", "ask", "no"]
    });
    expect(off.find((tool) => tool.tool === "payment.record")?.permission).toBe("no");
  });

  it("saves No as a restricted action and drops the tool's grant; Yes or Ask lifts it", () => {
    const agent = createDefaultAgent(business);
    const granted = setToolPermission(agent, "invoice.draft" as never, "yes", 30, now);
    expect(granted.instructionPolicy.standingDelegations?.map((g) => g.toolName)).toEqual([
      "invoice.draft"
    ]);
    const off = setToolPermission(granted, "invoice.draft" as never, "no", 30, now);
    expect(off.instructionPolicy.restrictedActions).toContain("invoice.draft");
    expect(off.instructionPolicy.standingDelegations ?? []).toEqual([]);
    const back = setToolPermission(off, "invoice.draft" as never, "ask", 30, now);
    expect(back.instructionPolicy.restrictedActions).not.toContain("invoice.draft");
  });

  it("reads Yes from a standing grant still in force, and Ask once it has ended", () => {
    const policy = createDefaultAgent(business).instructionPolicy;
    const grant = (expiresAt: string) => ({
      id: "g",
      toolName: "receipt.scan" as never,
      maxAmount: null,
      maxQuantity: null,
      expiresAt,
      grantedBy: "u",
      grantedAt: "2026-12-01T00:00:00Z"
    });
    const permission = (expiresAt: string) =>
      helperTools("instinct", { ...policy, standingDelegations: [grant(expiresAt)] }, now).find(
        (tool) => tool.tool === "receipt.scan"
      )?.permission;
    expect(permission("2026-12-30T00:00:00Z")).toBe("yes");
    expect(permission("2026-12-01T00:00:00Z")).toBe("ask");
  });
});

describe("step trace and permission screens", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    saveAgentSettings.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows each step's command, state and a yes or no for the waiting one", () => {
    const onAllow = vi.fn();
    const steps = stepsForToday(
      [
        job({}),
        job({
          turnId: "w",
          state: "waiting",
          toolName: "procurement.submit",
          label: { en: "Send a supplier order", sw: "Tuma oda kwa msambazaji" },
          executedAt: null,
          confirmationToken: "t"
        })
      ],
      [],
      copy,
      "en",
      now
    );
    act(() =>
      root.render(
        <AgentStepTrace
          steps={steps}
          copy={copy}
          language="en"
          busy={null}
          onAllow={onAllow}
          onRefuse={vi.fn()}
          onOpen={vi.fn()}
        />
      )
    );
    const rows = [...host.querySelectorAll("li.soko-step")];
    expect(rows.map((row) => row.className)).toEqual(["soko-step waiting", "soko-step done"]);
    expect(rows[0]!.querySelector("code")?.textContent).toBe("/procurement.submit");
    expect(rows[0]!.textContent).toContain("Needs your yes");
    expect(host.textContent).toContain("Nothing in the shop has changed yet.");
    const allow = [...rows[0]!.querySelectorAll("button")].find(
      (button) => button.textContent === "Allow"
    )!;
    act(() => allow.click());
    expect(onAllow).toHaveBeenCalledWith(expect.objectContaining({ id: "w" }));
    // Done steps open their receipt instead of asking.
    expect(rows[1]!.querySelector(".merchant-allow")).toBeNull();
  });

  it("shows an outside agent's exact words beside Allow, and who asked", () => {
    const response = "Muse wants to order for you:\nUnga × 2\nTotal: KSh 420.00";
    const asked = job({
      state: "waiting",
      toolName: "commerce.checkout",
      confirmationToken: "t",
      outsideAgent: "Muse",
      response
    });
    act(() =>
      root.render(
        <AgentStepTrace
          steps={stepsForToday([asked], [], "en", now)}
          copy={copy}
          language="en"
          busy={null}
          onAllow={vi.fn()}
          onRefuse={vi.fn()}
          onOpen={vi.fn()}
        />
      )
    );
    expect(host.querySelector(".merchant-job-request")?.textContent).toBe(response);
    expect(askedLine(asked, copy)).toBe("Muse, an outside agent, asked");
    expect(askedLine(job({}), copy)).toBe("Asked");
  });

  it("saves Yes as a standing grant through the settings PUT", async () => {
    const agent = createDefaultAgent(business);
    agent.instructionPolicy = { ...agent.instructionPolicy, standingDelegations: [] };
    const onAgentChange = vi.fn();
    saveAgentSettings.mockImplementation(async (_business, next) => next);
    act(() =>
      root.render(
        <HelperToolPermissions
          business={business}
          agent={agent}
          onAgentChange={onAgentChange}
          copy={copy}
          language="en"
          onBack={vi.fn()}
        />
      )
    );
    expect(host.textContent).toContain("/payment.record");
    expect(host.textContent).toContain("Always asks");
    // "No" on an always-ask tool turns it off through the same save.
    saveAgentSettings.mockImplementation(async (_business, next) => next);
    const offPayment = host.querySelector<HTMLInputElement>(
      'input[name="tool-dots-payment.record"]:not(:checked)'
    )!;
    await act(async () => offPayment.click());
    expect(
      (
        saveAgentSettings.mock.calls.at(-1)![1] as {
          instructionPolicy: { restrictedActions: string[] };
        }
      ).instructionPolicy.restrictedActions
    ).toContain("payment.record");
    saveAgentSettings.mockClear();
    const yes = host.querySelector<HTMLInputElement>('input[name="tool-dots-invoice.draft"]')!;
    await act(async () => yes.click());
    const saved = saveAgentSettings.mock.calls[0]![1] as typeof agent;
    const grants = saved.instructionPolicy.standingDelegations ?? [];
    expect(grants.map((grant) => grant.toolName)).toEqual(["invoice.draft"]);
    const days = (Date.parse(grants[0]!.expiresAt) - Date.parse(grants[0]!.grantedAt)) / 864e5;
    expect(Math.round(days)).toBe(helperToolGrantDays);
    expect(onAgentChange).toHaveBeenCalled();
    expect(host.textContent).toContain("Saved.");
  });

  it("lets staff see but not change the permissions", () => {
    act(() =>
      root.render(
        <HelperToolPermissions
          business={{ ...business, role: "staff" } as typeof business}
          agent={createDefaultAgent(business)}
          onAgentChange={vi.fn()}
          copy={merchantCopy("sw")}
          language="sw"
          onBack={vi.fn()}
        />
      )
    );
    expect(host.textContent).toContain("Mwenye duka au meneja pekee");
    for (const fieldset of host.querySelectorAll("fieldset"))
      expect((fieldset as HTMLFieldSetElement).disabled).toBe(true);
  });
});
