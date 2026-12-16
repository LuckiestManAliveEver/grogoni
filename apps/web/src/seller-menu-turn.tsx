import type { ReactNode } from "react";
import type { ConversationView } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";
import { isSellerCanvasHome } from "./seller-today-turn";
import { postHistoryTurn, type HistoryAsk } from "./seller-history";
import type { VoiceDestination } from "./messaging/voice-destinations";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { shopHubQuickJobs, type ShopHubSurface } from "./shop-hub-surfaces";

/*
 * The seller canvas's menu turns (docs/frontend/frontend.md, "Seller canvas", PRs 4 and 4b). On the
 * canvas, "fungua duka", "fungua mipangilio" and "fungua ujumbe" no longer open the Shop Hub, the
 * settings page or the inbox: they put the shop's quick jobs, the owner's quick settings, or their
 * chats and contacts into the conversation as a card.
 * Every other destination opens its screen as before. If the card cannot be posted (no home
 * conversation open, offline), the page opens instead, so asking always gets an answer.
 */

export type SellerMenu = "shop" | "settings" | "messages" | "session";

interface Navigation {
  available: readonly VoiceDestination[];
  go(destination: VoiceDestination): void;
  /** In My Assistant: answer "show me everything with Kamau" with a history card (PR 8). */
  askHistory?: (ask: HistoryAsk) => Promise<void>;
}

/** The canvas's home conversation (My Assistant), when the open conversation is it. */
export function sellerHomeConversation(
  view: ConversationView | null,
  shopId: string | null
): { conversationId: string; shopId: string } | null {
  return isSellerCanvasHome(view, shopId) && shopId !== null
    ? { conversationId: view.conversation.id, shopId }
    : null;
}

function askId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

/**
 * The canvas's navigation: the shell's own (voice calls, typed phrases), except that the shop, the
 * settings and the messages become menu turns while `home` is the open shop conversation. Off the
 * canvas, pass `home: null` and it is the shell's navigation unchanged.
 */
export function sellerCanvasNavigation(
  navigation: Navigation,
  home: { conversationId: string; shopId: string } | null,
  onPosted: (conversationId: string) => void
): Navigation {
  if (home === null) return navigation;
  return {
    // A shop session runs in My Assistant, so only its home offers one.
    available: [...navigation.available, "session"],
    askHistory: (ask) => postHistoryTurn(home, ask, onPosted),
    go(destination) {
      if (
        destination !== "shop" &&
        destination !== "settings" &&
        destination !== "messages" &&
        destination !== "session"
      )
        return navigation.go(destination);
      postJson("/v1/messages", {
        conversationId: home.conversationId,
        // One card per ask; the id only keeps a retry of this ask from posting twice.
        clientMessageId: `seller-menu-${destination}-${askId()}`,
        author: "agent",
        content: { type: "seller-menu", shopId: home.shopId, menu: destination },
        clientTimestamp: new Date().toISOString()
      }).then(
        () => onPosted(home.conversationId),
        // No card for a session: it needs the card to choose a length and start.
        () => (destination === "session" ? undefined : navigation.go(destination))
      );
    }
  };
}

/** A menu card in the thread. Its controls are live: tiles open screens, switches save. */
export function SellerMenuTurn({
  menu,
  settings,
  messages,
  session = null,
  onOpenSurface,
  onOpenShopHub,
  onOpenSettings
}: {
  menu: SellerMenu;
  /** The owner's quick settings (HelperQuickSettings), drawn by the shell that holds them. */
  settings: ReactNode;
  /** The owner's chats and contacts (TodayInbox), drawn by the thread that holds them. */
  messages: ReactNode;
  /** The shop session card (seller-session.tsx), drawn by the thread that holds the call. */
  session?: ReactNode;
  onOpenSurface: (surface: ShopHubSurface) => void;
  onOpenShopHub: () => void;
  onOpenSettings: () => void;
}) {
  const language = merchantLanguage();
  const copy = merchantCopy(language);
  if (menu === "session") {
    return (
      <section
        className="seller-canvas-opening seller-menu-turn"
        aria-label={copy.session.title}
        lang={language}
      >
        <h4>{copy.session.title}</h4>
        {session}
      </section>
    );
  }
  if (menu === "messages") {
    return (
      <section
        className="seller-canvas-opening seller-menu-turn"
        aria-label={copy.today.messages}
        lang={language}
      >
        {messages}
      </section>
    );
  }
  if (menu === "settings") {
    return (
      <section
        className="seller-canvas-opening seller-menu-turn"
        aria-label={copy.mimi.canvasTitle}
        lang={language}
      >
        <h4>{copy.mimi.canvasTitle}</h4>
        {settings}
        <button type="button" className="secondary merchant-wide" onClick={onOpenSettings}>
          {copy.mimi.allSettings}
        </button>
      </section>
    );
  }
  return (
    <section
      className="seller-canvas-opening seller-menu-turn"
      aria-label={copy.duka.canvasTitle}
      lang={language}
    >
      <h4>{copy.duka.canvasTitle}</h4>
      <div className="shop-hub-quick">
        {shopHubQuickJobs.map((job, index) => (
          <button
            type="button"
            key={job.id}
            className={`shop-hub-quick-tile${index === 0 ? " primary" : ""}`}
            data-quick-job={job.id}
            onClick={() => onOpenSurface(job.surface)}
          >
            <svg
              className="shop-hub-quick-icon"
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              width="26"
              height="26"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={job.icon} />
            </svg>
            <strong>{copy.duka[job.id]}</strong>
            <small>{copy.duka[`${job.id}Hint`]}</small>
          </button>
        ))}
      </div>
      <button type="button" className="secondary merchant-wide" onClick={onOpenShopHub}>
        {copy.duka.moreTools}
      </button>
    </section>
  );
}
