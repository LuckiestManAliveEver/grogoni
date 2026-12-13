import { Suspense, useState } from "react";

import {
  commerceAddressFromGrogoniId,
  type BuyFeedSummary,
  type BuyResultSummary
} from "@grogoni/shared-types";

import { routes } from "./routes";
import { apiFetch } from "./lib/api";
import { getUserFacingErrorMessage } from "./user-facing-error";
import { ShopDirectoryFilters } from "./ShopDirectoryFilters";
import { shopCategoryLabels, type ShopDirectoryFilter } from "./shop-directory";
import { StatusResultCard } from "./StatusResultCard";
import { agentMandateSummary, staffGateSentence } from "./agent-mandate";
import { ShopSign } from "./ShopSign";
import { BuyerHome, useBuyerHome } from "./BuyerHome";
import CatalogueBrowsePanel from "./CatalogueBrowsePanel";
import type { ProductSummary } from "@grogoni/shared-types";

import {
  type BuyCartItem,
  type PublicStorefrontSummary,
  UnifiedCartSummary
} from "./grogoni-application-shared";

export interface MarketplaceModeCardProps {
  businessId?: string | null;
  onProductsDuplicated?: (products: ProductSummary[]) => void;
  businessName: string;
  hasBusiness: boolean;
  isAuthenticated: boolean;
  isIntro: boolean;
  isLoadingStorefronts: boolean;
  productCount: number;
  publicStorefronts: PublicStorefrontSummary[];
  grogoniId: string;
  buyFeed: BuyFeedSummary | null;
  isSearchingBuyFeed: boolean;
  buyCart: BuyCartItem[];
  isCheckingOut: boolean;
  onOpenStore: () => void;
  onCompleteIntro: () => void;
  onPrompt: (prompt: string) => void;
  onRefreshStorefronts: (filter?: ShopDirectoryFilter) => void;
  onSell: () => void;
  onSearchBuyFeed: (query: string) => void;
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
  onRemoveFromCart: (cartItemId: string) => void;
  onCheckout: () => void;
  onSignUp: () => void;
}

