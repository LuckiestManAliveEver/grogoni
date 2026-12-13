// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuyFeedSummary, BuyResultSummary } from "@grogoni/shared-types";
import type { BuyCartItem } from "../apps/web/src/grogoni-application-shared";
import { MarketplaceHome, MultiShopUnifiedChat } from "../apps/web/src/MultiShopUnifiedChat";
import { useBuyCartState } from "../apps/web/src/hooks/useBuyCartState";

const { getJson, postJson } = vi.hoisted(() => ({ getJson: vi.fn(), postJson: vi.fn() }));
vi.mock("../apps/web/src/api-helpers", () => ({ getJson, postJson }));

function product(id: string, shop: string, price: number | null): BuyResultSummary {
  return {
    id,
    title: `Rice ${id}`,
    price,
    image: null,
    sourceKind: "catalogue",
    sourceId: shop,
    sourceLabel: shop,
    agentId: shop,
    productId: id,
    statusBroadcastId: null,
    productCaptureItemId: null
  };
}
const products = [
  product("expensive", "Shop A", 300),
  product("unknown", "Shop B", null),
  product("cheap", "Shop C", 100)
];

describe("shopping across sellers", () => {
  it("offers the shopping view to signed-in buyers while preserving seller and guest entry", () => {
    const props = {
      feed: null,
      cart: [],
      isSearching: false,
      isCheckingOut: false,
      hasBusiness: true,
      onCreateShop: vi.fn(),
      onPrompt: vi.fn(),
      onSearch: vi.fn(),
      onAddToCart: vi.fn(),
      onRemoveFromCart: vi.fn(),
      onCheckout: vi.fn()
    };
    expect(
      renderToStaticMarkup(<MarketplaceHome {...props} signedIn mode="marketplace" />)
    ).toContain("Shop across sellers");
    expect(
      renderToStaticMarkup(<MarketplaceHome {...props} signedIn mode="seller" />)
    ).not.toContain("Shop across sellers");
    expect(
      renderToStaticMarkup(<MarketplaceHome {...props} signedIn={false} mode="marketplace" />)
    ).not.toContain("Shop across sellers");
  });
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    getJson.mockReset();
    postJson.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  function button(text: string) {
    const found = [...host.querySelectorAll("button")].find((item) =>
      item.textContent?.includes(text)
    );
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  }
  function Harness() {
    const [feed, setFeed] = useState<BuyFeedSummary | null>({
      query: "rice",
      results: products,
      marketplaceConnectorAvailable: false
    });
    const [cart, setCart] = useState<BuyCartItem[]>([]);
    const [status, setStatus] = useState("");
    const state = useBuyCartState({
      runAction: async (_key, action) => action(),
      setStatusMessage: setStatus,
      buyCart: cart,
      setBuyCart: setCart,
      setBuyFeed: setFeed,
      setChatMessages: () => undefined
    });
    return (
      <>
        <MultiShopUnifiedChat
          feed={feed}
          cart={cart}
          isSearching={false}
          isCheckingOut={false}
          onSearch={state.handleSearchBuyFeed}
          onAddToCart={state.handleAddToCart}
          onRemoveFromCart={state.handleRemoveFromCart}
          onCheckout={state.handleCheckout}
        />
        <p>{status}</p>
      </>
    );
  }
  it("searches through the configured API helper and displays the returned shop", async () => {
    getJson.mockResolvedValue({
      query: "milk & bread",
      results: [product("bread", "Bakery", 80)],
      marketplaceConnectorAvailable: false
    });
    act(() => root.render(<Harness />));
    const input = host.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "  milk & bread  "
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Search shops").click());
    expect(getJson).toHaveBeenCalledWith("/buy/search?query=milk%20%26%20bread");
    expect(host.querySelector(".buy-feed")?.textContent).toContain("Bakery");
    expect(host.querySelector(".buy-feed")?.textContent).not.toContain("Shop A");
  });

  it("compares real prices across shops with unknown prices last in either direction", () => {
    act(() => root.render(<Harness />));
    const sort = host.querySelector("select")!;
    function change(value: string) {
      act(() => {
        sort.value = value;
        sort.dispatchEvent(new Event("change", { bubbles: true }));
      });
      return [...host.querySelectorAll(".buy-result-copy strong")].map((item) => item.textContent);
    }
    expect(change("price-asc")).toEqual(["Rice cheap", "Rice expensive", "Rice unknown"]);
    expect(change("price-desc")).toEqual(["Rice expensive", "Rice cheap", "Rice unknown"]);
    expect(host.textContent).toContain("Price on request");
  });
  it("keeps rapidly added duplicate lines independent and sends product identities to real checkout", async () => {
    postJson.mockResolvedValue({ id: "receipt", failures: [] });
    act(() => root.render(<Harness />));
    const add = host.querySelector(".buy-result-actions button") as HTMLButtonElement;
    act(() => {
      add.click();
      add.click();
    });
    expect(host.querySelectorAll(".cart-item-row")).toHaveLength(2);
    act(() => (host.querySelector(".cart-item-row button") as HTMLButtonElement).click());
    expect(host.querySelectorAll(".cart-item-row")).toHaveLength(1);
    await act(async () => button("Send the orders").click());
    expect(postJson).toHaveBeenCalledWith(
      "/buy/checkout",
      {
        items: [expect.objectContaining({ productId: "expensive", agentId: "Shop A", quantity: 1 })]
      },
      { idempotencyKey: expect.any(String) }
    );
    expect(postJson.mock.calls[0]![1].items[0]).not.toHaveProperty("price");
    expect(host.querySelectorAll(".cart-item-row")).toHaveLength(0);
    expect(host.textContent).toContain("Orders requested");
  });
  it("retains only failed lines after checkout across different sellers", async () => {
    postJson.mockResolvedValue({
      id: "partial",
      failures: [{ checkoutItemIndex: 1, sourceLabel: "Shop B", title: "Rice unknown" }]
    });
    act(() => root.render(<Harness />));
    const adds = host.querySelectorAll(".buy-result-actions button");
    act(() => {
      (adds[0] as HTMLButtonElement).click();
      (adds[1] as HTMLButtonElement).click();
    });
    expect(host.querySelectorAll(".cart-source-group")).toHaveLength(2);
    await act(async () => button("Send the orders").click());
    expect(host.querySelectorAll(".cart-item-row")).toHaveLength(1);
    expect(host.querySelector(".cart-item-row")?.textContent).toContain("Rice unknown");
    expect(host.textContent).toContain("Some items could not be ordered");
  });
});
