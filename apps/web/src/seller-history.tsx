import { useEffect, useState } from "react";
import type { ContactHistorySummary, ConversationInboxItem } from "@grogoni/shared-types";

import { getJson, postJson } from "./api-helpers";
import { conversationDisplayTitle } from "./ConversationListPanel";
import { formatMessageTime, formatMoney } from "./formatters";
import type { DevicePhonebookContact } from "./phonebook-directory";

/*
 * History on request (docs/frontend/frontend.md, "Seller canvas", PR 8; the design's "History,
 * made on request" screen). On the canvas the owner asks "nionyeshe kila kitu na Kamau mwezi huu"
 * or "show me everything with Kamau this month", and My Assistant answers with a card: the owner's
 * chats with that name (from their own inbox, named as their phone names them), and the shop's
 * orders and payments with them in that period (GET /businesses/:businessId/history).
 */

export type HistoryPeriod = "today" | "week" | "month" | "year";

export interface HistoryAsk {
  name: string;
  period: HistoryPeriod;
}

const swahiliPeriods: Record<string, HistoryPeriod> = {
  leo: "today",
  "wiki hii": "week",
  "mwezi huu": "month",
  "mwaka huu": "year"
};
const englishPeriods: Record<string, HistoryPeriod> = {
  today: "today",
  "this week": "week",
  "this month": "month",
  "this year": "year"
};

const swahili =
  /^(?:tafadhali\s+)?(?:nionyeshe|onyesha|nipe|fungua)\s+(?:kila\s+kitu|historia|mambo\s+yote|yote)\s+(?:na|ya|za|wa)\s+(.+?)(?:\s+(leo|wiki hii|mwezi huu|mwaka huu))?$/iu;
const english =
  /^(?:please\s+)?(?:show\s+me|show|give\s+me|open)\s+(?:everything|all|the\s+history|history)\s+(?:with|for|of)\s+(.+?)(?:\s+(today|this week|this month|this year))?$/iu;

/**
 * A whole message that asks for someone's history, or null. Deterministic, like the canvas's
 * navigation phrases: anything else is an ordinary message to the agent. Without a period it means
 * this month.
 */
export function parseHistoryAsk(text: string): HistoryAsk | null {
  const cleaned = text
    .trim()
    .replace(/[.!?]+$/u, "")
    .replace(/\s+/gu, " ");
  if (cleaned.length === 0 || /["“”«»]/u.test(cleaned)) return null;
  for (const [pattern, periods] of [
    [swahili, swahiliPeriods],
    [english, englishPeriods]
  ] as const) {
    const match = pattern.exec(cleaned);
    if (match === null) continue;
    const name = (match[1] ?? "").trim();
    if (name.length === 0 || name.length > 80 || name.split(" ").length > 5) return null;
    const period = match[2] ? periods[match[2].toLowerCase()] : "month";
    return { name, period: period ?? "month" };
  }
  return null;
}

/** The start of the period, on the owner's own clock. */
export function historySince(period: HistoryPeriod, now: Date = new Date()): Date {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period === "month") start.setDate(1);
  if (period === "year") start.setMonth(0, 1);
  return start;
}

/** Posts the history card into My Assistant; the thread reload shows it. */
export async function postHistoryTurn(
  home: { conversationId: string; shopId: string },
  ask: HistoryAsk,
  onPosted: (conversationId: string) => void,
  now: Date = new Date()
): Promise<void> {
  await postJson("/v1/messages", {
    conversationId: home.conversationId,
    clientMessageId: `seller-history-${globalThis.crypto?.randomUUID?.() ?? now.getTime()}`,
    author: "agent",
    content: {
      type: "seller-history",
      shopId: home.shopId,
      name: ask.name,
      since: historySince(ask.period, now).toISOString()
    },
    clientTimestamp: now.toISOString()
  });
  onPosted(home.conversationId);
}

function nameMatches(asked: string, title: string): boolean {
  const words = (value: string) =>
    value
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const titleWords = new Set(words(title));
  const wanted = words(asked);
  return wanted.length > 0 && wanted.every((word) => titleWords.has(word));
}

/** The history card in the thread. */
export function SellerHistoryTurn({
  businessId,
  name,
  since,
  conversations,
  devicePhonebook,
  onSelectConversation
}: {
  businessId: string;
  name: string;
  since: string;
  conversations: readonly ConversationInboxItem[];
  devicePhonebook: readonly DevicePhonebookContact[];
  onSelectConversation: (conversationId: string) => void;
}) {
  const [summary, setSummary] = useState<ContactHistorySummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ name, since }).toString();
    getJson<ContactHistorySummary>(`/businesses/${businessId}/history?${query}`).then(
      (value) => {
        if (live) setSummary(value);
      },
      () => {
        if (live) setFailed(true);
      }
    );
    return () => {
      live = false;
    };
  }, [businessId, name, since]);

  const chats = conversations
    .filter((conversation) => !conversation.helpTopic && !conversation.isPermanentDaemon)
    .filter((conversation) =>
      nameMatches(name, conversationDisplayTitle(conversation, [...devicePhonebook]))
    )
    .slice(0, 6);
  const from = new Date(since).toLocaleDateString("en-KE", { day: "numeric", month: "short" });

  return (
    <section
      className="seller-canvas-opening seller-history"
      aria-label={`Everything with ${name}`}
    >
      <h4>Everything with {name}</h4>
      <p className="seller-history-period">Since {from}</p>
      {summary !== null ? (
        <dl className="seller-history-numbers">
          <div>
            <dt>Orders</dt>
            <dd>{summary.orderCount}</dd>
          </div>
          <div>
            <dt>Ordered</dt>
            <dd>{formatMoney(summary.orderTotal)}</dd>
          </div>
          <div>
            <dt>Paid</dt>
            <dd>{formatMoney(summary.paidAmount)}</dd>
          </div>
        </dl>
      ) : failed ? (
        <p className="merchant-note">Orders and payments could not be loaded.</p>
      ) : (
        <p className="merchant-note" role="status">
          Loading…
        </p>
      )}
      {chats.length > 0 ? (
        <ul className="seller-history-chats" aria-label="Chats">
          {chats.map((conversation) => (
            <li key={conversation.id}>
              <button type="button" onClick={() => onSelectConversation(conversation.id)}>
                <strong>{conversationDisplayTitle(conversation, [...devicePhonebook])}</strong>
                <time dateTime={conversation.updatedAt}>
                  {formatMessageTime(conversation.updatedAt)}
                </time>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {summary !== null && summary.orders.length > 0 ? (
        <ul className="seller-history-orders" aria-label="Orders">
          {summary.orders.map((order) => (
            <li key={order.invoiceId}>
              <span>
                {order.invoiceNumber} · {order.status}
              </span>
              <span>{formatMoney(order.total)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {summary !== null && summary.orderCount === 0 && chats.length === 0 ? (
        <p className="merchant-note">Nothing with {name} in this period.</p>
      ) : null}
    </section>
  );
}
