/**
 * Holds off a page reload the app wants to make on its own (a service worker update) while
 * something must not be cut short, such as a voice call: reloading mid-call would drop the
 * microphone and the turn being spoken. The reload happens once the last hold is released.
 */
let holds = 0;
let pending: (() => void) | null = null;

/** Holds reloads until the returned function is called (idempotent). */
export function holdReload(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds === 0 && pending) {
      const reload = pending;
      pending = null;
      reload();
    }
  };
}

/** Reloads now, or as soon as nothing holds reloads. */
export function reloadWhenSafe(reload: () => void): void {
  if (holds === 0) reload();
  else pending = reload;
}
