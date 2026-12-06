// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The buyer's order card in a shop chat, and the basket by shop (customer canvas screens 3 and 4).

const getJson = vi.fn();
const transcribeRecording = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  getJson: (...args: unknown[]) => getJson(...args)
}));
vi.mock("../apps/web/src/messaging/voice-speech", () => ({
  postVoice: vi.fn(),
  transcribeRecording: (...args: unknown[]) => transcribeRecording(...args)
}));
vi.mock("../apps/web/src/shop-hub-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  shopHubLanguage: () => "sw"
}));

const { CustomerOrderCard } = await import("../apps/web/src/CustomerOrderCard");
const { default: UnifiedCartSummary } = await import("../apps/web/src/UnifiedCartSummary");
const { substituteFor } = await import("../apps/web/src/order-suggestion");

const product = (id: string, name: string, sellingPrice: number, available = true) => ({
  id,
  name,
  unit: "pc",
  sellingPrice,
  available,
  image: null
});
const storefront = {
  agentId: "mama",
  businessName: "Duka la Mama",
  products: [
    product("pembe", "Unga Pembe 2kg", 180, false),
    product("jogoo", "Unga Jogoo 2kg", 170),
    product("sukari", "Sukari 1kg", 160)
  ]
};
const message = (id: string, author: string, body: string, extra: object = {}) =>
  ({ id, author, body, createdAt: "2026-12-06T08:00:00Z", ...extra }) as never;

describe("buyer order card", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    getJson.mockReset();
    getJson.mockResolvedValue(storefront);
    transcribeRecording.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const flush = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;

  it("reads the buyer's own message, offers a swap for what ran out, and fills the basket", async () => {
    const onAddToCart = vi.fn();
    act(() =>
      root.render(
        <CustomerOrderCard
          shopId="b1"
          messages={[message("m1", "merchant", "Nataka unga pembe 2 na sukari 3")]}
          onAddToCart={onAddToCart}
        />
      )
    );
    await flush();
    expect(getJson).toHaveBeenCalledWith("/public/storefronts/b1");
    expect(host.textContent).toContain("Agiza hii kutoka Duka la Mama?");
    expect(host.textContent).toContain("imeisha");
    act(() => button("Chukua Unga Jogoo 2kg badala yake").click());
    act(() =>
      host.querySelector<HTMLButtonElement>('[aria-label="Ongeza Sukari 1kg moja"]')!.click()
    );
    expect(host.textContent).toContain("Jumla");
    act(() => button("Weka kikapuni").click());
    expect(
      onAddToCart.mock.calls.map(([result, quantity]) => [result.productId, quantity])
    ).toEqual([
      ["jogoo", 2],
      ["sukari", 4]
    ]);
    expect(onAddToCart.mock.calls[0]![0]).toMatchObject({
      agentId: "mama",
      sourceKind: "catalogue"
    });
    expect(host.textContent).toContain("Iko kikapuni");
  });

  it("stays quiet when the shop wrote last or the message is not an order", async () => {
    act(() =>
      root.render(
        <CustomerOrderCard
          shopId="b1"
          messages={[
            message("m1", "merchant", "Nataka sukari 2"),
            message("m2", "contact", "Sawa")
          ]}
          onAddToCart={vi.fn()}
        />
      )
    );
    await flush();
    expect(host.textContent).toBe("");
    act(() =>
      root.render(
        <CustomerOrderCard
          shopId="b1"
          messages={[message("m3", "merchant", "Habari za asubuhi")]}
          onAddToCart={vi.fn()}
        />
      )
    );
    await flush();
    expect(host.textContent).toBe("");
  });

  it("turns the buyer's voice note into an order on tap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Blob(["voice"]), { status: 200 }))
    );
    transcribeRecording.mockResolvedValue("nipe sukari mbili");
    act(() =>
      root.render(
        <CustomerOrderCard
          shopId="b1"
          messages={[
            message("m1", "merchant", "", {
              attachments: [{ category: "audio", downloadUrl: "/api/voice/1" }]
            })
          ]}
          onAddToCart={vi.fn()}
        />
      )
    );
    await flush();
    await act(async () => button("Geuza sauti yangu kuwa oda").click());
    await flush();
    expect(host.textContent).toContain("Sukari 1kg");
    expect(host.querySelector(".helper-suggestion-quantity span")?.textContent).toBe("2");
  });
});

describe("substitutes", () => {
  it("picks an available product of the same kind, nearest in price", () => {
    const products = [
      product("pembe", "Unga Pembe 2kg", 180, false),
      product("jogoo", "Unga Jogoo 2kg", 170),
      product("soko", "Unga Soko 2kg", 120),
      product("sukari", "Sukari 1kg", 160)
    ];
    expect(substituteFor(products[0]!, products)?.id).toBe("jogoo");
    expect(substituteFor(products[3]!, products)).toBeNull();
  });
});

describe("basket by shop", () => {
  it("shows each shop with its subtotal and says each shop gets its own order", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const item = (
      id: string,
      sourceId: string,
      sourceLabel: string,
      price: number,
      quantity: number
    ) => ({
      cartItemId: id,
      sourceKind: "catalogue" as const,
      sourceId,
      sourceLabel,
      title: id,
      price,
      quantity
    });
    act(() =>
      root.render(
        <UnifiedCartSummary
          items={[
            item("Unga", "mama", "Duka la Mama", 170, 2),
            item("Maziwa", "fresh", "Maziwa Fresh", 60, 3)
          ]}
          isCheckingOut={false}
          onRemove={vi.fn()}
          onCheckout={vi.fn()}
        />
      )
    );
    expect(host.querySelector("h3")?.textContent).toBe("Bidhaa 5 kutoka maduka 2");
    expect(host.textContent).toContain("Kila duka linapata oda yake");
    expect(
      [...host.querySelectorAll(".cart-source-heading strong")].map((node) => node.textContent)
    ).toEqual(["Duka la Mama", "Maziwa Fresh"]);
    expect(host.querySelectorAll(".cart-subtotal-row")).toHaveLength(2);
    expect(host.textContent).toContain("Tuma oda");
    act(() => root.unmount());
  });
});
