import { liveTabGraceMs, outboxLivePagesKnown, outboxPageId, outboxPageIsLive } from "./outbox";
import {
  read,
  storage,
  write,
  type PreparingSend,
  type PreparingSendStorage
} from "./preparing-sends";

/** Older than this, a left send is dropped rather than sent: the moment has passed. */
export const preparingSendMaxAgeMs = 24 * 60 * 60_000;
/** Without Web Locks, how long a send may take to reach its first side effect in another tab. */
export const unknownPagesGraceMs = 30_000;
/**
 * Takes (removes and returns) the sends an earlier page left in `conversationId`. A send of this
 * page, or of another tab that is still open, is not taken: that page is still deciding. Records
 * past preparingSendMaxAgeMs are dropped.
 */
export function takeLeftPreparingSends(
  accountId: string,
  conversationId: string,
  store: PreparingSendStorage | null = storage(),
  now = Date.now()
): PreparingSend[] {
  const sends = read(accountId, store);
  const fresh = sends.filter((item) => now - item.createdAt < preparingSendMaxAgeMs);
  const left = fresh.filter(
    (item) =>
      item.conversationId === conversationId &&
      item.pageId !== outboxPageId &&
      // Without Web Locks another open tab still preparing it looks closed: give it time.
      (outboxLivePagesKnown()
        ? !outboxPageIsLive(item.pageId) || now - item.createdAt > liveTabGraceMs
        : now - item.createdAt > unknownPagesGraceMs)
  );
  if (left.length > 0 || fresh.length !== sends.length)
    write(
      accountId,
      fresh.filter((item) => !left.includes(item)),
      store
    );
  return left.sort((a, b) => a.createdAt - b.createdAt);
}
