/**
 * Settings → Display → "One-canvas home" (docs/frontend/frontend.md, "Seller canvas").
 *
 * When on, a shop owner's seller side is a single conversation canvas: no bottom bar, no top bar,
 * no Today inbox; only the composer is fixed and everything else is built into the conversation.
 * Saved on this device only, like the theme. On by default; turning it off brings back the
 * Leo · Kazi · Duka · Mimi bar while the canvas is being proven.
 */
export const sellerCanvasStorageKey = "grogoni.seller-canvas";
export const defaultSellerCanvas = true;

type Listener = (enabled: boolean) => void;
const listeners = new Set<Listener>();

export function readSellerCanvas(storage: Pick<Storage, "getItem"> | null = safeStorage()) {
  try {
    const stored = storage?.getItem(sellerCanvasStorageKey);
    if (stored === "off") return false;
    if (stored === "on") return true;
    return defaultSellerCanvas;
  } catch {
    return defaultSellerCanvas;
  }
}

export function saveSellerCanvas(enabled: boolean): void {
  try {
    safeStorage()?.setItem(sellerCanvasStorageKey, enabled ? "on" : "off");
  } catch {
    // Private mode or storage full: the choice still applies to this page until it reloads.
  }
  notify(enabled);
}

/** Calls `listener` when the preference changes here or in another tab. Returns an unsubscribe. */
export function subscribeSellerCanvas(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === sellerCanvasStorageKey || event.key === null) listener(readSellerCanvas());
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
