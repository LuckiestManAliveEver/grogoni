// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Picking stock by category from another shop (docs/commerce/stock-sources.md): group chips,
// "copy all in a group" in batches, and prices left behind unless the owner asks for them.

const getJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
vi.mock("../apps/web/src/wake-lock/screen-wake-lock", () => ({ useScreenWakeLock: () => {} }));

const { default: CatalogueBrowsePanel } = await import("../apps/web/src/CatalogueBrowsePanel");

describe("copying a shop's stock by category", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("filters by group, copies a whole group without prices, and shows pack sizes", async () => {
    getJson.mockImplementation(async (path: string) =>
      path.endsWith("/products")
        ? [
            {
              id: "p1",
              name: "Sukari 2kg",
              unit: "pack",
              sellingPrice: 230,
              image: null,
              group: "food",
              pack: "2 kg"
            },
            {
              id: "p2",
              name: "Unga 2kg",
              unit: "pack",
              sellingPrice: 180,
              image: null,
              group: "food",
              pack: "2 kg"
            },
            {
              id: "p3",
              name: "Omo 1kg",
              unit: "pack",
              sellingPrice: 320,
              image: null,
              group: "cleaning",
              pack: "1 kg"
            }
          ]
        : [
            {
              businessId: "akinyi",
              grogoniId: "akinyi",
              businessName: "Mama Akinyi",
              productCount: 3,
              updatedAt: "2026-12-01"
            }
          ]
    );
    postJson.mockImplementation(async (_path: string, body: { productIds: string[] }) =>
      body.productIds.map((id) => ({ id: `copy-${id}` }))
    );
    await act(async () => root.render(<CatalogueBrowsePanel businessId="me" source="shops" />));
    await act(async () => (host.querySelector(".public-shop-card") as HTMLButtonElement).click());
    expect(host.textContent).toContain("2 kg · pack");

    const chips = [...host.querySelectorAll<HTMLButtonElement>(".soko-contact-filters button")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["All", "Food", "Cleaning"]);
    await act(async () => chips[1]!.click());
    expect(host.querySelectorAll(".catalogue-browse-item")).toHaveLength(2);

    const copyGroup = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.startsWith("Copy all 2")
    )!;
    await act(async () => copyGroup.click());
    expect(postJson).toHaveBeenCalledWith(
      "/businesses/me/catalogue-marketplace/shops/akinyi/duplicate",
      { productIds: ["p1", "p2"], copyPrices: false }
    );
    expect(host.textContent).toContain("2 items added");

    // Asking for prices sends them along.
    const pricesToo = host.querySelector<HTMLInputElement>(".soko-copy-prices input")!;
    await act(async () => pricesToo.click());
    await act(async () => copyGroup.click());
    expect(postJson.mock.calls.at(-1)![1]).toMatchObject({ copyPrices: true });
  });
});
