import { lazy, Suspense, useEffect, useState } from "react";
import type { ProductSummary } from "@grogoni/shared-types";

import { getJson } from "./api-helpers";
import { useApiMutationRevision } from "./hooks/useApiMutationRevision";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { loadLazyModuleWithRecovery } from "./lazy-module-recovery";
import { merchantCopy, merchantLanguage } from "./merchant-copy";

// The Add stock sheet (mockup screen 7) loads only for a shop that has no products: it pulls in
// the gallery, import and catalogue panels.
const AddStockSheet = lazy(() =>
  loadLazyModuleWithRecovery("canvas-add-stock", () => import("./AddStockSheet"))
);

/**
 * The seller canvas for a shop with no stock yet (docs/frontend/frontend.md, "Seller canvas",
 * PR 6; the design's "New shop, no data yet" screen): the canvas opens on the five ways stock gets
 * into the shop - say it, photos, your records, another shop, the market list - as a block in the
 * conversation, built from the shop's own data. It asks the server rather than trusting a product
 * list that may not have loaded, shows nothing until it knows, and goes away once the shop has a
 * product (it re-checks after any product change made in this tab).
 */
export function SellerStockStart({
  businessId,
  onSay
}: {
  businessId: string;
  /** "Just say it": puts the start of a sentence in the composer. */
  onSay: (draft: string) => void;
}) {
  const [empty, setEmpty] = useState<boolean | null>(null);
  const revision = useApiMutationRevision(`/businesses/${businessId}/products`);
  useEffect(() => {
    let live = true;
    getJson<ProductSummary[]>(`/businesses/${businessId}/products`).then(
      (products) => {
        if (live) setEmpty(products.length === 0);
      },
      () => {
        // Unknown: show nothing rather than ask an owner with stock to add it.
        if (live) setEmpty(false);
      }
    );
    return () => {
      live = false;
    };
  }, [businessId, revision]);

  if (empty !== true) return null;
  const copy = merchantCopy(merchantLanguage()).stock;
  return (
    <section className="seller-stock-start" aria-label={copy.title}>
      <LazyModuleErrorBoundary moduleKey="canvas-add-stock" label={copy.title}>
        <Suspense fallback={<p role="status">{copy.title}…</p>}>
          <AddStockSheet businessId={businessId} onSay={onSay} />
        </Suspense>
      </LazyModuleErrorBoundary>
    </section>
  );
}
