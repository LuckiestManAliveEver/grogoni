/**
 * Settings → Display → "Keep screen awake while using Grogoni" (docs/frontend/screen-wake-lock.md).
 * Saved on this device only, like the theme. On by default. Turning it off releases any screen
 * wake lock at once; it never changes the phone's own screen-timeout setting.
 */
export const screenWakeStorageKey = "grogoni.keep-screen-awake";
export const defaultKeepScreenAwake = true;

type Listener = (enabled: boolean) => void;
const listeners = new Set<Listener>();

export function readKeepScreenAwake(storage: Pick<Storage, "getItem"> | null = safeStorage()) {
  try {
    const stored = storage?.getItem(screenWakeStorageKey);
    if (stored === "off") return false;
    if (stored === "on") return true;
    return defaultKeepScreenAwake;
  } catch {
    return defaultKeepScreenAwake;
  }
}

export function saveKeepScreenAwake(enabled: boolean): void {
  try {
    safeStorage()?.setItem(screenWakeStorageKey, enabled ? "on" : "off");
  } catch {
    // Private mode or storage full: the choice still applies to this page until it reloads.
  }
  notify(enabled);
}

/** Calls `listener` when the preference changes here or in another tab. Returns an unsubscribe. */
export function subscribeKeepScreenAwake(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === screenWakeStorageKey || event.key === null) listener(readKeepScreenAwake());
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function notify(enabled: boolean) {
  for (const listener of [...listeners]) listener(enabled);
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
