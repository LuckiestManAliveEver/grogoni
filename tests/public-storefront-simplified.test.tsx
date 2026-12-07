// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
vi.mock("../apps/web/src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiFetch: vi.fn(async () => ({ messages: [] }))
}));

import { PublicStorefrontChat } from "../apps/web/src/PublicStorefrontChat";

const storefront = {
  agentId: "grogoni.mwangaza",
  grogoniId: "grogoni.mwangaza",
  commerceAddress: "mwangaza@grogoni.com",
  businessName: "Mwangaza Cereals",
  presence: { status: "online", updatedAt: "2026-12-07T10:00:00.000Z" },
  agentMandate: {
    negotiates: false,
    offersCredit: false,
    substitutesOutOfStock: false,
    confirmedByShopStaff: ["payments", "deletions"]
  },
  products: [
    { id: "rice", name: "Rice", unit: "kg", available: true, sellingPrice: 200, image: null },
    { id: "beans", name: "Beans", unit: "kg", available: true, sellingPrice: 150, image: null }
  ]
};

let host: HTMLDivElement;
let root: Root;
let sent = 0;

beforeEach(async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  window.HTMLElement.prototype.scrollTo = () => {};
  getJson.mockReset().mockResolvedValue(storefront);
  postJson.mockReset().mockImplementation(async (path: string, body: { body?: string }) => {
    if (path.endsWith("/sessions")) return { conversationId: "c", capabilityToken: "t" };
    if (path.endsWith("/orders")) return { id: "0f3a9c1e-order", status: "requested" };
    sent += 1;
    return { id: `m${sent}`, author: "customer", body: body.body ?? "" };
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<PublicStorefrontChat agentId="grogoni.mwangaza" />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);

async function say(text: string) {
  const input = host.querySelector<HTMLInputElement>(
    'input[aria-label="Message the storefront agent"]'
  )!;
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    host.querySelector<HTMLFormElement>(".storefront-composer")!.requestSubmit();
  });
}

describe("the customer's shop-link page", () => {
  it("opens with the shop's initial, a one-line welcome and quick questions", () => {
    expect(host.querySelector(".agent-avatar")?.textContent).toBe("M");
    expect(host.textContent).toContain("Karibu! Ask about stock, prices or delivery.");
    expect(button("What's in stock?")).toBeDefined();
    expect(button("Prices")).toBeDefined();
    expect(button("Delivery")).toBeDefined();
    // No empty "what the agent can agree to" box when the shop allowed nothing extra.
    expect(host.querySelector(".storefront-agent-mandate")).toBeNull();
    // No build details for customers.
    expect(host.textContent).not.toMatch(/built \d{4}/);
  });

  it("answers 'Do you have rice?' with the price and an Add button", async () => {
    await say("Do you have rice?");
    expect(host.textContent).toContain("Yes, we have Rice:");
    expect(host.textContent).not.toContain("Resend with an action");
    await act(async () => button("Add Rice")!.click());
    expect(host.textContent).toContain("Rice is in your order.");
  });

  it("shows the total at checkout and confirms without a raw order id", async () => {
    await say("Do you have rice?");
    await act(async () => button("Add Rice")!.click());
    await act(async () => button("Add Rice")!.click());
    await act(async () => button("Checkout")!.click());
    const summary = host.querySelector('[aria-label="Order summary"]');
    expect(summary?.textContent).toContain("2 × Rice");
    const totals = [...host.querySelectorAll(".storefront-order-total")].map((p) => p.textContent);
    expect(totals.at(-1)).toMatch(/Total.*400/);

    const form = host.querySelector<HTMLFormElement>("form.storefront-checkout")!;
    const [name, phone] = [...form.querySelectorAll("input")];
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(name, "Amina");
      name!.dispatchEvent(new Event("input", { bubbles: true }));
      setValue.call(phone, "0712345678");
      phone!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => form.requestSubmit());
    expect(host.textContent).toMatch(/Your order for \D*400\.00 is with Mwangaza Cereals/);
    expect(host.textContent).not.toContain("0f3a9c1e");
    // The confirmation is said once, in the chat, not repeated in a notes card.
    expect(host.querySelector(".storefront-crm-card")).toBeNull();
  });

  it("passes other questions to the shop instead of a canned menu", async () => {
    await act(async () => button("Delivery")!.click());
    expect(postJson).toHaveBeenCalledWith(
      "/public/storefronts/grogoni.mwangaza/messages",
      expect.objectContaining({ body: "Do you deliver today?" })
    );
    expect(host.textContent).toContain("Mwangaza Cereals will see your message and reply here.");
  });
});

describe("the agent-mandate box on the shop-link page", () => {
  it("appears when the shop lets its agent negotiate", async () => {
    const { storefrontMandateHasDetail } = await import("../apps/web/src/StorefrontAgentMandate");
    expect(storefrontMandateHasDetail(storefront.agentMandate)).toBe(false);
    expect(storefrontMandateHasDetail({ ...storefront.agentMandate, negotiates: true })).toBe(true);
  });
});

describe("matching what a customer asks for", () => {
  it("finds a product from one distinctive word of its name", async () => {
    const { findBestPublicProduct } = await import("../apps/web/src/PublicStorefrontChat");
    const catalogue = [
      {
        id: "m",
        name: "Maize 50kg bag",
        unit: "unit",
        available: true,
        sellingPrice: 3850,
        image: null
      },
      {
        id: "r",
        name: "Pishori rice 2kg",
        unit: "unit",
        available: true,
        sellingPrice: 420,
        image: null
      }
    ];
    expect(findBestPublicProduct("Do you have maize?", catalogue)?.id).toBe("m");
    expect(findBestPublicProduct("how much is pishori rice", catalogue)?.id).toBe("r");
    expect(findBestPublicProduct("Do you deliver today?", catalogue)).toBeNull();
    expect(findBestPublicProduct("one bag please", catalogue)).toBeNull();
  });
});
