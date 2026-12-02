import { useEffect, useState } from "react";
import { apiCloudFetch } from "./lib/api";
import { routes } from "./routes";

/** One marketplace advertisement (GET /public/marketplace-ads, distributed by Grogoni Shop). */
export interface MarketplaceAd {
  placementId: string;
  productId: string;
  productName: string;
  unit: string | null;
  price: number;
  currency: string;
  seller: { businessId: string; name: string; grogoniId: string; commerceAddress: string };
}

export interface MarketplaceAdsFeed {
  cycleId: string;
  endsAt: string;
  distributedBy: { name: string; handle: string; label: string };
  ads: MarketplaceAd[];
}

/** Never more than this many, whatever the server sends. */
const maximumAds = 10;

export function formatAdPrice(ad: Pick<MarketplaceAd, "price" | "currency">): string {
  const symbol = ad.currency === "KES" ? "KSh" : ad.currency;
  return `${symbol} ${ad.price.toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
}

/**
 * Marketplace advertising statuses on the home screen: up to 10 products from shops across
 * Grogoni, rotated every 12 hours by Grogoni Shop. Each names its seller and opens the seller's
 * own shop. Text only (no images) and one small request, for low-end phones and costly data; it
 * shows nothing at all when the feed is empty or unreachable. Shown apart from shops' own content
 * and labelled as a marketplace ad.
 */
export function MarketplaceAdsStrip({
  load = () => apiCloudFetch<MarketplaceAdsFeed>("/public/marketplace-ads", { timeoutMs: 8_000 })
}: {
  load?: () => Promise<MarketplaceAdsFeed>;
}) {
  const [feed, setFeed] = useState<MarketplaceAdsFeed | null>(null);
  useEffect(() => {
    let active = true;
    load().then(
      (loaded) => {
        if (active) setFeed(loaded);
      },
      () => undefined
    );
    return () => {
      active = false;
    };
    // Loaded once per home view; the server's cycle decides what changes.
  }, []);
  const ads = feed?.ads.slice(0, maximumAds) ?? [];
  if (feed === null || ads.length === 0) return null;
  return (
    <section
      className="marketplace-ads"
      aria-label={`Marketplace ads from ${feed.distributedBy.name}`}
    >
      <p className="marketplace-ads-heading">
        {feed.distributedBy.label} · from {feed.distributedBy.name}
      </p>
      <ul>
        {ads.map((ad) => (
          <li key={ad.placementId} className="marketplace-ad">
            <a href={routes.storefrontProduct(ad.seller.grogoniId, ad.productId)}>
              <strong>{ad.productName}</strong>
              <span>
                {formatAdPrice(ad)}
                {ad.unit ? ` / ${ad.unit}` : ""}
              </span>
            </a>
            <a className="marketplace-ad-seller" href={routes.publicAgent(ad.seller.grogoniId)}>
              Sold by {ad.seller.name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
