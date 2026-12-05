// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  defaultKeepScreenAwake,
  readKeepScreenAwake,
  saveKeepScreenAwake,
  screenWakeStorageKey,
  subscribeKeepScreenAwake
} from "../apps/web/src/wake-lock/screen-wake-preference";

// Settings → Display → "Keep screen awake while using Grogoni" (docs/frontend/screen-wake-lock.md).

afterEach(() => localStorage.clear());

describe("keep-screen-awake preference", () => {
  it("is on by default", () => {
    expect(defaultKeepScreenAwake).toBe(true);
    expect(readKeepScreenAwake()).toBe(true);
  });

  it("is saved on the device and read back", () => {
    saveKeepScreenAwake(false);
    expect(localStorage.getItem(screenWakeStorageKey)).toBe("off");
    expect(readKeepScreenAwake()).toBe(false);
    saveKeepScreenAwake(true);
    expect(readKeepScreenAwake()).toBe(true);
  });

  it("ignores unknown stored values and blocked storage", () => {
    localStorage.setItem(screenWakeStorageKey, "maybe");
    expect(readKeepScreenAwake()).toBe(true);
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      }
    };
    expect(readKeepScreenAwake(blocked)).toBe(true);
  });

  it("notifies this tab and other tabs, and unsubscribes cleanly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeKeepScreenAwake(listener);
    saveKeepScreenAwake(false);
    expect(listener).toHaveBeenLastCalledWith(false);

    localStorage.setItem(screenWakeStorageKey, "on");
    window.dispatchEvent(new StorageEvent("storage", { key: screenWakeStorageKey }));
    expect(listener).toHaveBeenLastCalledWith(true);

    unsubscribe();
    saveKeepScreenAwake(false);
    window.dispatchEvent(new StorageEvent("storage", { key: screenWakeStorageKey }));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
