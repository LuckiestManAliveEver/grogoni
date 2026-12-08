// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationInboxItem } from "../packages/shared-types/src";
vi.mock("../apps/web/src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiFetch: vi.fn()
}));
vi.mock("../apps/web/src/offline-runtime", () => ({ isExplicitOfflineMode: () => false }));
import { apiFetch } from "../apps/web/src/lib/api";
import { clearApiRequestCache, getCachedJson } from "../apps/web/src/api-request-cache";
import { useOrdersFollowShopChats } from "../apps/web/src/hooks/useOrdersFollowShopChats";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  clearApiRequestCache();
  localStorage.clear();
  vi.mocked(apiFetch).mockReset();
});
afterEach(() => vi.useRealTimers());

describe("the owner's order list", () => {
  it("gives a read that joins a refresh already under way that refresh's answer", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    vi.mocked(apiFetch).mockResolvedValueOnce([]);
    expect(await getCachedJson("/x/orders", { staleTimeMs: 1_000 })).toEqual([]);

    vi.setSystemTime(1_005_000);
    let finish!: (value: unknown) => void;
    vi.mocked(apiFetch).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const first = vi.fn();
    const second = vi.fn();
    // Two screens read the stale list at once; the second joins the first one's refresh.
    expect(
      await getCachedJson("/x/orders", { staleTimeMs: 1_000, onBackgroundUpdate: first })
    ).toEqual([]);
    expect(
      await getCachedJson("/x/orders", { staleTimeMs: 1_000, onBackgroundUpdate: second })
    ).toEqual([]);
    finish(["new order"]);
    await vi.waitFor(() => expect(second).toHaveBeenCalledWith(["new order"]));
    expect(first).toHaveBeenCalledWith(["new order"]);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});

function chat(id: string, updatedAt: string, unreadCount: number, kind = "storefront") {
  return { id, kind, updatedAt, unreadCount } as unknown as ConversationInboxItem;
}

describe("orders follow the shop-link chats", () => {
  it("fetches orders afresh when a shop-link chat changes, and not on the first read", async () => {
    const load = vi.fn(async () => undefined);
    const host = document.createElement("div");
    const root = createRoot(host);
    function Probe({ items }: { items: ConversationInboxItem[] }) {
      useOrdersFollowShopChats("shop-1", items, load);
      return null;
    }
    await act(async () => root.render(<Probe items={[chat("a", "t1", 0)]} />));
    expect(load).not.toHaveBeenCalled();

    await act(async () =>
      root.render(<Probe items={[chat("a", "t1", 0), chat("o", "t9", 3, "direct")]} />)
    );
    expect(load).not.toHaveBeenCalled();

    await act(async () => root.render(<Probe items={[chat("a", "t2", 1)]} />));
    expect(load).toHaveBeenCalledWith("shop-1", true);

    await act(async () => root.render(<Probe items={[chat("a", "t2", 1), chat("b", "t3", 1)]} />));
    expect(load).toHaveBeenCalledTimes(2);
    act(() => root.unmount());
  });
});
