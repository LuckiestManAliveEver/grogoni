import { messagingOutboxStorage } from "./outbox-storage";
import {
  flushMessagingOutbox as flushIndexedDbOutbox,
  rescueUnsavedOutbox
} from "./outbox-storage";
export { hydrateMessagingOutbox, messagingOutboxAdoptedEvent } from "./outbox-storage";
import { clearDeviceOnlyMessages } from "../chat-device-only-messages";

const messagingOutboxStoragePrefix = "grogoni.messaging-outbox.v2";
const legacyMessagingOutboxStorageKey = "grogoni.messaging-outbox.v1";
/** Dispatched on window after every outbox write, so the UI can show what is still waiting. */
export const messagingOutboxChangeEvent = "grogoni:messaging-outbox-change";

export interface MessagingOutboxEntry {
  accountId: string;
  clientMessageId: string;
  payload: Record<string, unknown>;
  /** Automatic resends tried so far (manual taps are not limited). */
  attempts?: number;
  retryKind?: "transport" | "agent-turn";
  /** Epoch ms before which no automatic resend runs. */
  nextAttemptAt?: number;
  /** The page (tab load) that queued it; while that page is open its sends are its own. */
  queuedBy?: string;
  /** Epoch ms it was queued. */
  queuedAt?: number;
}

/**
 * Automatic resends per message, and the wait before each: 15 s, 1 min, 4 min. A message to an
 * agent reruns a model turn on every resend, so they stop after this; the resend control in the
 * thread header still sends on a tap. Stored with the entry, so every open tab honors it.
 */
export const outboxAutomaticAttempts = 3;
export function outboxBackoffMs(attempts: number): number {
  return 15_000 * 4 ** attempts;
}

/** Whether an automatic resend may run for this entry now. */
export function outboxEntryDue(entry: MessagingOutboxEntry, now = Date.now()): boolean {
  const agent = entry.retryKind !== "transport";
  return (
    (!agent || (entry.attempts ?? 0) < outboxAutomaticAttempts) && (entry.nextAttemptAt ?? 0) <= now
  );
}

/** Records a failed resend: one more attempt, and the wait before the next. */
export function recordMessagingOutboxAttempt(
  accountId: string,
  clientMessageId: string,
  now = Date.now(),
  storage: MessagingOutboxStorage = messagingOutboxStorage()
): MessagingOutboxEntry | null {
  const entry = readMessagingOutbox(accountId, storage).find(
    (candidate) => candidate.clientMessageId === clientMessageId
  );
  if (entry === undefined) return null;
  const attempts = (entry.attempts ?? 0) + 1;
  const agent = entry.retryKind !== "transport";
  const wait = agent
    ? outboxBackoffMs(attempts)
    : Math.min(60_000, 1000 * 2 ** Math.min(attempts, 6)) * (0.8 + Math.random() * 0.4);
  const updated = { ...entry, attempts, nextAttemptAt: now + Math.round(wait) };
  mutateOutbox(accountId, storage, {
    kind: "attempt",
    clientMessageId,
    attempts,
    nextAttemptAt: updated.nextAttemptAt
  });
  return updated;
}

export interface MessagingOutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export function readMessagingOutbox(
  accountId: string,
  storage: MessagingOutboxStorage = messagingOutboxStorage()
): MessagingOutboxEntry[] {
  discardUnsafeLegacyOutbox(storage);
  return applyOutboxOperations(
    readStoredOutbox(accountId, storage),
    pendingOutbox(storage, accountId)?.operations ?? []
  );
}

let countMemo: { key: string; raw: string | null; count: number } | null = null;

/**
 * How many messages wait in this account's outbox (in one conversation, when given), for
 * rendering: never writes (unlike
 * readMessagingOutbox, which discards the legacy key), never throws (blocked storage reads as 0),
 * and parses only when the stored value changed. Counts this tab's writes that are still waiting
 * for the outbox lock too.
 */
