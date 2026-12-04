// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { publicAgentMandate } from "../packages/shared-types/src";
import { StorefrontAgentMandate } from "../apps/web/src/StorefrontAgentMandate";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(mandate: ReturnType<typeof publicAgentMandate>) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(<StorefrontAgentMandate businessName="Kamau Hardware" mandate={mandate} />)
  );
  const group = (label: string) =>
    [...host.querySelectorAll(`section[aria-label="${label}"] li`)].map((li) => li.textContent);
  return { host, group, unmount: () => act(() => root.unmount()) };
}

const policy = {
  negotiationAllowed: false,
  creditSalesAllowed: false,
  substituteOutOfStockAllowed: false
};

describe("StorefrontAgentMandate", () => {
  it("splits what the agent can and cannot agree to, and what a person confirms", () => {
    const view = render(publicAgentMandate({ ...policy, negotiationAllowed: true }));
    expect(view.group("The agent can")).toEqual([
      "Answer from the shop's catalogue and take your order",
      "Negotiate the price"
    ]);
    expect(view.group("The agent cannot")).toEqual([
      "Agree to pay-later terms",
      "Suggest a substitute when something is out of stock"
    ]);
    expect(view.group("A person confirms")).toContain("Taking or recording a payment");
    expect(view.host.textContent).toContain("A person at Kamau Hardware confirms");
    expect(view.host.textContent).toContain("Its exact limits stay private to the shop.");
    // Collapsed: the chat stays first.
    expect(view.host.querySelector("details")?.open).toBe(false);
    view.unmount();
  });

  it("drops empty groups: everything allowed, or a shop with no people", () => {
    const view = render(
      publicAgentMandate(
        { negotiationAllowed: true, creditSalesAllowed: true, substituteOutOfStockAllowed: true },
        { staffed: false }
      )
    );
    expect(view.group("The agent can")).toHaveLength(4);
    expect(view.host.querySelector('[aria-label="The agent cannot"]')).toBeNull();
    expect(view.host.querySelector('[aria-label="A person confirms"]')).toBeNull();
    view.unmount();
  });
});
