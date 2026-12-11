import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { DocumentImportJobSummary } from "@grogoni/shared-types";

import { postJson } from "./api-helpers";
import CatalogueBrowsePanel from "./CatalogueBrowsePanel";
import { dataUrlPayload, getErrorMessage, readFileAsDataUrl } from "./chat-message-plumbing";
import GalleryBatchPanel from "./GalleryBatchPanel";
import ImportManagementCard from "./ImportManagementCard";
import { inferImportContentType, isBinaryImportDocument } from "./ImportSurface";
import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import { sokoIconPaths } from "./soko-icons";

// "Add stock" (mockup screen 7): one sheet with the five ways stock gets into the shop. Each
// source is an existing, self-contained panel - the gallery batch, a document import with its
// review card, and the shared-catalogue browser for another shop or the market list - so every
// product is still created by the same server paths, and nothing is added without a review.

export type StockSource = "say" | "gallery" | "records" | "shop" | "market";

const sourceIcons: Record<StockSource, string> = {
  say: "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3",
  gallery: "M4 5h16v14H4zM4 15l4-4 5 5 3-3 4 4M15.5 9.5h.01",
  records: "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4",
  shop: sokoIconPaths.kiosk,
  market: "M4 7h16l-1.5 12h-13zM8 7a4 4 0 018 0M9 12h6"
};

const order: readonly StockSource[] = ["say", "gallery", "records", "shop", "market"];

/** Starts a product-catalogue import from a file, the same request the Imports screen sends. */
export async function startCatalogueImport(
  businessId: string,
  file: File,
  post = postJson
): Promise<DocumentImportJobSummary> {
  const contentType = file.type || inferImportContentType(file.name);
  const binary = isBinaryImportDocument(file.name, contentType);
  return post<DocumentImportJobSummary>(`/businesses/${businessId}/imports/product-catalogue`, {
    fileName: file.name,
    contentType,
    sourceType: "upload",
    sourceLocator: null,
    ...(binary
      ? { contentBase64: dataUrlPayload(await readFileAsDataUrl(file)) }
      : { content: await file.text() })
  });
}

function StockFromRecords({
  businessId,
  language
}: {
  businessId: string;
  language: MerchantLanguage;
}) {
  const copy = merchantCopy(language).stock;
  const [job, setJob] = useState<DocumentImportJobSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    setBusy(true);
    setMessage("");
    try {
      const started = await startCatalogueImport(businessId, file);
      if (started.status === "failed") setMessage(started.errorMessage ?? copy.recordsHint);
      setJob(started);
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="soko-stock-records">
      <label className="soko-stock-file">
        <span>{busy ? copy.recordsReading : copy.recordsPick}</span>
        <input
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,.xls,.ods,text/csv"
          disabled={busy}
          onChange={(event) => void choose(event)}
        />
      </label>
      <small>{copy.recordsHint}</small>
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
      {job !== null && job.status !== "failed" ? (
        <ImportManagementCard businessId={businessId} importJobId={job.id} />
      ) : null}
    </div>
  );
}

/**
 * The sheet itself: the five sources, then the chosen one in place with a Back. "Just say it"
 * hands a starter sentence to the composer, where the helper turns what the owner says into
 * products only after a confirmation.
 */
export default function AddStockSheet({
  businessId,
  language = merchantLanguage(),
  onSay
}: {
  businessId: string;
  language?: MerchantLanguage;
  onSay: (draft: string) => void;
}) {
  const copy = merchantCopy(language).stock;
  const [source, setSource] = useState<Exclude<StockSource, "say"> | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (source !== null) backRef.current?.focus();
  }, [source]);

  if (source !== null)
    return (
      <section className="soko-add-stock" aria-label={copy[source].title} lang={language}>
        <button
          type="button"
          className="shop-hub-back"
          ref={backRef}
          onClick={() => setSource(null)}
        >
          <span aria-hidden="true">←</span> {copy.back}
        </button>
        <h3>{copy[source].title}</h3>
        {source === "gallery" ? <GalleryBatchPanel businessId={businessId} /> : null}
        {source === "records" ? (
          <StockFromRecords businessId={businessId} language={language} />
        ) : null}
        {source === "shop" || source === "market" ? (
          <>
            <p className="soko-step-note">{copy.copyNote}</p>
            <CatalogueBrowsePanel
              businessId={businessId}
              source={source === "shop" ? "shops" : "market"}
            />
          </>
        ) : null}
      </section>
    );

  return (
    <section className="soko-add-stock" aria-label={copy.title} lang={language}>
      <p className="soko-add-stock-intro">{copy.intro}</p>
      <ul className="soko-stock-sources">
        {order.map((option) => (
          <li key={option}>
            <button
              type="button"
              className={`soko-stock-source ${option}`}
              onClick={() => (option === "say" ? onSay(copy.sayDraft) : setSource(option))}
            >
              <span className="soko-stock-source-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" focusable="false">
                  <path
                    d={sourceIcons[option]}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="soko-stock-source-copy">
                <strong>{copy[option].title}</strong>
                <small>{copy[option].note}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="soko-step-note">{copy.dots}</p>
    </section>
  );
}
