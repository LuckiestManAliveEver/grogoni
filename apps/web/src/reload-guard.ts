/**
 * Holds off a page reload the app wants to make on its own (a service worker update, or the
 * person's Refresh on the update notice) while something must not be cut short, such as a voice
 * call: reloading mid-call would drop the microphone and the turn being spoken. The reload happens
 * once the last hold is released.
 *
 * Every reload made through here saves drafts first (registerPreReloadFlush hooks), at the moment
 * it actually reloads. When two reloads queue behind a call (a new service worker takes over, and
 * a Refresh tapped just as the call started), the last replaces the first, and drafts are saved
 * whichever one runs.
 */
import { runPreReloadFlushes } from "./lazy-module-recovery";

let holds = 0;
let pending: (() => void) | null = null;
const holdListeners = new Set<(held: boolean) => void>();

function notifyHoldChange(): void {
  for (const listener of holdListeners) listener(holds > 0);
}

function flushThenReload(reload: () => void): void {
  runPreReloadFlushes();
  reload();
}

/** Holds reloads until the returned function is called (idempotent). */
export function holdReload(): () => void {
  holds += 1;
  if (holds === 1) notifyHoldChange();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds > 0) return;
    notifyHoldChange();
    if (pending) {
      const reload = pending;
      pending = null;
      flushThenReload(reload);
    }
  };
}

/** Reloads now, or as soon as nothing holds reloads. Drafts are saved just before either. */
export function reloadWhenSafe(reload: () => void): void {
  if (holds === 0) flushThenReload(reload);
  else pending = reload;
}

/** True while something (a voice call) holds reloads; an update then waits for it to end. */
export function isReloadHeld(): boolean {
  return holds > 0;
}

/** Calls `listener(held)` when reloads become held or free again. Returns an unsubscribe. */
export function onReloadHoldChange(listener: (held: boolean) => void): () => void {
  holdListeners.add(listener);
  return () => {
    holdListeners.delete(listener);
  };
}
