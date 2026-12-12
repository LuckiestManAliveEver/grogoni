// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShareableCatalogueSummary } from "@grogoni/shared-types";

// Add stock (mockup screen 7): one sheet with five sources, each an existing panel, so products
// still come from the same server paths.

vi.mock("../apps/web/src/GalleryBatchPanel", () => ({
  default: () => <div data-testid="gallery-panel" />
}));
vi.mock("../apps/web/src/CatalogueBrowsePanel", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  default: (props: { source?: string }) => <div data-testid={`catalogue-${props.source}`} />
}));

const { catalogueSourcesFor } = await import("../apps/web/src/CatalogueBrowsePanel");
const { default: AddStockSheet, startCatalogueImport } =
  await import("../apps/web/src/AddStockSheet");

const shop = (businessId: string, sourceKind?: "seed") =>
  ({
    businessId,
    businessName: businessId,
    ...(sourceKind ? { sourceKind } : {})
  }) as never as ShareableCatalogueSummary;

describe("stock sources", () => {
  it("splits shared catalogues into other shops and the market list", () => {
    const all = [shop("akinyi"), shop("dataset:kenya-duka", "seed"), shop("kibe")];
    expect(catalogueSourcesFor(all, "shops").map((item) => item.businessId)).toEqual([
      "akinyi",
      "kibe"
    ]);
    expect(catalogueSourcesFor(all, "market").map((item) => item.businessId)).toEqual([
      "dataset:kenya-duka"
    ]);
    expect(catalogueSourcesFor(all, "all")).toHaveLength(3);
  });

  it("starts a product-catalogue import from a CSV with the Imports screen's request", async () => {
    const post = vi.fn(async () => ({ id: "job-1", status: "ready" }));
    // jsdom's File has no text(); browsers do (the Imports screen reads files the same way).
    const file = Object.assign(new File([""], "stock.csv", { type: "text/csv" }), {
      text: async () => "name,unit\nSukari,bag\n"
    });
    await startCatalogueImport("shop-1", file, post as never);
    expect(post).toHaveBeenCalledWith("/businesses/shop-1/imports/product-catalogue", {
      fileName: "stock.csv",
      contentType: "text/csv",
      sourceType: "upload",
      sourceLocator: null,
      content: "name,unit\nSukari,bag\n"
    });
  });
});

describe("Add stock sheet", () => {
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

  const option = (title: string) =>
    [...host.querySelectorAll<HTMLButtonElement>(".soko-stock-source")].find((button) =>
      button.textContent?.includes(title)
    )!;

  it("lists the five sources and hands 'just say it' to the composer", () => {
    const onSay = vi.fn();
    act(() => root.render(<AddStockSheet businessId="shop-1" language="sw" onSay={onSay} />));
    expect(
      [...host.querySelectorAll(".soko-stock-source strong")].map((item) => item.textContent)
    ).toEqual(["Sema tu", "Picha", "Daftari lako", "Duka lingine", "Orodha ya Soko"]);
    expect(host.textContent).toContain("Hakuna kinachoongezwa hadi useme Ndiyo");
    act(() => option("Sema tu").click());
    expect(onSay).toHaveBeenCalledWith("Nina ");
  });

  it("opens each source in place with a Back", () => {
    act(() => root.render(<AddStockSheet businessId="shop-1" language="en" onSay={vi.fn()} />));
    act(() => option("Photos").click());
    expect(host.querySelector('[data-testid="gallery-panel"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>(".shop-hub-back")!.click());
    act(() => option("Another shop").click());
    expect(host.querySelector('[data-testid="catalogue-shops"]')).not.toBeNull();
    expect(host.textContent).toContain("Copies start with no price and a count of 0.");
    act(() => host.querySelector<HTMLButtonElement>(".shop-hub-back")!.click());
    act(() => option("Market list").click());
    expect(host.querySelector('[data-testid="catalogue-market"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>(".shop-hub-back")!.click());
    act(() => option("Your records").click());
    expect(host.querySelector('input[type="file"]')?.getAttribute("accept")).toContain(".xlsx");
  });
});
