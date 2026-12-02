// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import {
  StandingDelegationsPanel,
  newStandingDelegation
} from "../apps/web/src/StandingDelegationsPanel";
import type { AgentSettings } from "../apps/web/src/grogoni-application-shared";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(agent: AgentSettings, isEditing: boolean) {
  const patches: Partial<AgentSettings>[] = [];
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <StandingDelegationsPanel
        draftAgent={agent}
        isEditing={isEditing}
        updateAgent={(patch) => patches.push(patch)}
      />
    )
  );
  return { host, patches, unmount: () => act(() => root.unmount()) };
}

const grant = newStandingDelegation({
  tool: "customer.create" as never,
  maxAmount: "",
  maxQuantity: "5",
  days: 30,
  now: new Date("2026-12-01T00:00:00Z")
});
const agent = (grants = [grant]) =>
  ({ instructionPolicy: { standingDelegations: grants } }) as unknown as AgentSettings;

describe("StandingDelegationsPanel", () => {
  it("builds a bounded grant that expires after the chosen days", () => {
    expect(grant.toolName).toBe("customer.create");
    expect(grant.maxAmount).toBeNull();
    expect(grant.maxQuantity).toBe(5);
    expect(grant.expiresAt).toBe("2026-12-31T00:00:00.000Z");
  });

  it("shows grants read-only until editing", () => {
    const view = render(agent(), false);
    expect(view.host.textContent).toContain("Add customers");
    expect(view.host.textContent).toContain("at most 5 at a time");
    expect(view.host.querySelector("button")).toBeNull();
    view.unmount();
  });

  it("revokes and adds grants through the profile draft", () => {
    const view = render(agent(), true);
    const revoke = [...view.host.querySelectorAll("button")].find(
      (button) => button.textContent === "Revoke"
    )!;
    act(() => revoke.click());
    expect(view.patches.at(-1)?.instructionPolicy?.standingDelegations).toEqual([]);
    const allow = [...view.host.querySelectorAll("button")].find(
      (button) => button.textContent === "Allow"
    )!;
    act(() => allow.click());
    const added = view.patches.at(-1)?.instructionPolicy?.standingDelegations ?? [];
    expect(added).toHaveLength(2);
    expect(added[1]!.toolName).toBe("product.update");
    view.unmount();
  });

  it("says the agent asks first when nothing is delegated", () => {
    const view = render(agent([]), false);
    expect(view.host.textContent).toContain("asks before every change");
    view.unmount();
  });
});
