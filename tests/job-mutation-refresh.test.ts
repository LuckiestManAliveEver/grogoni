import { describe, expect, it, vi } from "vitest";

let listener: (path: string) => void;
let hint: (value?: { runtimeShopIds: string[] }) => void;
const unsubscribe = vi.fn();
const stopHints = vi.fn();
vi.mock("../apps/web/src/api-request-cache", () => ({
  subscribeToApiMutations: (callback: (path: string) => void) => {
    listener = callback;
    return unsubscribe;
  }
}));
vi.mock("../apps/web/src/auth-bootstrap", () => ({
  readCachedAuthSession: () => ({ account: { id: "account" } })
}));
vi.mock("../apps/web/src/messaging/account-hints", () => ({
  subscribeAccountHints: (
    _account: string,
    callback: (value?: { runtimeShopIds: string[] }) => void
  ) => {
    hint = callback;
    return stopHints;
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
    hint({ runtimeShopIds: ["other"] });
    expect(refresh).toHaveBeenCalledTimes(1);
    hint({ runtimeShopIds: ["shop a"] });
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(stopHints).toHaveBeenCalledOnce();
  });
});
