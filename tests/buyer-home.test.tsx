// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nunua home (customer canvas screen 1, docs/commerce/buyer-home.md).

vi.mock("../apps/web/src/shop-hub-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  shopHubLanguage: () => "sw"
}));

const { BuyerHome, basketItemResult } = await import("../apps/web/src/BuyerHome");

const item = (productId: string, quantity: number, price: number | null, available = true) => ({
  agentId: "mama",
  businessId: "b1",
  sourceLabel: "Duka la Mama",
  productId,
  title: productId,
  quantity,
  price,
  available
});

describe("buyer home", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("adds the available part of the last basket with its quantities", () => {
    const onAddToCart = vi.fn();
    act(() =>
      root.render(
        <BuyerHome
          onAddToCart={onAddToCart}
          home={{
            lastBasket: {
              checkoutId: "k1",
              createdAt: "2026-11-25T08:00:00Z",
              items: [item("Unga", 3, 150), item("Sukari", 1, 160, false)]
            },
            shops: [
              {
                businessId: "b1",
                agentId: "mama",
                name: "Duka la Mama",
                orderCount: 2,
                lastOrderAt: "2026-11-25T08:00:00Z",
                usualItems: [item("Unga", 3, 150)]
              }
            ],
            debts: [
              {
                businessId: "b1",
                agentId: "mama",
                businessName: "Duka la Mama",
                invoiceId: "i1",
                invoiceNumber: "INV-2",
                balance: 350,
                createdAt: "2026-11-20T08:00:00Z"
              }
            ],
            totalOwed: 350,
            orders: []
          }}
        />
      )
    );
    expect(host.textContent).toContain("Nunua tena");
    expect(host.textContent).toContain("haipo sasa");
    expect(host.textContent).toContain("Unadaiwa");
    expect(host.textContent).toContain("oda 2 · Unga");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/agent/mama");
    const add = [...host.querySelectorAll("button")].find((button) =>
      button.textContent?.startsWith("Weka")
    )!;
    expect(add.textContent).toBe("Weka bidhaa 1 kikapuni");
    act(() => add.click());
    expect(onAddToCart).toHaveBeenCalledTimes(1);
    expect(onAddToCart).toHaveBeenCalledWith(basketItemResult(item("Unga", 3, 150)), 3);
    expect(add.textContent).toBe("Imewekwa kikapuni.");
    expect(add.disabled).toBe(true);
  });

  it("explains itself before the first order", () => {
    act(() =>
      root.render(
        <BuyerHome
          onAddToCart={vi.fn()}
          home={{ lastBasket: null, shops: [], debts: [], totalOwed: 0, orders: [] }}
        />
      )
    );
    expect(host.textContent).toContain("baada ya oda yako ya kwanza");
  });
});
