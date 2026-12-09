// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  deviceMessagingAdapter,
  nativeWebReadyDelayMs,
  reportNativeWebReady
} from "../apps/web/src/device-messaging";

const meta = '<meta name="grogoni-native-channel" content="token">';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(deviceMessagingAdapter, "call").mockRejectedValue(new Error("Unknown method"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function calls(head: string, root: string) {
  document.head.innerHTML = head;
  document.body.innerHTML = `<div id="root">${root}</div>`;
  reportNativeWebReady();
  expect(deviceMessagingAdapter.call).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(nativeWebReadyDelayMs);
  return vi.mocked(deviceMessagingAdapter.call).mock.calls;
}

it("tells the Android app that the page started, even one that does not know the call", async () => {
  expect(await calls(meta, "<main></main>")).toEqual([["webReady"]]);
});

it("keeps trying while the connection to the app is slow", async () => {
  await calls(meta, "");
  expect(deviceMessagingAdapter.call).not.toHaveBeenCalled();
  document.getElementById("root")!.innerHTML = "<main></main>";
  await vi.advanceTimersByTimeAsync(nativeWebReadyDelayMs);
  vi.mocked(deviceMessagingAdapter.call).mockResolvedValue({});
  await vi.advanceTimersByTimeAsync(60_000);
  expect(deviceMessagingAdapter.call).toHaveBeenCalledTimes(2);
});

it("gives up on an app that does not know the call", async () => {
  await calls(meta, "<main></main>");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(vi.mocked(deviceMessagingAdapter.call).mock.calls.length).toBe(10);
});

it("says nothing in a browser", async () => {
  expect(await calls("", "<main></main>")).toEqual([]);
});

it("does not vouch for a blank page or one that failed to load", async () => {
  expect(await calls(meta, "")).toEqual([]);
  expect(await calls(meta, '<p class="lazy-module-error"></p>')).toEqual([]);
});
