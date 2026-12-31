// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PublicShopPage as PublicShopPageSummary,
  ShopPageSummary
} from "@grogoni/shared-types";

// Shop pages in the app (docs/commerce/shop-pages.md): the shelf in the Shop tab and the public
// page a link opens, which keeps its last copy for offline.

const fetchFreshJson = vi.fn();
const postJson = vi.fn();
const deleteJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  deleteJson: (...args: unknown[]) => deleteJson(...args)
}));

const { ShopPagesShelf } = await import("../apps/web/src/ShopPagesShelf");
const { PublicShopPage, readCachedShopPage, reportShopPageOpen } =
  await import("../apps/web/src/PublicShopPage");
const { shopPageSpeech, withShopPageLink, shortDayName } =
  await import("../apps/web/src/shop-page-copy");

const report: PublicShopPageSummary = {
  kind: "weekly-report",
  shopName: "Mama Njeri's Duka",
  madeBy: "dots",
  createdAt: "2026-12-07T10:58:00Z",
  content: {
    kind: "weekly-report",
    invoiceCount: 42,
    grossSales: 18400,
    collectedTotal: 16900,
    outstandingTotal: 1500,
    debtorCount: 2,
    productCount: 60,
    lowStockCount: 3,
    outOfStockCount: 1
  }
};

const token = "abcdefghijklmnopqrstuvwx";

