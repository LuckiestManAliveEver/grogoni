import { useRef, useState } from "react";

import { getUserFacingErrorMessage } from "./user-facing-error";

import type { InvoiceSummary, ProductSummary } from "./grogoni-application-shared";
import { formatMoney } from "./formatters";
import {
  greetingFor,
  merchantCopy,
  merchantLanguage,
  type MerchantLanguage
} from "./merchant-copy";
import {
  catalogueStockStatus,
  ordersToday,
  pendingOrderCount,
  revenueToday
} from "./merchant-workspace-dashboard";
import { briefingHasNews, useMerchantBriefing } from "./merchant-briefing";
import { creditRecordLine, creditTitle, usePendingCreditRequests } from "./credit-requests";
import "./merchant-shell.css";

export interface SellerTodayProps {
  businessName: string;
  /** Loads the "while you were away" briefing; null shows none. */
  businessId?: string | null;
  invoices: InvoiceSummary[];
  products: ProductSummary[];
  /** Jobs waiting for the owner's Allow/Refuse. */
  waitingJobs: number;
  /** Customer chats with unread messages, opened with onOpenChats. */
  waitingChats?: number;
  onOpenChats?: () => void;
  onOpenJobs: () => void;
  onOpenInvoices: () => void;
  onOpenCatalogue: () => void;
  onOpenReports: () => void;
  onSell: () => void;
  /** A product photo taken with the camera, handled like the composer's seller photo. */
  onProductPhoto: (file: File) => void;
  now?: Date;
  language?: MerchantLanguage;
}

/**
 * Leo - the seller's home when the chat is empty: today's numbers, what is waiting for the owner
 * (the helper's questions, unconfirmed orders, products running out) and two big actions. Every
 * number is derived from records the app already loads (merchant-workspace-dashboard.ts), so the
 * home opens on answers instead of an empty chat. The composer below stays the way to ask anything.
 */
