import { outboxPageId } from "./outbox";

/**
 * Sends between their bubble and their first side effect.
 *
 * A message's bubble shows as soon as it is sent, but the send then awaits several reads (the
 * session, the conversation, the agent's runtime session) before it decides how to deliver the
 * message and writes it to the outbox. A page closed or reloaded in that gap used to lose the
 * message: nothing had reached the server and nothing was queued.
 *
 * Each such send is written here when its bubble shows and removed right before its first side
 * effect (the outbox takes over, or a direct post starts) or when it settles. So a record left by
 * an earlier page always means nothing reached the server, and the next page that opens its
 * conversation sends it again through the normal pipeline, which re-decides how to deliver it.
 * Only plain text is kept (no attachments, no voice-call turns), never in another account. Taking
 * what an earlier page left is in preparing-sends-take.ts, loaded only when a chat opens.
 */
export interface PreparingSend {
  clientMessageId: string;
  conversationId: string;
  text: string;
  preferredProvider?: string;
  emailSubject?: string;
  emailInvoiceId?: string;
  pageId: string;
  createdAt: number;
}

export interface PreparingSendStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const key = (accountId: string) => `grogoni.preparing-sends.v1:${accountId}`;

export function storage(): PreparingSendStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function read(accountId: string, store: PreparingSendStorage | null): PreparingSend[] {
  if (store === null) return [];
  try {
    const parsed = JSON.parse(store.getItem(key(accountId)) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is PreparingSend =>
            typeof item?.clientMessageId === "string" &&
            typeof item.conversationId === "string" &&
            typeof item.text === "string" &&
            typeof item.pageId === "string" &&
            typeof item.createdAt === "number"
        )
      : [];
  } catch {
    return [];
  }
}

export function write(
  accountId: string,
  sends: PreparingSend[],
  store: PreparingSendStorage | null
) {
  if (store === null) return;
  try {
    if (sends.length === 0) store.removeItem(key(accountId));
    else store.setItem(key(accountId), JSON.stringify(sends));
  } catch {
    // Full or blocked storage: this page still sends it; only the reload safety net is lost.
  }
}

export function notePreparingSend(
  accountId: string,
  send: Omit<PreparingSend, "pageId" | "createdAt">,
  store: PreparingSendStorage | null = storage(),
  now = Date.now()
): void {
  const others = read(accountId, store).filter(
    (item) => item.clientMessageId !== send.clientMessageId
  );
  write(accountId, [...others, { ...send, pageId: outboxPageId, createdAt: now }], store);
}

/** The send reached its first side effect, or settled: nothing to recover any more. */
export function settlePreparingSend(
  accountId: string,
  clientMessageId: string,
  store: PreparingSendStorage | null = storage()
): void {
  const sends = read(accountId, store);
  const kept = sends.filter((item) => item.clientMessageId !== clientMessageId);
  if (kept.length !== sends.length) write(accountId, kept, store);
}

/** This page's own preparing sends, by client message id, so a send can settle by id alone. */
const ownAccounts = new Map<string, string>();

export function notePagePreparingSend(
  accountId: string,
  send: Omit<PreparingSend, "pageId" | "createdAt">
): void {
  ownAccounts.set(send.clientMessageId, accountId);
  notePreparingSend(accountId, send);
}

export function settlePagePreparingSend(clientMessageId: string): void {
  const accountId = ownAccounts.get(clientMessageId);
  if (accountId === undefined) return;
  ownAccounts.delete(clientMessageId);
  settlePreparingSend(accountId, clientMessageId);
}
