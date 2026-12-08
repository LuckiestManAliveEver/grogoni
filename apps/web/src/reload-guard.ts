/**
 * Holds off a page reload the app wants to make on its own (a service worker update, the person's
 * Refresh on the update notice, or deployment recovery after a stale chunk) while something must
 * not be cut short, such as a voice call: reloading mid-call would drop the microphone and the
 * turn being spoken. The reload happens once the last hold is released.
 *
 * Every reload made through here saves drafts first (registerPreReloadFlush hooks), at the moment
 * it actually reloads. Several reloads can queue behind one call (a new service worker takes over,
 * a Refresh tapped, a stale chunk). They all lead to the same place, a fresh load of the deployed
 * build, so only one runs: the newest. A queued reload may decline when its moment comes (by
 * returning false: say the device went offline during the call and that reload has nothing to
 * reach). The one queued before it then gets its turn, so a decline never swallows a reload
 * another part of the app still needs.
 */

/** A reload to run when it is safe. Returning false declines it; the previous one queued runs. */
export type SafeReload = () => void | false;

/** Registered by whichever part of the app owns recoverable client state (draft text, active
 * conversation, navigation target) so it can flush that state to durable storage the instant
 * before an app-initiated reload fires - never blocking the reload on a flush failure. */
const preReloadFlushHooks = new Set<() => void>();

export function registerPreReloadFlush(hook: () => void): () => void {
  preReloadFlushHooks.add(hook);
  return () => {
    preReloadFlushHooks.delete(hook);
  };
}

/** Saves recoverable client state before any app-initiated reload (recovery or update). */
export function runPreReloadFlushes(): void {
  for (const hook of preReloadFlushHooks) {
    try {
      hook();
    } catch (error) {
      console.warn("[Grogoni] A pre-reload state flush failed; continuing the reload.", error);
    }
  }
}

let holds = 0;

interface QueuedReload {
  reload: SafeReload;
  superseded?: () => void;
}

/** Oldest first. */
let pending: QueuedReload[] = [];
const holdListeners = new Set<(held: boolean) => void>();
const settledListeners = new Set<(reloaded: boolean) => void>();

/** Changes waiting to be heard, oldest first. */
const unheard: boolean[] = [];
let notifying = false;
const maxDrainPasses = 8;
/** True while queued reloads run: one asked for meanwhile joins the queue instead of running. */
let draining = false;

/**
 * Tells every listener, in order, then runs the queue if nothing holds reloads by the end. A
 * listener may hold, release, or ask for a reload as it hears a change. That never interrupts the
 * round: its change is heard by every listener after the round, a reload it asks for joins the
 * queue, and only the outermost round runs the queue, once, so the page never reloads under a
 * hold, twice, or before every listener has heard that reloads are free.
 */
function notifyHoldChange(held: boolean): void {
  unheard.push(held);
  if (notifying) return;
  notifying = true;
  try {
    for (let next = unheard.shift(); next !== undefined; next = unheard.shift()) {
      for (const listener of holdListeners) {
        try {
          listener(next);
        } catch (error) {
          console.warn("[Grogoni] A reload hold listener failed.", error);
        }
      }
    }
  } finally {
    notifying = false;
  }
  if (holds > 0 || pending.length === 0 || draining) return;
  const queue = pending;
  pending = [];
  const reloaded = flushThenReload(queue);
  if (holds > 0 && !reloaded) return; // A reload took a hold: the rest waits for it.
  for (const listener of settledListeners) {
    try {
      listener(reloaded);
    } catch (error) {
      console.warn("[Grogoni] A reload settled listener failed.", error);
    }
  }
}

/**
 * Saves drafts, then runs the newest reload; if it declines (or throws), the one before it. The
 * reload that goes ahead only schedules navigation: the page stays for the rest of this task, so
 * the reloads not run can still record, through `superseded`, what they would have saved for the
 * next load (such as which panel to reopen).
 *
 * A reload may itself hold reloads or ask for another. If it holds and declines, the ones before
 * it wait for that hold instead of running under it. One it asks for joins the queue: it is noted
 * as superseded if a reload goes ahead, and otherwise tried after the rest declined.
 */
function flushThenReload(initial: QueuedReload[]): boolean {
  draining = true;
  try {
    runPreReloadFlushes();
    let queue = initial;
    // Each pass tries the reloads asked for during the one before. A reload that asks for itself
    // and declines would otherwise spin here forever and freeze the tab.
    for (let pass = 0; queue.length > 0; pass += 1) {
      if (pass === maxDrainPasses) {
        console.warn("[Grogoni] Queued reloads kept asking for more reloads; stopping.");
        return false;
      }
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (holds > 0) {
          pending = [...queue.slice(0, index + 1), ...pending];
          return false;
        }
        let reloaded = false;
        try {
          reloaded = queue[index]?.reload() !== false;
        } catch (error) {
          // A reload that failed must not end the call's cleanup (this runs inside it) or skip
          // the reloads queued before it.
          console.warn("[Grogoni] A queued reload failed; trying the one before it.", error);
        }
        if (!reloaded) continue;
        const notRun = [...queue.slice(0, index), ...pending];
        pending = [];
        for (const other of notRun) {
          try {
            other.superseded?.();
          } catch (error) {
            console.warn("[Grogoni] A superseded reload's note failed.", error);
          }
        }
        return true;
      }
      if (holds > 0) return false;
      queue = pending;
      pending = [];
    }
    return false;
  } finally {
    draining = false;
  }
}

/** Holds reloads until the returned function is called (idempotent). */
export function holdReload(): () => void {
  holds += 1;
  if (holds === 1) notifyHoldChange(true);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds > 0) return;
    // The queue runs after every listener has heard this (see notifyHoldChange).
    notifyHoldChange(false);
  };
}

/**
 * Reloads now, or as soon as nothing holds reloads. Drafts are saved just before either.
 * `superseded` runs instead of `reload` when a newer queued reload goes ahead in its place.
 */
export function reloadWhenSafe(reload: SafeReload, superseded?: () => void): void {
  const entry: QueuedReload = superseded ? { reload, superseded } : { reload };
  if (holds === 0 && !notifying && !draining) flushThenReload([entry]);
  else pending.push(entry);
}

/** True while something (a voice call) holds reloads; an update then waits for it to end. */
export function isReloadHeld(): boolean {
  return holds > 0;
}

/** True while a reload is queued behind a hold, so the page is going to reload when it ends. */
export function hasQueuedReload(): boolean {
  return pending.length > 0;
}

/**
 * Calls `listener(reloaded)` each time the reloads queued behind a hold have run: true when one
 * went ahead (the page is navigating away), false when every one declined (the page stays).
 */
export function onQueuedReloadSettled(listener: (reloaded: boolean) => void): () => void {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
}

/** Calls `listener(held)` when reloads become held or free again. Returns an unsubscribe. */
export function onReloadHoldChange(listener: (held: boolean) => void): () => void {
  holdListeners.add(listener);
  return () => {
    holdListeners.delete(listener);
  };
}