export function SellerToday({
  businessName,
  businessId = null,
  invoices,
  products,
  waitingJobs,
  waitingChats = 0,
  onOpenChats,
  onOpenJobs,
  onOpenInvoices,
  onOpenCatalogue,
  onOpenReports,
  onSell,
  onProductPhoto,
  now = new Date(),
  language = merchantLanguage()
}: SellerTodayProps) {
  const copy = merchantCopy(language);
  const briefing = useMerchantBriefing(businessId);
  const credit = usePendingCreditRequests(businessId);
  const [creditError, setCreditError] = useState("");
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const drafts = pendingOrderCount(invoices);
  const runningOut = products.filter(
    (product) => catalogueStockStatus(product.quantity) !== "available"
  ).length;
  const waiting = [
    waitingJobs > 0
      ? {
          key: "jobs",
          tone: "ask",
          title: copy.leo.approvals(waitingJobs),
          hint: copy.leo.approvalsHint,
          action: copy.leo.review,
          onClick: onOpenJobs
        }
      : null,
    waitingChats > 0 && onOpenChats !== undefined
      ? {
          key: "chats",
          tone: "urgent",
          title: copy.leo.waitingChats(waitingChats),
          hint: null,
          action: copy.leo.openChat,
          onClick: onOpenChats
        }
      : null,
    drafts > 0
      ? {
          key: "drafts",
          tone: "urgent",
          title: copy.leo.draftOrders(drafts),
          hint: null,
          action: copy.leo.confirm,
          onClick: onOpenInvoices
        }
      : null,
    runningOut > 0
      ? {
          key: "stock",
          tone: "plain",
          title: copy.leo.lowStock(runningOut),
          hint: null,
          action: copy.leo.restock,
          onClick: onOpenCatalogue
        }
      : null
  ].filter((item) => item !== null);

  return (
    <section
      className="seller-today"
      aria-label={copy.leo.today}
      lang={language}
      data-testid="seller-today"
    >
      <header className="seller-today-greeting">
        <span>{greetingFor(copy, now)}</span>
        <h1>{businessName}</h1>
      </header>

      {briefingHasNews(briefing) ? (
        <section className="seller-today-away" aria-label={copy.leo.away.title}>
          <h2>{copy.leo.away.title}</h2>
          <dl>
            <div>
              <dt>{copy.leo.away.answered}</dt>
              <dd>{briefing.customersAnswered}</dd>
            </div>
            <div>
              <dt>{copy.leo.away.newOrders}</dt>
              <dd>{briefing.newOrders}</dd>
            </div>
            <div>
              <dt>{copy.leo.away.paid}</dt>
              <dd>{formatMoney(briefing.paidAmount)}</dd>
            </div>
          </dl>
          {copy.leo.away.summary(briefing.customersAnswered, briefing.unconfirmedOrders) ? (
            <p>{copy.leo.away.summary(briefing.customersAnswered, briefing.unconfirmedOrders)}</p>
          ) : null}
        </section>
      ) : null}

      <section className="seller-today-numbers" aria-label={copy.leo.today}>
        <h2>{copy.leo.today}</h2>
        <dl>
          <div>
            <dt>{copy.leo.sales}</dt>
            <dd>{formatMoney(revenueToday(invoices, now))}</dd>
          </div>
          <div>
            <dt>{copy.leo.orders}</dt>
            <dd>{ordersToday(invoices, now)}</dd>
          </div>
        </dl>
        <button type="button" className="seller-today-link" onClick={onOpenReports}>
          {copy.leo.fullReport} <span aria-hidden="true">→</span>
        </button>
      </section>

      <section className="seller-today-waiting" aria-label={copy.leo.waitingForYou(waiting.length)}>
        <h2>
          {waiting.length + credit.requests.length === 0
            ? copy.leo.nothingWaiting
            : copy.leo.waitingForYou(waiting.length + credit.requests.length)}
        </h2>
        {credit.requests.slice(0, 3).map((request) => (
          <div key={request.id} className="seller-today-item ask seller-today-credit">
            <span className="seller-today-item-text">
              <strong>{creditTitle(request, copy.credit)}</strong>
              <small>{creditRecordLine(request.record, copy.credit)}</small>
            </span>
            <span className="seller-today-credit-actions">
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void credit
                    .decide(request.id, "approve")
                    .catch((error) => setCreditError(getUserFacingErrorMessage(error)))
                }
              >
                {copy.credit.allow}
              </button>
              <button
                type="button"
                onClick={() =>
                  void credit
                    .decide(request.id, "decline")
                    .catch((error) => setCreditError(getUserFacingErrorMessage(error)))
                }
              >
                {copy.credit.decline}
              </button>
            </span>
          </div>
        ))}
        {credit.lastDecision !== null || creditError ? (
          <p className="seller-today-notice" role="status">
            {creditError ||
              (credit.lastDecision === "approve" ? copy.credit.allowed : copy.credit.declined)}
          </p>
        ) : null}
        {waiting.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`seller-today-item ${item.tone}`}
            onClick={item.onClick}
          >
            <span className="seller-today-item-text">
              <strong>{item.title}</strong>
              {item.hint ? <small>{item.hint}</small> : null}
            </span>
            <span className="seller-today-item-action">{item.action}</span>
          </button>
        ))}
      </section>

      <div className="seller-today-actions">
        <button type="button" className="seller-today-action primary" onClick={onSell}>
          <svg
            viewBox="0 0 24 24"
            width="26"
            height="26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>{copy.leo.sellNow}</span>
        </button>
        <button
          type="button"
          className="seller-today-action"
          onClick={() => photoInputRef.current?.click()}
        >
          <svg
            viewBox="0 0 24 24"
            width="26"
            height="26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          <span>{copy.leo.photoProduct}</span>
        </button>
      </div>
      <input
        ref={photoInputRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined) onProductPhoto(file);
        }}
      />
    </section>
  );
}
