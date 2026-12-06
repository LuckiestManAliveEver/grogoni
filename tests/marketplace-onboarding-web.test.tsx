// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { MarketplaceOnboardingView } from "../packages/shared-types/src";
import {
  MarketplaceOnboardingCard,
  type OnboardingApi
} from "../apps/web/src/MarketplaceOnboardingCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pending = {
  account: "done",
  consent: "pending",
  shop: "not_needed",
  agent: "not_needed",
  marketplace: "not_needed",
  handover: "not_needed"
} as const;
function view(overrides: Partial<MarketplaceOnboardingView>): MarketplaceOnboardingView {
  return {
    participantRoles: [],
    needsShop: false,
    steps: { ...pending },
    nextStep: "choose_roles",
    businessId: null,
    businessDescription: null,
    status: "in_progress",
    completedAt: null,
    introduction: null,
    ...overrides
  };
}

async function render(api: OnboardingApi, onCreateShop = vi.fn()) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <MarketplaceOnboardingCard hasBusiness={false} onCreateShop={onCreateShop} api={api} />
    );
  });
  const click = async (label: string | RegExp) => {
    const button = [...host.querySelectorAll("button")].find((b) =>
      typeof label === "string" ? b.textContent === label : label.test(b.textContent ?? "")
    )!;
    await act(async () => button.click());
  };
  return { host, click, root };
}

function fakeApi(first: MarketplaceOnboardingView): OnboardingApi & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    load: async () => first,
    update: async (body) => {
      calls.push(["update", body]);
      const roles = body.participantRoles as MarketplaceOnboardingView["participantRoles"];
      return roles.includes("customer") && roles.length === 1
        ? view({ participantRoles: roles, status: "completed", nextStep: null })
        : view({ participantRoles: roles, needsShop: true, nextStep: "create_shop" });
    },
    provision: async () => {
      calls.push(["provision"]);
      return view({ nextStep: "handover" });
    },
    handover: async () => {
      calls.push(["handover"]);
      return view({
        status: "completed",
        nextStep: null,
        introduction: {
          agentId: "a1",
          agentName: "Amani Helper",
          businessId: "b1",
          message: "Amani Cereals is ready."
        }
      });
    }
  };
}

describe("marketplace onboarding card", () => {
  it("lets a customer join without a shop, only after accepting the terms", async () => {
    const api = fakeApi(view({}));
    const { host, click } = await render(api);
    expect(host.textContent).toContain("From Grogoni Shop");
    // The first-run question's "Buy" answer (its title and hint share one button).
    await click(/^Buy/u);
    const submit = [...host.querySelectorAll("button")].find((b) => b.textContent === "Continue")!;
    expect(submit.disabled).toBe(true);
    // No business question for a customer.
    expect(host.querySelector("textarea")).toBeNull();
    await act(async () => (host.querySelector("input[type=checkbox]") as HTMLInputElement).click());
    expect(submit.disabled).toBe(false);
    await click("Continue");
    expect(api.calls).toEqual([["update", { participantRoles: ["customer"], acceptTerms: true }]]);
    // Completed: one look at what to do next for the chosen role, then the card goes away.
    expect(host.textContent).toContain("I search every shop on Grogoni for you");
    expect(host.textContent).not.toContain("invite you as staff");
    await click("Done");
    expect(host.querySelector(".marketplace-onboarding")).toBeNull();
  });

  it("sends a seller to shop setup, then provisions and hands over to the shop's own agent", async () => {
    const api = fakeApi(view({}));
    const onCreateShop = vi.fn();
    const { host, click } = await render(api, onCreateShop);
    await click("I resell");
    await act(async () => {
      const textarea = host.querySelector("textarea")!;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(textarea, "Phone accessories");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      (host.querySelector("input[type=checkbox]") as HTMLInputElement).click();
    });
    await click("Continue");
    expect(api.calls[0]).toEqual([
      "update",
      {
        participantRoles: ["reseller"],
        acceptTerms: true,
        businessDescription: "Phone accessories"
      }
    ]);
    await click("Set up my shop");
    expect(onCreateShop).toHaveBeenCalledOnce();
  });

  it("resumes at provisioning and introduces the shop's own agent after handover", async () => {
    const api = fakeApi(view({ nextStep: "provision_agent", needsShop: true }));
    const { host, click } = await render(api);
    await click("Set up my shop's assistant");
    await click("Hand over to my shop's assistant");
    expect(api.calls).toEqual([["provision"], ["handover"]]);
    expect(host.textContent).toContain("Amani Cereals is ready.");
    await click("Meet Amani Helper");
    expect(host.querySelector(".marketplace-onboarding")).toBeNull();
  });

  it("shows nothing when onboarding is complete or the server cannot be reached", async () => {
    const done = await render({
      ...fakeApi(view({})),
      load: async () => view({ status: "completed", nextStep: null })
    });
    expect(done.host.innerHTML).toBe("");
    const offline = await render({
      ...fakeApi(view({})),
      load: () => Promise.reject(new Error("offline"))
    });
    expect(offline.host.innerHTML).toBe("");
  });
});
