import { useEffect, useState } from "react";
import { shopPageMaker, type ShopPageKind, type ShopPageSummary } from "@grogoni/shared-types";

import { AgentGlyph } from "./AgentGlyph";
import { deleteJson, fetchFreshJson, postJson } from "./api-helpers";
import { formatDate } from "./formatters";
import { merchantCopy, type MerchantLanguage } from "./merchant-copy";
import { shopPageTitles } from "./shop-page-copy";
import { agentRoles } from "./soko-icons";

const kinds: readonly ShopPageKind[] = ["weekly-report", "stock-count"];

/** A page's full link, from the path the server returns once. */
export function shopPageUrl(path: string, origin: string = window.location.origin): string {
  return `${origin}${path}`;
}

/**
 * "Your pages" (mockup screen 15): pages the helpers made, who made them and whether they are
 * shared, plus the shop's price list (its storefront link). Making a page or a new link shows
 * the link once, because the server keeps only its hash (docs/commerce/shop-pages.md).
 */
export function ShopPagesShelf({
  businessId,
  language,
  storefrontUrl
}: {
  businessId: string;
  language: MerchantLanguage;
  storefrontUrl: string | null;
}) {
  const copy = merchantCopy(language).pages;
  const base = `/businesses/${encodeURIComponent(businessId)}/pages`;
  const [pages, setPages] = useState<ShopPageSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ShopPageSummary | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchFreshJson<{ pages: ShopPageSummary[] }>(base)
      .then((result) => {
        if (!cancelled) setPages(result.pages);
      })
      .catch(() => {
        if (!cancelled) setPages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  async function run(key: string, action: () => Promise<ShopPageSummary>) {
    setBusy(key);
    setMessage("");
    try {
      const page = await action();
      setPages((current) => [page, ...(current ?? []).filter((item) => item.id !== page.id)]);
      setFresh(page.path === undefined ? null : page);
    } catch {
      setMessage(copy.failed);
    } finally {
      setBusy(null);
    }
  }

  async function shareLink(url: string, title: string) {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // Dismissed: copy instead.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setMessage(copy.copied);
    } catch {
      setMessage(url);
    }
  }

  return (
    <section className="soko-pages" aria-label={copy.title} lang={language}>
      <h4 className="shop-hub-section-label">{copy.title}</h4>
      <p className="soko-pages-intro">{copy.intro}</p>

      <div className="soko-pages-make" role="group" aria-label={copy.make}>
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            className="soko-page-make"
            disabled={busy !== null}
            aria-busy={busy === `make:${kind}`}
            onClick={() =>
              void run(`make:${kind}`, () => postJson<ShopPageSummary>(base, { kind }))
            }
          >
            <span className="soko-agent-avatar" aria-hidden="true">
              <AgentGlyph agent={shopPageMaker[kind]} size={18} />
            </span>
            <span>
              <strong>{shopPageTitles[kind][language]}</strong>
              <small>{agentRoles[shopPageMaker[kind]].name}</small>
            </span>
          </button>
        ))}
      </div>

      {fresh?.path !== undefined ? (
        <div className="soko-page-fresh" role="status">
          <p>{copy.linkOnce}</p>
          <code>{shopPageUrl(fresh.path)}</code>
          <div className="merchant-job-actions">
            <button
              type="button"
              className="merchant-allow"
              onClick={() =>
                void shareLink(shopPageUrl(fresh.path!), shopPageTitles[fresh.kind][language])
              }
            >
              {copy.share}
            </button>
            <a
              className="secondary soko-page-open"
              href={fresh.path}
              target="_blank"
              rel="noreferrer"
            >
              {copy.open}
            </a>
          </div>
        </div>
      ) : null}

      <ul className="soko-pages-list">
        {storefrontUrl !== null ? (
          <li className="soko-page-row">
            <span className="soko-agent-avatar" aria-hidden="true">
              <AgentGlyph agent="duets" size={18} />
            </span>
            <span className="soko-page-copy">
              <strong>{copy.priceList}</strong>
              <small>{copy.priceListNote}</small>
            </span>
            <a
              className="secondary soko-page-open"
              href={storefrontUrl}
              target="_blank"
              rel="noreferrer"
            >
              {copy.open}
            </a>
          </li>
        ) : null}
        {(pages ?? []).map((page) => (
          <li key={page.id} className="soko-page-row">
            <span className="soko-agent-avatar" aria-hidden="true">
              <AgentGlyph agent={page.madeBy} size={18} />
            </span>
            <span className="soko-page-copy">
              <strong>{shopPageTitles[page.kind][language]}</strong>
              <small>
                {agentRoles[page.madeBy].name} · {formatDate(page.createdAt)} ·{" "}
                <span className={page.sharedSince === null ? "off" : "on"}>
                  {page.sharedSince === null ? copy.notShared : copy.shared}
                </span>
                {page.opens > 0 ? ` · ${copy.opens(page.opens)}` : ""}
              </small>
            </span>
            <span className="soko-page-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy !== null}
                onClick={() =>
                  void run(`link:${page.id}`, () =>
                    postJson<ShopPageSummary>(`${base}/${encodeURIComponent(page.id)}/link`, {})
                  )
                }
              >
                {copy.newLink}
              </button>
              {page.sharedSince === null ? null : (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(`stop:${page.id}`, async () => {
                      const stopped = await deleteJson<ShopPageSummary>(
                        `${base}/${encodeURIComponent(page.id)}/link`
                      );
                      if (fresh?.id === page.id) setFresh(null);
                      return stopped;
                    })
                  }
                >
                  {copy.stop}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {pages !== null && pages.length === 0 ? <p className="merchant-note">{copy.empty}</p> : null}
      <p className="soko-step-note">{copy.noNames}</p>
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