export function countMessagingOutbox(
  accountId: string,
  conversationId?: string | null,
  storage: Pick<MessagingOutboxStorage, "getItem"> = messagingOutboxStorage()
): number {
  try {
    const operations = pendingOutbox(storage, accountId)?.operations ?? [];
    if (hasJournalStorage(storage))
      return applyOutboxOperations(readStoredOutbox(accountId, storage), operations).filter(
        (entry) => conversationId === undefined || entry.payload.conversationId === conversationId
      ).length;
    const key = `${storageKey(accountId)}#${conversationId === undefined ? "*" : conversationId}`;
    const raw = storage.getItem(storageKey(accountId));
    if (
      operations.length === 0 &&
      countMemo !== null &&
      countMemo.key === key &&
      countMemo.raw === raw
    )
      return countMemo.count;
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown);
    const stored = Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is MessagingOutboxEntry =>
            typeof entry === "object" &&
            entry !== null &&
            (entry as { accountId?: unknown }).accountId === accountId
        )
      : [];
    const count = applyOutboxOperations(stored, operations).filter(
      (entry) =>
        conversationId === undefined ||
        (entry.payload as { conversationId?: unknown } | undefined)?.conversationId ===
          conversationId
    ).length;
    if (operations.length === 0) countMemo = { key, raw, count };
    return count;
  } catch {
    return 0;
  }
}

/**
 * Field names that hold credentials. The outbox persists a request body on the device (IndexedDB,
 * readable by anything with access to the browser profile) and authentication travels in the
 * HttpOnly session cookie, so none of these belongs in a queued message. Same set as the client
 * log denylist (chat-message-plumbing.ts), matched case-insensitively at any depth.
 */
const outboxCredentialFields = new Set(
  [
    "sessionId",
    "sessionToken",
    "accessToken",
    "refreshToken",
    "authorization",
    "cookie",
    "password",
    "pin",
    "passkey",
    "secret",
    "token",
    "apiKey"
  ].map((key) => key.toLowerCase())
);

/** A copy of a request body with every credential field removed, at any depth. */
export function outboxStoredPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !outboxCredentialFields.has(key.toLowerCase()))
        .map(([key, nested]) => [key, strip(nested)])
    );
  };
  return strip(payload) as Record<string, unknown>;
}

/** Messages this page put in the outbox (page memory): the rest were left by an earlier page. */
const queuedOnThisPage = new Set<string>();

/**
 * This page's id, and a Web Lock held for as long as the page is open, so another tab can tell a
 * live tab's waiting messages (its sends may be in flight, with their own backoff) from ones a
 * closed or reloaded page left. Without Web Locks every other page's message counts as left, as
 * before; the server dedupes a double send by clientMessageId.
 */
