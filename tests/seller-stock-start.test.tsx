// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// The seller canvas for a shop with no stock yet (docs/frontend/frontend.md, "Seller canvas",
// PR 6): the canvas opens on the five ways to add stock, built from the shop's own data.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: vi.fn(),
  fetchFreshJson: vi.fn(),
  putJson: vi.fn()
}));
vi.mock("../apps/web/src/AddStockSheet", () => ({
  default: ({ onSay }: { onSay: (draft: string) => void }) => (
    <button type="button" onClick={() => onSay("I have ")}>
      five sources
    </button>
  )
}));

const { SellerStockStart } = await import("../apps/web/src/SellerStockStart");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  getJson.mockReset();
});

async function render(onSay = vi.fn()) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<SellerStockStart businessId="shop-a" onSay={onSay} />));
  await act(async () => {});
  return host;
}

describe("the empty shop's canvas", () => {
  it("opens on adding stock when the shop has no products", async () => {
    getJson.mockResolvedValue([]);
    const onSay = vi.fn();
    const page = await render(onSay);
    expect(getJson).toHaveBeenCalledWith("/businesses/shop-a/products");
    const section = page.querySelector("section.seller-stock-start");
    expect(section?.getAttribute("aria-label")).toBe("Add stock");
    act(() => page.querySelector("button")!.click());
    expect(onSay).toHaveBeenCalledWith("I have ");
  });

  it("shows nothing once the shop has stock, or when it cannot tell", async () => {
    getJson.mockResolvedValue([{ id: "p-1" }]);
    expect((await render()).textContent).toBe("");
    act(() => root?.unmount());
    root = null;
    getJson.mockRejectedValue(new Error("offline"));
    expect((await render()).textContent).toBe("");
  });

  it("sits in the canvas's opening, above today's numbers, on the canvas only", () => {
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(thread).toMatch(
      /canvas && businessId !== null \? \(\s*<SellerStockStart businessId=\{businessId\} onSay=\{commitDraft\} \/>/u
    );
    expect(thread.indexOf("<SellerStockStart")).toBeLessThan(thread.indexOf("<SellerToday\n"));
  });
});
