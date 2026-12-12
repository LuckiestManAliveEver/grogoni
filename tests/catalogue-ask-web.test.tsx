// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// "Omba" and usual prices (docs/commerce/stock-sources.md): asking a shop for its stock list by
// address, and the usual price range shown on the market list.

const getJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
vi.mock("../apps/web/src/wake-lock/screen-wake-lock", () => ({ useScreenWakeLock: () => {} }));

const { default: CatalogueBrowsePanel } = await import("../apps/web/src/CatalogueBrowsePanel");

const seedSource = {
  businessId: "dataset:kenyan-commerce-v1",
  grogoniId: "dataset:kenyan-commerce-v1",
  businessName: "Market list",
  productCount: 1,
  updatedAt: "2026-12-01T00:00:00.000Z",
  sourceKind: "seed",
  datasetVersion: "1"
};

async function flush() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Omba and usual prices", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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

  it("asks a shop for its list by address and says who will see it", async () => {
    getJson.mockResolvedValue([]);
    postJson.mockResolvedValue({
      status: "sent",
      businessId: "shop-b",
      businessName: "Baraka Wholesale"
    });
    await act(async () => {
      root.render(<CatalogueBrowsePanel businessId="shop-a" source="shops" />);
      await flush();
    });
    const form = host.querySelector<HTMLFormElement>(".soko-ask-shop")!;
    expect(form).not.toBeNull();
    act(() => typeInto(form.querySelector("input")!, "Baraka@grogoni.com"));
    await act(async () => {
      form.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
      await flush();
    });
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-a/catalogue-marketplace/requests", {
      recipient: "grogoni.baraka"
    });
    expect(form.textContent).toContain("Baraka Wholesale will see your request.");
  });

  it("shows the usual price on the market list, and no ask form there", async () => {
    getJson.mockImplementation(async (path: string) =>
      path.endsWith("/products") || path.includes("/products?")
        ? [
            {
              id: "seed-1",
              name: "Sukari 2kg",
              unit: "unit",
              sellingPrice: null,
              image: null,
              group: "food",
              pack: "2 kg",
              usualPrice: { low: 220, high: 250, shops: 4 }
            }
          ]
        : [seedSource]
    );
    await act(async () => {
      root.render(<CatalogueBrowsePanel businessId="shop-a" source="market" />);
      await flush();
      await flush();
    });
    expect(host.querySelector(".soko-ask-shop")).toBeNull();
    expect(host.querySelector(".soko-usual-price")?.textContent).toContain("Usually KSh 220–250");
  });
});
