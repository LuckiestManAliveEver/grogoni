import { useEffect, useSyncExternalStore } from "react";
import { deviceMessagingAdapter, isNativeDeviceHost } from "../device-messaging";
import { readKeepScreenAwake, subscribeKeepScreenAwake } from "./screen-wake-preference";
import {
  browserWakeLockEnvironment,
  WakeLockManager,
  type NativeScreenWake,
  type WakeLockFeature,
  type WakeLockSnapshot
} from "./wake-lock-manager";

export type { WakeLockFeature, WakeLockSnapshot } from "./wake-lock-manager";

let shared: WakeLockManager | null = null;

/** The Android host keeps the screen on with FLAG_KEEP_SCREEN_ON (MainActivity "setKeepScreenOn"). */
const nativeScreenWake: NativeScreenWake = {
  async setKeepScreenOn(keepOn) {
    await deviceMessagingAdapter.call("setKeepScreenOn", { keepOn }, { timeoutMs: 10_000 });
  }
};

/** The app's one WakeLockManager, created on first use. */
export function screenWakeLock(): WakeLockManager {
  if (shared !== null) return shared;
  const manager = new WakeLockManager(
    browserWakeLockEnvironment(isNativeDeviceHost() ? nativeScreenWake : null)
  );
  manager.setEnabled(readKeepScreenAwake());
  subscribeKeepScreenAwake((enabled) => manager.setEnabled(enabled));
  shared = manager;
  return manager;
}

/**
 * Keeps the screen awake while `active` and the component is mounted, subject to the shared
 * conditions (setting on, signed in, Grogoni in the foreground). Safe to call from any number of
 * components at once: claims are counted, never duplicated as separate lock requests.
 */
export function useScreenWakeLock(feature: WakeLockFeature, active = true): void {
  useEffect(() => {
    if (!active) return undefined;
    return screenWakeLock().hold(feature);
  }, [feature, active]);
}

/**
 * Tells the manager whether a signed-in Grogoni session is open. Owned by the shell that knows
 * (GrogoniApplication); sign-out, session expiry and revocation drop it to false, which releases
 * the lock so the phone's normal screen timeout applies on the sign-in screen.
 */
export function useWakeLockAuthentication(authenticated: boolean): void {
  useEffect(() => {
    const manager = screenWakeLock();
    manager.setAuthenticated(authenticated);
    return () => manager.setAuthenticated(false);
  }, [authenticated]);
}

export function useWakeLockSnapshot(): WakeLockSnapshot {
  const manager = screenWakeLock();
  return useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
}

/**
 * A chat thread: people read and wait for replies without touching the screen. Human threads
 * claim "messaging"; agent threads, and any reply being sent or generated, "agent-conversation".
 */
export function useConversationWakeLock(open: boolean, human: boolean, replying: boolean): void {
  useScreenWakeLock("messaging", open && human);
  useScreenWakeLock("agent-conversation", (open && !human) || replying);
}
