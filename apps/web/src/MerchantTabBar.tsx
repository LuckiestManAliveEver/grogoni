import { useEffect } from "react";
import { createPortal } from "react-dom";

import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import "./merchant-shell.css";

export type MerchantTab = "leo" | "chats" | "kazi" | "duka" | "mimi";

export interface MerchantTabBarProps {
  active: MerchantTab;
  /** Jobs waiting for the owner; shown as a badge on Kazi. */
  waitingCount: number;
  /** Customer chats with unread messages; shown as a badge on Chats. */
  waitingChats?: number;
  onSelect: (tab: MerchantTab) => void;
  language?: MerchantLanguage;
}

/**
 * The tab that is lit: a module over the screen first (Kazi, Duka), then the settings page (Mimi),
 * then the message list when it covers the chat on a phone (Chats), else today's home (Leo).
 */
export function merchantTabFor(state: {
  jobsOpen: boolean;
  shopHubOpen: boolean;
  view: string;
  inboxCoversChat: boolean;
}): MerchantTab {
  if (state.jobsOpen) return "kazi";
  if (state.shopHubOpen) return "duka";
  if (state.view === "agent") return "mimi";
  // The contact book opens from the message list and returns to it, so Chats stays lit under it.
  const overList = ["chat", "home", "network"].includes(state.view);
  if (state.inboxCoversChat && overList) return "chats";
  return "leo";
}

const icons: Record<MerchantTab, string> = {
  leo: "M3 11l9-7 9 7v9H3z",
  chats: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  kazi: "M9 4h6l1 3h4v13H4V7h4zM9 12h6M9 16h4",
  duka: "M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6",
  mimi: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"
};

/**
 * The merchant's bottom bar: Leo · Ujumbe · Kazi · Duka · Mimi (docs/frontend/frontend.md,
 * "Merchant bottom bar"). Each tab opens an existing surface as the same ephemeral module it always
 * was - the conversation home, the message list, the jobs module, the Shop Hub, account settings -
 * so no tab changes the URL or history. It is portalled to <body> because an open StackedModule makes #root inert, and
 * the bar must stay usable over every module.
 */
export function MerchantTabBar({
  active,
  waitingCount,
  waitingChats = 0,
  onSelect,
  language = merchantLanguage()
}: MerchantTabBarProps) {
  const copy = merchantCopy(language);
  const badges: Partial<Record<MerchantTab, { count: number; label: string }>> = {
    chats: { count: waitingChats, label: copy.leo.waitingChats(waitingChats) },
    kazi: { count: waitingCount, label: copy.leo.waitingForYou(waitingCount) }
  };

  useEffect(() => {
    document.body.dataset.merchantTabs = "on";
    return () => {
      delete document.body.dataset.merchantTabs;
    };
  }, []);

  return createPortal(
    <nav className="merchant-tab-bar" aria-label={copy.tabs.label} lang={language}>
      {(Object.keys(icons) as MerchantTab[]).map((tab) => {
        const badge = badges[tab];
        const count = badge !== undefined && badge.count > 0 ? badge.count : 0;
        return (
          <button
            key={tab}
            type="button"
            className={`merchant-tab${active === tab ? " active" : ""}`}
            aria-current={active === tab ? "page" : undefined}
            data-testid={`merchant-tab-${tab}`}
            onClick={() => onSelect(tab)}
          >
            <span className="merchant-tab-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={icons[tab]} />
              </svg>
              {count > 0 ? (
                <span className="merchant-tab-badge">{count > 9 ? "9+" : count}</span>
              ) : null}
            </span>
            <span>{copy.tabs[tab]}</span>
            {count > 0 ? <span className="visually-hidden">, {badge!.label}</span> : null}
          </button>
        );
      })}
    </nav>,
    document.body
  );
}
