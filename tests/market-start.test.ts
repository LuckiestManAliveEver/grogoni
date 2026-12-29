// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../apps/web/src/lazy-module-recovery", async (original) => ({
  ...(await original<object>()),
  loadLazyModuleWithRecovery: vi.fn(async () => ({}))
}));

describe("starting at the market", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => vi.unstubAllGlobals());

  const reply = (body: unknown, ok = true) => ({
    ok,
    status: ok ? 200 : 503,
    json: async () => body
  });

  it("asks for the public shops at once, without a session, and hands them over one time", async () => {
    const fetched = vi.fn(async () => reply({ storefronts: ["early"] }));
    vi.stubGlobal("fetch", fetched);
    const start = await import("../apps/web/src/market/market-start");
    start.startMarketEarly();
    expect(fetched).toHaveBeenCalledWith(
      expect.stringMatching(/\/public\/storefronts\?limit=50$/u),
      expect.objectContaining({ credentials: "omit" })
    );
    const read = vi.fn(async () => ({ storefronts: ["read"] }));
    await expect(start.earlyDirectory(read)).resolves.toEqual({ storefronts: ["early"] });
    expect(read).not.toHaveBeenCalled();
    // A market opened later reads the list again.
    await expect(start.earlyDirectory(read)).resolves.toEqual({ storefronts: ["read"] });
  });

  it("reads the shops the usual way when the early request failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply({}, false))
    );
    const start = await import("../apps/web/src/market/market-start");
    start.startMarketEarly();
    await expect(start.earlyDirectory(async () => "read")).resolves.toBe("read");
  });

  it("does nothing early for a page that is not the market", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    window.history.replaceState(null, "", "/sell");
    const start = await import("../apps/web/src/market/market-start");
    start.startMarketEarly();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("calls a device new only while nobody has signed in on it", async () => {
    const start = await import("../apps/web/src/market/market-start");
    expect(start.isNewHere()).toBe(true);
    const { saveCachedAuthSession } = await import("../apps/web/src/auth-bootstrap");
    saveCachedAuthSession({
      account: { id: "a1" },
      user: { id: "u1" },
      session: { id: "s1", expiresAt: "2099-01-01T00:00:00.000Z" }
    } as never);
    expect(start.isNewHere()).toBe(false);
  });
});
