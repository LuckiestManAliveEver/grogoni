import { readApiBaseUrl } from "../lib/api";

/** One cookie-authenticated, identifiers-only stream per account per tab, shared by inbox and
 * sync subscribers. It closes while hidden and reconnects with the journal cursor. */
interface Subscriber {
  changed: (hint?: { runtimeShopIds: string[] }) => void;
  health: (healthy: boolean) => void;
}
const channels = new Map<string, { listeners: Set<Subscriber>; stop: () => void }>();
export function subscribeAccountHints(
  accountId: string,
  changed: (hint?: { runtimeShopIds: string[] }) => void,
  health: (healthy: boolean) => void
): () => void {
  if (typeof EventSource === "undefined") {
    health(false);
    return () => undefined;
  }
  let channel = channels.get(accountId);
  if (!channel) {
    const listeners = new Set<Subscriber>();
    let source: EventSource | null = null;
    let cursor = "";
    let healthy = false;
    let reopenTimer: ReturnType<typeof setTimeout> | null = null;
    let reopenDelayMs = 2_000;
    const notifyHealth = (value: boolean) => {
      healthy = value;
      for (const listener of listeners) listener.health(value);
    };
    const close = () => {
      if (reopenTimer !== null) clearTimeout(reopenTimer);
      reopenTimer = null;
      source?.close();
      source = null;
      notifyHealth(false);
    };
    const open = () => {
      if (source || document.visibilityState === "hidden") return;
      source = new EventSource(
        `${readApiBaseUrl()}/v1/realtime/messages${cursor ? `?since=${encodeURIComponent(cursor)}` : ""}`,
        { withCredentials: true }
      );
      source.addEventListener("ready", (event) => {
        try {
          if (JSON.parse((event as MessageEvent<string>).data).accountId !== accountId) {
            close();
            return;
          }
        } catch {
          close();
          return;
        }
        // A reconnect resumes from the journal cursor (?since= / Last-Event-ID): the server's first
        // probe sends "changed" for anything missed while disconnected, so only a connection with
        // nothing to resume from catches up here. Catching up on every reconnect (the stream ends
        // every ~25 s) cost three requests per idle half minute (measured 2026-11-19). A tab
        // becoming visible still catches up through the visibility handler.
        const resumed = cursor !== "";
        cursor = (event as MessageEvent<string>).lastEventId || cursor;
        reopenDelayMs = 2_000;
        notifyHealth(true);
        if (!resumed) for (const listener of listeners) listener.changed();
      });
      source.addEventListener("changed", (event) => {
        try {
          const message = event as MessageEvent<string>;
          const data = JSON.parse(message.data) as { accountId?: string; runtimeShopIds?: unknown };
          if (data.accountId !== accountId) return;
          cursor = message.lastEventId;
          const runtimeShopIds = Array.isArray(data.runtimeShopIds)
            ? data.runtimeShopIds.filter((value): value is string => typeof value === "string")
            : [];
          for (const listener of listeners) listener.changed({ runtimeShopIds });
        } catch {
          /* Invalid hints never carry data into the inbox. */
        }
      });
      source.onerror = () => {
        notifyHealth(false);
        // EventSource reconnects by itself after a dropped connection, but a reconnect answered
        // with an error (a 503 on a cold start, a 429) closes it for good. Open a new one after a
        // growing delay, or the tab would stay on fallback polling until it is hidden and shown.
        if (source?.readyState !== EventSource.CLOSED) return;
        source = null;
        if (reopenTimer !== null || document.visibilityState === "hidden") return;
        reopenTimer = setTimeout(() => {
          reopenTimer = null;
          open();
        }, reopenDelayMs);
        reopenDelayMs = Math.min(reopenDelayMs * 2, 60_000);
      };
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") close();
      else {
        open();
        for (const listener of listeners) listener.changed();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    channel = {
      listeners,
      stop: () => {
        close();
        document.removeEventListener("visibilitychange", visibility);
      }
    };
    channels.set(accountId, channel);
    // Subscribe first, then open below.
    queueMicrotask(() => {
      open();
      for (const listener of listeners) listener.health(healthy);
    });
  }
  const subscriber = { changed, health };
  channel.listeners.add(subscriber);
  return () => {
    channel!.listeners.delete(subscriber);
    if (!channel!.listeners.size) {
      channel!.stop();
      channels.delete(accountId);
    }
  };
}
