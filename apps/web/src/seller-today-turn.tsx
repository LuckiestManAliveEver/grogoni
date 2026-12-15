import { useEffect, useRef, type ReactNode } from "react";
import type { ConversationView } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";

/*
 * The seller canvas's opening turn (docs/frontend/frontend.md, "Seller canvas", PR 2): today's
 * summary is a real message in the shop owner's home conversation, posted once per local day,
 * so the conversation's history holds it. The message carries no numbers; SellerToday draws them
 * live, which is why only today's card is drawn in full and older ones become a one-line record.
 */

/** The owner's local calendar day, YYYY-MM-DD. */
export function sellerTodayDay(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Idempotent per shop and day: a retry, a second tab or a second device never posts twice. */
export function sellerTodayClientMessageId(shopId: string, day: string): string {
  return `seller-today-${shopId}-${day}`;
}

/** The home conversation is the shop's (or no shop's) personal agent chat. */
export function needsSellerTodayTurn(
  view: ConversationView | null,
  shopId: string | null,
  day: string
): view is ConversationView {
  if (view === null || shopId === null) return false;
  if (view.conversation.kind !== "personal") return false;
  if (view.conversation.activeShopId !== shopId && view.conversation.activeShopId !== null)
    return false;
  return !view.messages.some(
    (message) =>
      message.content.type === "seller-today" &&
      message.content.shopId === shopId &&
      message.content.day === day
  );
}

/**
 * Posts today's summary into the open home conversation when the canvas shows it and it has none
 * for today. One attempt per conversation and day on this page: a failure (offline, signed out)
 * leaves the canvas's client-drawn opening in place, and the next day or reload tries again.
 */
export function useSellerTodayTurn(input: {
  enabled: boolean;
  shopId: string | null;
  view: ConversationView | null;
  onPosted: (conversationId: string) => void;
}) {
  const attempted = useRef(new Set<string>());
  const day = sellerTodayDay();
  const needed = input.enabled && needsSellerTodayTurn(input.view, input.shopId, day);
  const conversationId = input.view?.conversation.id ?? null;
  const onPosted = useRef(input.onPosted);
  onPosted.current = input.onPosted;

  useEffect(() => {
    if (!needed || conversationId === null || input.shopId === null) return;
    const key = `${conversationId}:${day}`;
    if (attempted.current.has(key)) return;
    attempted.current.add(key);
    postJson("/v1/messages", {
      conversationId,
      clientMessageId: sellerTodayClientMessageId(input.shopId, day),
      author: "agent",
      content: { type: "seller-today", shopId: input.shopId, day },
      clientTimestamp: new Date().toISOString()
    }).then(
      () => onPosted.current(conversationId),
      () => {
        // The client-drawn opening stays; nothing else depends on this message.
      }
    );
  }, [needed, conversationId, input.shopId, day]);
}

/** Today's summary in the thread: in full on its own day, a one-line record afterwards. */
export function SellerTodayTurn({
  day,
  today = sellerTodayDay(),
  onShown,
  children
}: {
  day: string;
  today?: string;
  /** Called once when today's card is drawn, so its numbers start from fresh invoices. */
  onShown?: () => void;
  children: ReactNode;
}) {
  const current = day === today;
  const shown = useRef(onShown);
  shown.current = onShown;
  useEffect(() => {
    if (current) shown.current?.();
  }, [current]);
  if (!current) {
    return <p className="seller-today-record">Summary for {day}</p>;
  }
  return (
    <section className="seller-canvas-opening" aria-label="Today">
      {children}
    </section>
  );
}