describe("shop pages in the app", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    postJson.mockReset();
    deleteJson.mockReset();
    localStorage.clear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("reads the report aloud in Swahili with totals only", () => {
    const words = shopPageSpeech(report);
    expect(words).toContain("Ripoti ya wiki ya Mama Njeri's Duka.");
    expect(words).toContain("kwa wateja 2.");
    expect(words).not.toMatch(/Wanjiru|Baraka/u);
  });

  it("shows a page from its link and keeps a copy for offline", async () => {
    fetchFreshJson.mockResolvedValue(report);
    await act(async () => root.render(<PublicShopPage token={token} />));
    expect(fetchFreshJson).toHaveBeenCalledWith(`/public/pages/${token}`);
    expect(host.querySelector("h1")?.textContent).toContain("Ripoti ya wiki");
    expect(host.textContent).toContain("wateja 2 · 2 customers");
    expect(host.textContent).toContain("Imeandaliwa na Daftari");
    expect(readCachedShopPage(token)?.shopName).toBe("Mama Njeri's Duka");
    expect(host.textContent).not.toContain("Offline copy");

    // No signal: the cached copy still opens, marked offline.
    act(() => root.unmount());
    root = createRoot(host);
    fetchFreshJson.mockRejectedValue(new TypeError("Failed to fetch"));
    await act(async () => root.render(<PublicShopPage token={token} />));
    expect(host.textContent).toContain("Offline copy");
    expect(host.textContent).toContain("Ripoti ya wiki");
  });

  it("forgets the copy once the page is no longer shared", async () => {
    localStorage.setItem(`grogoni.shop-page.${token}`, JSON.stringify(report));
    fetchFreshJson.mockRejectedValue(Object.assign(new Error("gone"), { status: 404 }));
    await act(async () => root.render(<PublicShopPage token={token} />));
    expect(host.textContent).toContain("This page is no longer shared.");
    expect(readCachedShopPage(token)).toBeNull();
  });

  it("makes a page, shows its link once, and stops sharing", async () => {
    const existing: ShopPageSummary = {
      id: "p1",
      businessId: "shop-1",
      kind: "stock-count",
      madeBy: "instinct",
      createdAt: "2026-12-10T08:00:00Z",
      sharedSince: "2026-12-10T08:00:00Z",
      opens: 3,
      lastOpenedAt: "2026-12-11T06:00:00Z"
    };
    fetchFreshJson.mockResolvedValue({ pages: [existing] });
    postJson.mockResolvedValue({
      id: "p2",
      businessId: "shop-1",
      kind: "weekly-report",
      madeBy: "dots",
      createdAt: "2026-12-11T10:58:00Z",
      sharedSince: "2026-12-11T10:58:00Z",
      opens: 0,
      lastOpenedAt: null,
      path: `/p/${token}`
    });
    deleteJson.mockResolvedValue({ ...existing, sharedSince: null });
    await act(async () =>
      root.render(
        <ShopPagesShelf
          businessId="shop-1"
          language="sw"
          storefrontUrl="https://grogoni.com/agent/njeri"
        />
      )
    );
    expect(host.textContent).toContain("Orodha ya bei");
    expect(host.textContent).toContain("Hesabu ya stock");
    expect(host.textContent).toContain("imefunguliwa mara 3");
    const make = [...host.querySelectorAll<HTMLButtonElement>(".soko-page-make")].find((button) =>
      button.textContent?.includes("Ripoti ya wiki")
    )!;
    await act(async () => make.click());
    expect(postJson).toHaveBeenCalledWith("/businesses/shop-1/pages", { kind: "weekly-report" });
    expect(host.querySelector(".soko-page-fresh code")?.textContent).toBe(
      `${window.location.origin}/p/${token}`
    );
    const stop = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Acha kushiriki"
    )!;
    await act(async () => stop.click());
    expect(deleteJson).toHaveBeenCalledWith("/businesses/shop-1/pages/p2/link");
  });

  it("shows the week as day bars and best sellers, and speaks the week's total", async () => {
    const week: PublicShopPageSummary = {
      ...report,
      content: {
        ...(report.content as Extract<PublicShopPageSummary["content"], { kind: "weekly-report" }>),
        days: [
          { date: "2026-12-05", total: 1000, orders: 2 },
          { date: "2026-12-06", total: 4000, orders: 5 },
          { date: "2026-12-07", total: 0, orders: 0 },
          { date: "2026-12-08", total: 500, orders: 1 },
          { date: "2026-12-09", total: 800, orders: 1 },
          { date: "2026-12-10", total: 200, orders: 1 },
          { date: "2026-12-11", total: 1500, orders: 3 }
        ],
        topProducts: [
          { name: "Sukari 2kg", quantity: 14 },
          { name: "Unga 2kg", quantity: 9 }
        ]
      }
    };
    fetchFreshJson.mockResolvedValue(week);
    postJson.mockResolvedValue({ opens: 1 });
    await act(async () => root.render(<PublicShopPage token={token} />));
    expect(host.textContent).toContain("Mauzo ya wiki");
    expect(host.querySelector(".soko-shop-page-hero strong")?.textContent).toContain("8,000");
    const bars = [...host.querySelectorAll<HTMLElement>(".soko-shop-page-bar")];
    expect(bars).toHaveLength(7);
    expect(bars[1]!.style.height).toBe("100%");
    expect(bars[2]!.style.height).toBe("4%");
    expect(shortDayName("2026-12-06")).toBe("Jp");
    expect(
      [...host.querySelectorAll(".soko-shop-page-best li span")].map((item) => item.textContent)
    ).toEqual(["Sukari 2kg", "Unga 2kg"]);
    // A week's page hides the all-time "collected" total.
    expect(host.textContent).not.toContain("Collected");
    expect(shopPageSpeech(week)).toContain("Iliyouzwa zaidi: Sukari 2kg.");
    // The open is reported once per browser.
    expect(postJson).toHaveBeenCalledWith(`/public/pages/${token}/open`, {});
  });

  it("reports an open only once per browser", () => {
    const post = vi.fn(async () => ({ opens: 1 }));
    reportShopPageOpen("t-once-aaaaaaaaaaaaaaaa", post as never);
    reportShopPageOpen("t-once-aaaaaaaaaaaaaaaa", post as never);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("puts the page link in a helper's confirmed reply", () => {
    expect(
      withShopPageLink(
        {
          response: "Your page is ready.",
          toolResult: { path: `/p/${token}` },
          plan: { toolName: "pages.make" }
        },
        "https://grogoni.com"
      )
    ).toBe(`Your page is ready.\nhttps://grogoni.com/p/${token}`);
    expect(
      withShopPageLink(
        { response: "Done.", toolResult: { path: "/x" }, plan: { toolName: "product.create" } },
        "https://grogoni.com"
      )
    ).toBe("Done.");
  });
});
