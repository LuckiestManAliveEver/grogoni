import { useEffect, useState } from "react";
import type { PublicShopPage as PublicShopPageSummary } from "@grogoni/shared-types";

import { AgentGlyph } from "./AgentGlyph";
import { fetchFreshJson, postJson } from "./api-helpers";
import { formatDate, formatMoney } from "./formatters";
import {
  shortDayName,
  shopPageCopy,
  shopPageSpeech,
  shopPageTitles,
  weekTotals
} from "./shop-page-copy";
import { agentRoles } from "./soko-icons";
import "./styles.css";
import "./soko.css";

const cacheKey = (token: string) => `grogoni.shop-page.${token}`;

/** The last copy this browser opened, so the page still reads with no signal. */
export function readCachedShopPage(token: string): PublicShopPageSummary | null {
  try {
    const raw = localStorage.getItem(cacheKey(token));
    return raw === null ? null : (JSON.parse(raw) as PublicShopPageSummary);
  } catch {
    return null;
  }
}

function writeCachedShopPage(token: string, page: PublicShopPageSummary) {
  try {
    localStorage.setItem(cacheKey(token), JSON.stringify(page));
  } catch {
    // Private mode or full storage: the page still shows, just not offline next time.
  }
}

function forgetCachedShopPage(token: string) {
  try {
    localStorage.removeItem(cacheKey(token));
  } catch {
    // Nothing kept.
  }
}

/**
 * Tells the shop this browser opened the page, once: the count is a rough "seen" for the owner,
 * and the read itself never writes.
 */
export function reportShopPageOpen(token: string, post = postJson): void {
  const key = `grogoni.shop-page-opened.${token}`;
  try {
    if (localStorage.getItem(key) !== null) return;
    localStorage.setItem(key, "1");
  } catch {
    return;
  }
  // Best effort: a failed count must never change how the page loads.
  try {
    void Promise.resolve(post(`/public/pages/${encodeURIComponent(token)}/open`, {})).catch(
      () => undefined
    );
  } catch {
    // Nothing to do.
  }
}

function errorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

/**
 * /p/:token (docs/commerce/shop-pages.md): a page a shop's helper made, for anyone holding the
 * link, without the app. It reads from the network and keeps the last copy for offline; a page
 * that is no longer shared (404) also clears that copy. "Listen" reads it aloud in Swahili.
 */
