import { describe, expect, it, vi } from "vitest";

let listener: (path: string) => void;
const unsubscribe = vi.fn();
vi.mock("../apps/web/src/api-request-cache", () => ({
  subscribeToApiMutations: (callback: (path: string) => void) => {
    listener = callback;
    return unsubscribe;
  }
}));

import { subscribeToJobMutations } from "../apps/web/src/job-mutation-refresh";

describe("job mutation refresh", () => {
  it("refreshes only for runtime changes in the selected shop and unsubscribes", () => {
    const refresh = vi.fn();
    const stop = subscribeToJobMutations("shop a", refresh);
    listener("/businesses/shop%20a/runtime/turns");
    listener("/businesses/other/runtime/turns");
    listener("/businesses/shop%20a/products");
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