export const outboxPageId =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `page-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const pageLockPrefix = "grogoni-outbox-page:";
interface PageLockManager {
  request(name: string, callback: () => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: Array<{ name?: string }> }>;
}
function pageLocks(): PageLockManager | null {
  const locks = (globalThis as { navigator?: { locks?: Partial<PageLockManager> } }).navigator
    ?.locks;
  return typeof locks?.request === "function" && typeof locks.query === "function"
    ? (locks as PageLockManager)
    : null;
}
let releasePageLock: (() => void) | null = null;
function holdPageLock() {
  const locks = pageLocks();
  if (locks === null || releasePageLock !== null) return;
  const held = new Promise<void>((resolve) => {
    releasePageLock = resolve;
  });
  void locks.request(`${pageLockPrefix}${outboxPageId}`, () => held).catch(() => undefined);
}
holdPageLock();
// A held Web Lock keeps a page out of the back/forward cache: let go when the page is hidden for
// navigation, take it again if the page comes back from the cache.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", () => {
    releasePageLock?.();
    releasePageLock = null;
  });
  window.addEventListener("pageshow", () => holdPageLock());
}
/**
 * A live tab's message counts as left anyway once it is this far past due: that tab is not
 * sending it (it switched account, or is frozen). Longer than any automatic backoff (4 min).
 */
export const liveTabGraceMs = 5 * 60_000;

/** Pages open right now, refreshed before each page-load pass; null without Web Locks. */
let livePages: ReadonlySet<string> | null = null;

/** Whether another open page (tab) holds `pageId`, as of the last refreshLiveOutboxPages. */
export function outboxPageIsLive(pageId: string): boolean {
  return pageId !== outboxPageId && livePages?.has(pageId) === true;
}

/** Whether open pages can be told apart at all (false without Web Locks). */
export function outboxLivePagesKnown(): boolean {
  return livePages !== null;
}
export async function refreshLiveOutboxPages(): Promise<void> {
  const locks = pageLocks();
  if (locks === null) return;
  try {
    const { held = [] } = await locks.query();
    livePages = new Set(
      held
        .map((lock) => lock.name ?? "")
        .filter((name) => name.startsWith(pageLockPrefix))
        .map((name) => name.slice(pageLockPrefix.length))
    );
  } catch {
    livePages = null;
  }
}

export function queueMessagingOutbox(
  entry: MessagingOutboxEntry,
  storage: MessagingOutboxStorage = messagingOutboxStorage()
): void {
  queuedOnThisPage.add(entry.clientMessageId);
  mutateOutbox(entry.accountId, storage, {
    kind: "put",
    entry: {
      ...entry,
      queuedBy: outboxPageId,
      queuedAt: entry.queuedAt ?? Date.now(),
      payload: outboxStoredPayload(entry.payload)
    }
  });
}

/**
 * Whether an earlier page (closed or reloaded, maybe mid-send) left this message waiting. Not one
 * this page queued, and not one another open tab queued (refreshLiveOutboxPages): that tab sends
 * it on its own backoff.
 */
export function leftByEarlierPage(entry: MessagingOutboxEntry, now = Date.now()): boolean {
  if (queuedOnThisPage.has(entry.clientMessageId)) return false;
  const ownedByLiveTab =
    entry.queuedBy !== undefined &&
    entry.queuedBy !== outboxPageId &&
    livePages?.has(entry.queuedBy) === true;
  if (!ownedByLiveTab) return true;
  const due = Math.max(entry.queuedAt ?? 0, entry.nextAttemptAt ?? 0);
  return due > 0 && now - due > liveTabGraceMs;
}

export function removeMessagingOutboxEntry(
  accountId: string,
  clientMessageId: string,
  storage: MessagingOutboxStorage = messagingOutboxStorage()
): void {
  mutateOutbox(accountId, storage, { kind: "remove", clientMessageId });
}

export function clearMessagingOutbox(
  accountId: string,
  storage: MessagingOutboxStorage = messagingOutboxStorage()
): void {
  // The thread copies of queued messages go with the queue.
  clearDeviceOnlyMessages(accountId, storage);
  mutateOutbox(accountId, storage, { kind: "clear" });
}

/**
 * Cross-tab writes. Every tab of an account reads, changes and writes back the same stored list,
 * so two tabs writing at once used to drop one tab's change (a queued message vanished). Each
 * change is now recorded as an operation and applied to the freshest stored list under the Web
 * Lock `grogoni-outbox-write:<account>`, one tab at a time. The callers stay synchronous: this
 * tab's own reads (readMessagingOutbox, countMessagingOutbox) include its operations that still
 * wait for the lock, and the change event fires at once. The lock callback is synchronous and
 * requests nothing else, so it cannot deadlock and is released even when the write throws; it is
 * a different lock from the resend pass (`grogoni-outbox-resend:<account>`), which holds its lock
 * across network calls and itself writes here. Other tabs learn of a write from the "storage"
 * event.
 *
 * A write that fails (storage full or blocked) stays in this tab, which keeps reading it, and is
 * tried again on its own after 1 s, 2 s, 4 s and so on up to 30 s, and by every later change. Each
 * failure fires `messagingOutboxSaveFailedEvent`, which the chat shows
 * (messaging/useMessagingOutboxSaveFailure.ts), since the caller no longer gets the error thrown at it.
 *
 * Browser Storage uses an append-only operation journal: each mutation has its own key, so
 * independent tabs cannot overwrite each other's queued messages, even without Web Locks or
 * during pagehide. Minimal injected storage adapters without key enumeration still use the
 * locked list format. Journal compaction must never use an unlocked read-modify-write.
 */
export const messagingOutboxSaveFailedEvent = "grogoni:messaging-outbox-save-failed";
export const messagingOutboxSaveFailureMessage =
  "A waiting message could not be saved on this device. Grogoni keeps it open here and keeps trying; free some storage if this continues.";
export interface MessagingOutboxSaveFailure {
  accountId: string;
  message: string;
}
const outboxRetryMaxMs = 30_000;

type OutboxOperation =
  | { kind: "put"; entry: MessagingOutboxEntry }
  | { kind: "remove"; clientMessageId: string }
  | { kind: "attempt"; clientMessageId: string; attempts: number; nextAttemptAt: number }
  | { kind: "clear" };

interface PendingOutbox {
  accountId: string;
  storage: MessagingOutboxStorage;
  operations: OutboxOperation[];
  /** A lock request is out and has not run yet; it writes every operation queued until it runs. */
  waiting: boolean;
  /** Settles when the latest lock request has run (or failed). */
  flush: Promise<void>;
  /** Failed writes in a row, for the retry delay. */
  failures: number;
  retry: ReturnType<typeof setTimeout> | null;
}

interface OutboxLockManager {
  request(name: string, callback: () => void): Promise<unknown>;
}

const pendingByStorage = new WeakMap<object, Map<string, PendingOutbox>>();
const pendingWrites = new Set<PendingOutbox>();

export function messagingOutboxLockName(accountId: string): string {
  return `grogoni-outbox-write:${accountId}`;
}

/** Resolves once every outbox write this tab has made is stored (tests, and before unload). */
export async function settleMessagingOutbox(): Promise<void> {
  while ([...pendingWrites].some((pending) => pending.waiting))
    await Promise.all([...pendingWrites].map((pending) => pending.flush));
}

function outboxLocks(): OutboxLockManager | null {
  const locks = (globalThis as { navigator?: { locks?: OutboxLockManager } }).navigator?.locks;
  return typeof locks?.request === "function" ? locks : null;
}

function pendingOutbox(storage: object, accountId: string): PendingOutbox | undefined {
  return pendingByStorage.get(storage)?.get(accountId);
}

function mutateOutbox(
  accountId: string,
  storage: MessagingOutboxStorage,
  operation: OutboxOperation
): void {
  // Every write drops the unsafe pre-account outbox, as reading it does.
  discardUnsafeLegacyOutbox(storage);
  const locks = outboxLocks();
  if (locks === null) {
    writeOutbox(accountId, storage, [operation]);
    announceOutboxChange();
    return;
  }
  let byAccount = pendingByStorage.get(storage);
  if (byAccount === undefined) pendingByStorage.set(storage, (byAccount = new Map()));
  let pending = byAccount.get(accountId);
  if (pending === undefined) {
    pending = {
      accountId,
      storage,
      operations: [],
      waiting: false,
      flush: Promise.resolve(),
      failures: 0,
      retry: null
    };
    byAccount.set(accountId, pending);
    pendingWrites.add(pending);
  }
  pending.operations.push(operation);
  announceOutboxChange();
  scheduleOutboxFlush(pending, locks);
}

function scheduleOutboxFlush(pending: PendingOutbox, locks: OutboxLockManager): void {
  if (pending.waiting) return;
  pending.waiting = true;
  pending.flush = locks
    .request(messagingOutboxLockName(pending.accountId), () => {
      // Cleared first: a change made after this point needs (and gets) its own lock request.
      pending.waiting = false;
      flushPendingOutbox(pending);
    })
    .then(
      () => {
        pending.failures = 0;
      },
      (error: unknown) => {
        pending.waiting = false;
        pending.failures += 1;
        // Kept in this tab's operations (it still reads them) and tried again below.
        console.warn("Could not save the messaging outbox.", error);
        announceOutboxSaveFailure(pending.accountId, error);
        retryOutboxFlush(pending, locks);
      }
    );
}

function retryOutboxFlush(pending: PendingOutbox, locks: OutboxLockManager): void {
  if (pending.retry !== null || typeof setTimeout !== "function") return;
  const delay = Math.min(outboxRetryMaxMs, 1_000 * 2 ** (pending.failures - 1));
  pending.retry = setTimeout(() => {
    pending.retry = null;
    if (pending.operations.length > 0) scheduleOutboxFlush(pending, locks);
  }, delay);
}

function announceOutboxSaveFailure(accountId: string, error: unknown): void {
  if (typeof window === "undefined" || typeof CustomEvent !== "function") return;
  window.dispatchEvent(
    new CustomEvent<MessagingOutboxSaveFailure>(messagingOutboxSaveFailedEvent, {
      detail: { accountId, message: error instanceof Error ? error.message : String(error) }
    })
  );
}

function flushPendingOutbox(pending: PendingOutbox): void {
  const operations = pending.operations.splice(0);
  if (operations.length === 0) return;
  try {
    writeOutbox(pending.accountId, pending.storage, operations);
  } catch (error) {
    pending.operations.unshift(...operations);
    throw error;
  }
}

/** One synchronous read-modify-write of the stored list. */
function writeOutbox(
  accountId: string,
  storage: MessagingOutboxStorage,
  operations: OutboxOperation[]
): void {
  if (hasJournalStorage(storage)) {
    for (const operation of operations) {
      const prefix = journalPrefix(accountId);
      // Lamport ordering preserves this write's relationship to all observed earlier writes.
      const clock = journalRecords(accountId, storage).reduce(
        (latest, row) => Math.max(latest, row.clock + 1),
        Date.now()
      );
      const id = globalThis.crypto.randomUUID();
      storage.setItem(`${prefix}${id}`, JSON.stringify({ clock, id, operation }));
      if (operation.kind === "remove" || operation.kind === "clear") {
        // Keep ordering metadata, but never retain sent/deleted message content in the journal.
        for (const row of journalRecords(accountId, storage)) {
          if (
            row.clock > clock ||
            (row.clock === clock && row.id.localeCompare(id) >= 0) ||
            row.operation.kind !== "put"
          )
            continue;
          if (
            operation.kind === "remove" &&
            row.operation.entry.clientMessageId !== operation.clientMessageId
          )
            continue;
          storage.setItem(
            `${prefix}${row.id}`,
            JSON.stringify({
              ...row,
              operation: { kind: "put", entry: { ...row.operation.entry, payload: {} } }
            })
          );
        }
        const legacy = readLegacyOutbox(accountId, storage).filter(
          (entry) =>
            operation.kind === "remove" && entry.clientMessageId !== operation.clientMessageId
        );
        storage.setItem(storageKey(accountId), JSON.stringify(legacy));
      }
    }
    return;
  }
  const cleared = operations.some((operation) => operation.kind === "clear");
  const entries = applyOutboxOperations(readStoredOutbox(accountId, storage), operations);
  if (cleared && entries.length === 0) storage.removeItem(storageKey(accountId));
  else storage.setItem(storageKey(accountId), JSON.stringify(entries));
}

function applyOutboxOperations(
  stored: MessagingOutboxEntry[],
  operations: readonly OutboxOperation[]
): MessagingOutboxEntry[] {
  let entries = stored;
  for (const operation of operations) {
    if (operation.kind === "clear") entries = [];
    else if (operation.kind === "put")
      entries = [
        ...entries.filter(
          (candidate) => candidate.clientMessageId !== operation.entry.clientMessageId
        ),
        operation.entry
      ];
    else if (operation.kind === "remove")
      entries = entries.filter(
        (candidate) => candidate.clientMessageId !== operation.clientMessageId
      );
    else
      entries = entries.map((candidate) =>
        candidate.clientMessageId === operation.clientMessageId &&
        operation.attempts > (candidate.attempts ?? 0)
          ? { ...candidate, attempts: operation.attempts, nextAttemptAt: operation.nextAttemptAt }
          : candidate
      );
  }
  return entries;
}

function readStoredOutbox(
  accountId: string,
  storage: Pick<MessagingOutboxStorage, "getItem">
): MessagingOutboxEntry[] {
  const entries = readLegacyOutbox(accountId, storage);
  return hasJournalStorage(storage)
    ? applyOutboxOperations(
        entries,
        journalRecords(accountId, storage).map((row) => row.operation)
      )
    : entries;
}

function readLegacyOutbox(
  accountId: string,
  storage: Pick<MessagingOutboxStorage, "getItem">
): MessagingOutboxEntry[] {
  try {
    const stored = JSON.parse(storage.getItem(storageKey(accountId)) ?? "[]") as unknown;
    const entries = (Array.isArray(stored) ? stored : []).filter(
      (entry): entry is MessagingOutboxEntry =>
        typeof entry === "object" &&
        entry !== null &&
        (entry as { accountId?: unknown }).accountId === accountId &&
        typeof (entry as { clientMessageId?: unknown }).clientMessageId === "string" &&
        typeof (entry as { payload?: unknown }).payload === "object" &&
        (entry as { payload?: unknown }).payload !== null &&
        !Array.isArray((entry as { payload?: unknown }).payload)
    );
    return entries;
  } catch {
    return [];
  }
}

type JournalStorage = MessagingOutboxStorage & {
  readonly length: number;
  key(index: number): string | null;
};
function hasJournalStorage(storage: object): storage is JournalStorage {
  return (
    typeof (storage as MessagingOutboxStorage).key === "function" &&
    typeof (storage as MessagingOutboxStorage).length === "number"
  );
}
function journalPrefix(accountId: string): string {
  return `grogoni.messaging-outbox.journal.v1:${encodeURIComponent(accountId)}:`;
}
function journalRecords(
  accountId: string,
  storage: JournalStorage
): { clock: number; id: string; operation: OutboxOperation }[] {
  const prefix = journalPrefix(accountId);
  const records: { clock: number; id: string; operation: OutboxOperation }[] = [];
  const length = storage.length;
  for (let index = 0; index < length; index += 1) {
    const key = storage.key(index);
    if (key === null || !key.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (raw === null) continue;
    const row = JSON.parse(raw) as { clock: number; id: string; operation: OutboxOperation };
    if (
      !Number.isSafeInteger(row.clock) ||
      typeof row.id !== "string" ||
      !["put", "remove", "attempt", "clear"].includes(row.operation?.kind)
    )
      throw new Error("Invalid messaging outbox journal entry.");
    records.push(row);
  }
  return records.sort((a, b) => a.clock - b.clock || a.id.localeCompare(b.id));
}

// A tab that closes while a write still waits for the lock writes it at once (without the lock)
// rather than losing it.
if (typeof window !== "undefined" && typeof window.addEventListener === "function")
  window.addEventListener("pagehide", () => {
    for (const pending of pendingWrites) {
      try {
        flushPendingOutbox(pending);
      } catch {
        /* Storage blocked or full: nothing more can be done while the page goes away. */
      }
    }
    // Then what the device database has not committed, including the writes just above.
    rescueUnsavedOutbox();
  });

function announceOutboxChange(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(messagingOutboxChangeEvent));
}

function storageKey(accountId: string): string {
  return `${messagingOutboxStoragePrefix}:${accountId}`;
}

function discardUnsafeLegacyOutbox(storage: MessagingOutboxStorage): void {
  if (storage.getItem(legacyMessagingOutboxStorageKey) !== null) {
    storage.removeItem(legacyMessagingOutboxStorageKey);
  }
}

/** Wait for the cross-tab journal lock and the IndexedDB commit before submitting a message. */
export async function flushMessagingOutbox(): Promise<void> {
  await Promise.all([...pendingWrites].map((pending) => pending.flush));
  if ([...pendingWrites].some((pending) => pending.operations.length > 0))
    throw new Error("A waiting message has not been saved on this device yet.");
  await flushIndexedDbOutbox();
}
