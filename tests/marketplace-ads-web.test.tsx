// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import {
  formatAdPrice,
  MarketplaceAdsStrip,
  type MarketplaceAdsFeed
} from "../apps/web/src/MarketplaceAdsStrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function feed(count: number): MarketplaceAdsFeed {
  return {
    cycleId: "ads-v1-1",
    endsAt: "2026-12-02T12:00:00.000Z",
    distributedBy: { name: "Grogoni Shop", handle: "@grogoni", label: "Marketplace ad" },
    ads: Array.from({ length: count }, (_, index) => ({
      placementId: `ads-v1-1:p${index}`,
      productId: `p${index}`,
      productName: `Sugar ${index}`,
      unit: "kg",
      price: 150 + index,
      currency: "KES",
      seller: {
        businessId: `b${index}`,
        name: `Duka ${index}`,
        grogoniId: `grogoni.duka-${index}`,
        commerceAddress: `duka-${index}@grogoni.com`
      }
    }))
  };
}

async function render(load: () => Promise<MarketplaceAdsFeed>) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(<MarketplaceAdsStrip load={load} />);
  });
  return { host, root };
}

describe("marketplace ads on the home screen", () => {
  it("labels each ad as a marketplace ad, names its seller and links to the seller's shop", async () => {
    const { host, root } = await render(async () => feed(2));
    expect(host.textContent).toContain("Marketplace ad · from Grogoni Shop");
    expect(host.textContent).toContain("Sugar 0");
    expect(host.textContent).toContain("KSh 150 / kg");
    expect(host.textContent).toContain("Sold by Duka 0");
    const links = [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("/agent/grogoni.duka-0/products/p0");
    expect(links).toContain("/agent/grogoni.duka-0");
    act(() => root.unmount());
  });

  it("never shows more than 10, whatever the server sends", async () => {
    const { host, root } = await render(async () => feed(14));
    expect(host.querySelectorAll("li.marketplace-ad")).toHaveLength(10);
    act(() => root.unmount());
  });

  it("shows nothing when the feed is empty or unreachable", async () => {
    const empty = await render(async () => feed(0));
    expect(empty.host.innerHTML).toBe("");
    act(() => empty.root.unmount());
    const failed = await render(async () => {
      throw new Error("offline");
    });
    expect(failed.host.innerHTML).toBe("");
    act(() => failed.root.unmount());
  });

  it("formats prices in shillings", () => {
    expect(formatAdPrice({ price: 1250, currency: "KES" })).toBe("KSh 1,250");
  });
});
