import { useEffect } from "react";
import { createPortal } from "react-dom";

import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import { sokoIconPaths } from "./soko-icons";
import "./merchant-shell.css";

export type MerchantTab = "leo" | "kazi" | "duka" | "mimi";

export interface MerchantTabBarProps {
  active: MerchantTab;
  /** Jobs waiting for the owner; shown as a badge on Kazi. */
  waitingCount: number;
  onSelect: (tab: MerchantTab) => void;
  language?: MerchantLanguage;
}

const icons: Record<MerchantTab, string> = {
  leo: "M3 11l9-7 9 7v9H3z",
  kazi: "M9 4h6l1 3h4v13H4V7h4zM9 12h6M9 16h4",
  duka: sokoIconPaths.kiosk,
  mimi: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"
};

/**
 * The merchant's bottom bar: Leo · Kazi · Duka · Mimi (docs/frontend/frontend.md, "Merchant
 * bottom bar"). Each tab opens an existing surface as the same ephemeral module it always was -
 * the conversation home, the jobs module, the Shop Hub, account settings - so no tab changes the
 * URL or history. It is portalled to <body> because an open StackedModule makes #root inert, and
 * the bar must stay usable over every module.
 */
export function MerchantTabBar({
  active,
  waitingCount,
  onSelect,
  language = merchantLanguage()
}: MerchantTabBarProps) {
  const copy = merchantCopy(language);

  useEffect(() => {
    document.body.dataset.merchantTabs = "on";
    return () => {
      delete document.body.dataset.merchantTabs;
    };
  }, []);

  return createPortal(
    <nav className="merchant-tab-bar" aria-label={copy.tabs.label} lang={language}>
      {(Object.keys(icons) as MerchantTab[]).map((tab) => (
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
            {tab === "kazi" && waitingCount > 0 ? (
              <span className="merchant-tab-badge">{waitingCount > 9 ? "9+" : waitingCount}</span>
            ) : null}
          </span>
          <span>{copy.tabs[tab]}</span>
          {tab === "kazi" && waitingCount > 0 ? (
            <span className="visually-hidden">, {copy.leo.waitingForYou(waitingCount)}</span>
          ) : null}
        </button>
      ))}
    </nav>,
    document.body
  );
}