export function MarketplaceModeCard({
  businessId,
  onProductsDuplicated,
  businessName,
  hasBusiness,
  isAuthenticated,
  isIntro,
  isLoadingStorefronts,
  productCount,
  publicStorefronts,
  grogoniId,
  buyFeed,
  isSearchingBuyFeed,
  buyCart,
  isCheckingOut,
  onOpenStore,
  onCompleteIntro,
  onPrompt,
  onRefreshStorefronts,
  onSell,
  onSearchBuyFeed,
  onAddToCart,
  onRemoveFromCart,
  onCheckout,
  onSignUp
}: MarketplaceModeCardProps) {
  const [buyQueryDraft, setBuyQueryDraft] = useState("");
  const [copyingCatalogue, setCopyingCatalogue] = useState(false);
  // Shops whose updates the buyer turned off here: their statuses leave this feed at once.
  const [mutedShops, setMutedShops] = useState<ReadonlySet<string>>(new Set());
  const [muteNotice, setMuteNotice] = useState("");
  async function muteShop(businessId: string, shopName: string) {
    try {
      await apiFetch(`/v1/broadcast-preferences/${encodeURIComponent(businessId)}`, {
        method: "PUT",
        body: { receive: false }
      });
      setMutedShops((current) => new Set([...current, businessId]));
      setMuteNotice(
        `You won't see updates from ${shopName}. Turn them back on in Contacts, under Contact privacy.`
      );
    } catch (error) {
      setMuteNotice(getUserFacingErrorMessage(error));
    }
  }
  const visibleResults =
    buyFeed?.results.filter(
      (result) => !result.sourceBusinessId || !mutedShops.has(result.sourceBusinessId)
    ) ?? [];
  // The owner's own shop is listed but has no category or place: nudge them to add both.
  const buyerHome = useBuyerHome(isAuthenticated && !isIntro);
  const ownStorefront = publicStorefronts.find((storefront) => storefront.grogoniId === grogoniId);
  const unlistedOwnShop =
    hasBusiness && ownStorefront !== undefined && !ownStorefront.category && !ownStorefront.place;
  return (
    <section className="generated-card-message mode-card" aria-label="Explore the marketplace">
      <div className="mode-card-heading">
        <span className="mode-badge">Buy</span>
        <h2>{isIntro ? "Buy on Grogoni" : "What are you looking for?"}</h2>
        <p>
          {isIntro
            ? "Find nearby shops, compare offers, and message sellers from this conversation."
            : "Ask naturally, or start with one of these suggestions."}
        </p>
      </div>
      {isIntro ? (
        <button type="button" onClick={onCompleteIntro}>
          Start exploring
        </button>
      ) : null}
      {!isAuthenticated ? (
        <div className="guest-browsing-note">
          <strong>Browsing as a guest</strong>
          <span>Open shops and explore their public catalogues without creating an account.</span>
          <button type="button" className="secondary" onClick={onSignUp}>
            Sign up to message sellers and check out
          </button>
        </div>
      ) : (
        <div className="marketplace-prompts" aria-label="Marketplace suggestions">
          <button type="button" onClick={() => onPrompt("Show me shops near me")}>
            Shops near me
          </button>
          <button type="button" onClick={() => onPrompt("Show me today's offers")}>
            Today&apos;s offers
          </button>
          <button type="button" onClick={() => onPrompt("Find affordable essentials")}>
            Affordable essentials
          </button>
        </div>
      )}
      {buyerHome !== null ? <BuyerHome home={buyerHome} onAddToCart={onAddToCart} /> : null}
      <form
        className="buy-search-form"
        aria-label="Search to buy"
        onSubmit={(event) => {
          event.preventDefault();
          onSearchBuyFeed(buyQueryDraft);
        }}
      >
        <input
          type="search"
          placeholder="What are you looking for?"
          value={buyQueryDraft}
          onChange={(event) => setBuyQueryDraft(event.target.value)}
        />
        <button type="submit" disabled={isSearchingBuyFeed}>
          {isSearchingBuyFeed ? "Searching…" : "Search"}
        </button>
      </form>
      {buyFeed !== null ? (
        <div className="buy-feed" aria-label="Search results">
          {muteNotice ? (
            <p className="shell-note" role="status">
              {muteNotice}
            </p>
          ) : null}
          {visibleResults.length === 0 ? (
            <p className="marketplace-directory-status">
              No results for &quot;{buyFeed.query}&quot;.
            </p>
          ) : (
            visibleResults.map((result) => (
              <StatusResultCard
                key={result.id}
                result={result}
                isAuthenticated={isAuthenticated}
                onAddToCart={onAddToCart}
                onSignUp={onSignUp}
                onMuteShop={(businessId) =>
                  void muteShop(businessId, result.sourceBusinessName ?? result.sourceLabel)
                }
              />
            ))
          )}
          {buyFeed.marketplaceConnectorAvailable ? null : (
            <p className="shell-note">
              External marketplace results aren&apos;t connected yet - showing your contacts and
              catalogue only.
            </p>
          )}
        </div>
      ) : null}
      {buyCart.length > 0 ? (
        <Suspense fallback={<div className="inline-loading-card">Opening cart…</div>}>
          <UnifiedCartSummary
            items={buyCart}
            isCheckingOut={isCheckingOut}
            onRemove={onRemoveFromCart}
            onCheckout={onCheckout}
          />
        </Suspense>
      ) : null}
      <div className="marketplace-directory-heading">
        <div>
          <span>Public marketplace</span>
          <h3>Explore shops</h3>
        </div>
        <button className="secondary" type="button" onClick={() => onRefreshStorefronts()}>
          Refresh
        </button>
      </div>
      <ShopDirectoryFilters onSearch={onRefreshStorefronts} />
      {businessId ? (
        <div className="row-actions">
          <button type="button" onClick={() => setCopyingCatalogue((open) => !open)}>
            {copyingCatalogue ? "Close catalogue copying" : "Copy products to my inventory"}
          </button>
        </div>
      ) : null}
      {businessId && copyingCatalogue ? (
        <CatalogueBrowsePanel
          businessId={businessId}
          {...(onProductsDuplicated ? { onDuplicated: onProductsDuplicated } : {})}
          onClose={() => setCopyingCatalogue(false)}
        />
      ) : null}
      {isLoadingStorefronts ? (
        <p className="marketplace-directory-status" role="status">
          Loading public shops…
        </p>
      ) : publicStorefronts.length === 0 ? (
        <p className="marketplace-directory-status">No public shops match. Try another search.</p>
      ) : (
        <div className="marketplace-directory" aria-label="Public shops">
          {publicStorefronts.map((storefront) => (
            <a
              className={`public-shop-card${storefront.pinned ? " pinned-shop-card" : ""}`}
              href={routes.publicAgent(storefront.agentId)}
              key={storefront.agentId}
            >
              <span className={`presence-label ${storefront.presence.status}`}>
                <ShopSign status={storefront.presence.status} compact />
              </span>
              {storefront.pinned ? <span className="pinned-shop-label">Pinned</span> : null}
              <strong>{storefront.businessName}</strong>
              <small>{storefront.commerceAddress}</small>
              {storefront.category || storefront.place ? (
                <small className="public-shop-listing">
                  {[
                    storefront.category ? shopCategoryLabels[storefront.category] : null,
                    storefront.place
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              ) : null}
              {storefront.operatedBy === "marketplace_agent" ? (
                <small className="pinned-shop-note">
                  Demo shop run by the Marketplace Agent · demo prices, no payment
                </small>
              ) : null}
              {storefront.agentMandate && storefront.operatedBy !== "marketplace_agent" ? (
                <small className="public-shop-mandate">
                  {[
                    agentMandateSummary(storefront.agentMandate),
                    staffGateSentence(storefront.agentMandate)
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              ) : null}
              <p>
                {storefront.products.length === 0
                  ? "No public catalogue items"
                  : storefront.products
                      .slice(0, 3)
                      .map((product) => product.name)
                      .join(" · ")}
              </p>
              <span>Open shop →</span>
            </a>
          ))}
        </div>
      )}
      {hasBusiness ? (
        <article className="shop-discovery-card">
          <button className="shop-discovery-identity" type="button" onClick={onOpenStore}>
            <span>Your shop</span>
            <h3>{businessName}</h3>
            <p>
              {commerceAddressFromGrogoniId(grogoniId)} · {productCount} catalogue{" "}
              {productCount === 1 ? "item" : "items"}
            </p>
          </button>
          {unlistedOwnShop ? (
            <p className="shop-directory-nudge" role="note">
              Buyers can&apos;t find {businessName} by what it sells or where it is yet. Add both in
              Manage, under Shop directory.
            </p>
          ) : null}
          <div className="compact-actions">
            <button type="button" onClick={onOpenStore}>
              Open store
            </button>
            <button className="secondary" type="button" onClick={onSell}>
              Manage
            </button>
          </div>
        </article>
      ) : (
        <article className="shop-discovery-card">
          <div>
            <span>Want to sell?</span>
            <h3>Set up your business</h3>
            <p>
              {isAuthenticated
                ? "Create your shop when you are ready."
                : "Keep browsing freely. Create an account only when you are ready to sell."}
            </p>
          </div>
          <div className="compact-actions">
            <button type="button" onClick={onSell}>
              Set up business
            </button>
          </div>
        </article>
      )}
    </section>
  );
}