export function PublicShopPage({ token }: { token: string }) {
  const [page, setPage] = useState<PublicShopPageSummary | null>(() => readCachedShopPage(token));
  const [offline, setOffline] = useState(false);
  const [gone, setGone] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState("");
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    let cancelled = false;
    fetchFreshJson<PublicShopPageSummary>(`/public/pages/${encodeURIComponent(token)}`)
      .then((next) => {
        if (cancelled) return;
        setPage(next);
        setOffline(false);
        writeCachedShopPage(token, next);
        reportShopPageOpen(token);
      })
      .catch((error) => {
        if (cancelled) return;
        if (errorStatus(error) === 404) {
          forgetCachedShopPage(token);
          setPage(null);
          setGone(true);
        } else if (readCachedShopPage(token) !== null) setOffline(true);
        else setGone(true);
      });
    return () => {
      cancelled = true;
      if (canSpeak) window.speechSynthesis.cancel();
    };
  }, [token, canSpeak]);

  if (gone)
    return (
      <main className="soko-shop-page">
        <p>{shopPageCopy.gone}</p>
      </main>
    );
  if (page === null) return <main className="soko-shop-page" aria-busy="true" />;

  const title = shopPageTitles[page.kind];
  const maker = agentRoles[page.madeBy].name;
  const content = page.content;

  function listen() {
    if (!canSpeak || page === null) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(shopPageSpeech(page));
    utterance.lang = "sw-KE";
    utterance.onend = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }

  async function share() {
    const url = window.location.href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `${title.sw} · ${page?.shopName ?? ""}`, url });
        return;
      } catch {
        // Dismissed: fall back to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNotice(shopPageCopy.copied);
    } catch {
      setNotice(url);
    }
  }

  return (
    <main className="soko-shop-page" lang="sw">
      <header>
        <p className="soko-shop-page-shop">{page.shopName}</p>
        <h1>
          {title.sw} <small lang="en">· {title.en}</small>
        </h1>
        {offline ? <p className="soko-shop-page-offline">{shopPageCopy.offline}</p> : null}
      </header>

      {content.kind === "weekly-report" ? (
        <>
          <section
            className="soko-shop-page-hero"
            aria-label={content.days === undefined ? shopPageCopy.sales : shopPageCopy.weekSales}
          >
            <small>
              {content.days === undefined ? shopPageCopy.sales : shopPageCopy.weekSales}
            </small>
            <strong>
              {formatMoney(
                content.days === undefined ? content.grossSales : weekTotals(content).total
              )}
            </strong>
            <span>
              {shopPageCopy.orders(
                content.days === undefined ? content.invoiceCount : weekTotals(content).orders
              )}
            </span>
          </section>
          {content.days !== undefined ? (
            <section className="soko-shop-page-days" aria-label={shopPageCopy.eachDay}>
              <h2>{shopPageCopy.eachDay}</h2>
              <ol>
                {content.days.map((day) => {
                  const best = Math.max(1, ...(content.days ?? []).map((item) => item.total));
                  return (
                    <li key={day.date}>
                      <span
                        className="soko-shop-page-bar"
                        style={{ height: `${Math.max(4, Math.round((day.total / best) * 100))}%` }}
                      />
                      <small aria-hidden="true">{shortDayName(day.date)}</small>
                      <span className="visually-hidden">
                        {day.date}: {formatMoney(day.total)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}
          {content.topProducts !== undefined && content.topProducts.length > 0 ? (
            <section className="soko-shop-page-best" aria-label={shopPageCopy.bestSellers}>
              <h2>{shopPageCopy.bestSellers}</h2>
              <ol>
                {content.topProducts.map((item) => (
                  <li key={item.name}>
                    <span>{item.name}</span>
                    <strong>{item.quantity}</strong>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <dl className="soko-shop-page-facts">
            {/* All-time collected only on older pages; a week's page shows the week above. */}
            {content.days === undefined ? (
              <div>
                <dt>{shopPageCopy.collected}</dt>
                <dd>{formatMoney(content.collectedTotal)}</dd>
              </div>
            ) : null}
            <div>
              <dt>{shopPageCopy.owed}</dt>
              <dd>
                {formatMoney(content.outstandingTotal)}
                <small>{shopPageCopy.owedBy(content.debtorCount)}</small>
              </dd>
            </div>
            <div>
              <dt>{shopPageCopy.stock}</dt>
              <dd>
                {shopPageCopy.products(content.productCount)}
                <small>
                  {shopPageCopy.low(content.lowStockCount)} ·{" "}
                  {shopPageCopy.out(content.outOfStockCount)}
                </small>
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <ul className="soko-shop-page-stock">
          {content.items.map((item, index) => (
            <li key={`${item.name}-${index}`} className={item.low ? "low" : ""}>
              <span>{item.name}</span>
              <strong>
                {item.onHand} {item.unit}
              </strong>
              {item.low ? <em>{shopPageCopy.lowTag}</em> : null}
            </li>
          ))}
        </ul>
      )}

      <div className="soko-shop-page-actions">
        {canSpeak ? (
          <button type="button" className="merchant-allow" onClick={listen} aria-pressed={speaking}>
            {speaking ? shopPageCopy.stop : shopPageCopy.listen}
          </button>
        ) : null}
        <button type="button" className="secondary" onClick={() => void share()}>
          {shopPageCopy.share}
        </button>
      </div>
      <p className="merchant-note" role="status" aria-live="polite">
        {notice}
      </p>

      <footer>
        <span className="soko-agent-avatar" aria-hidden="true">
          <AgentGlyph agent={page.madeBy} size={18} />
        </span>
        <small>{shopPageCopy.madeBy(maker, formatDate(page.createdAt))}</small>
        <small>{shopPageCopy.homeScreen}</small>
      </footer>
    </main>
  );
}
