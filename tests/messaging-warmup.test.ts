// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as PrefetchModule from "../apps/web/src/prefetch";

/**
 * Phone parsing and the new-message picker are deferred out of the owner app
 * (docs/performance/owner-route-bundle.md). The SMS handoff and the picker often run offline, and
 * each deploy renames their chunks, so the composer warms both on idle: fetched once per page,
 * fetched again after a failed fetch, and not fetched at all when the composer goes away first.
 */
const loads = { count: 0, fail: false, picker: 0 };

let prefetch: typeof PrefetchModule;

async function idle() {
  await vi.advanceTimersByTimeAsync(5_000);
}

beforeEach(async () => {
  vi.useFakeTimers();
  // A fresh module registry and mock per test (vi.mock factories outlive resetModules): each test
  // is a new page whose first fetch of phone-tools is not cached yet.
  vi.resetModules();
  vi.doMock("../apps/web/src/phone-tools", () => {
    loads.count += 1;
    if (loads.fail) throw new TypeError("Failed to fetch dynamically imported module");
    return { warmed: true };
  });
  vi.doMock("../apps/web/src/RecipientPicker", () => {
    loads.picker += 1;
    return { RecipientPicker: () => null };
  });
  prefetch = await import("../apps/web/src/prefetch");
  loads.count = 0;
  loads.fail = false;
  loads.picker = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("scheduleMessagingWarmup", () => {
  it("fetches phone parsing and the picker once the page is idle, and only once per page", async () => {
    prefetch.scheduleMessagingWarmup();
    expect(loads.count).toBe(0);
    await idle();
    expect(loads.count).toBe(1);
    // Without it the picker cannot open offline after a deploy: "New message" would fail.
    expect(loads.picker).toBe(1);

    prefetch.scheduleMessagingWarmup();
    await idle();
    expect(loads.count).toBe(1);
  });

  it("fetches nothing when cancelled before the page is idle", async () => {
    const cancel = prefetch.scheduleMessagingWarmup();
    cancel();
    await idle();
    expect(loads.count).toBe(0);
    expect(loads.picker).toBe(0);
  });

  it("tries again on the next composer after a failed fetch", async () => {
    loads.fail = true;
    prefetch.scheduleMessagingWarmup();
    await idle();
    expect(loads.count).toBe(1);

    loads.fail = false;
    prefetch.scheduleMessagingWarmup();
    await idle();
    expect(loads.count).toBe(2);
  });
});
