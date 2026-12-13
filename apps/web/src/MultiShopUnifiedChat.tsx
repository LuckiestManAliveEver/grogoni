import { useState } from "react";
import type { BuyFeedSummary, BuyResultSummary, GrogoniMode } from "@grogoni/shared-types";
import type { BuyCartItem } from "./grogoni-application-shared";
import { StatusResultCard } from "./StatusResultCard";
import UnifiedCartSummary from "./UnifiedCartSummary";
import { HomeMarketplace } from "./HomeMarketplaceSlot";
import { HomeSuggestionChips } from "./HomeSuggestionChips";

export interface MultiShopUnifiedChatProps {
  feed: BuyFeedSummary | null;
  isSearching: boolean;
  cart: BuyCartItem[];
  isCheckingOut: boolean;
  onSearch: (query: string) => void;
  onAddToCart: (result: BuyResultSummary) => void;
  onRemoveFromCart: (id: string) => void;
  onCheckout: () => void;
}

export function MarketplaceHome(
  props: MultiShopUnifiedChatProps & {
    signedIn: boolean;
    hasBusiness: boolean;
    mode: GrogoniMode;
    onCreateShop: () => void;
    onPrompt: (prompt: string) => void;
  }
) {
  return (
    <>
      <HomeMarketplace
        signedIn={props.signedIn}
        hasBusiness={props.hasBusiness}
        onCreateShop={props.onCreateShop}
      />
      {props.mode === "marketplace" && props.signedIn ? <MultiShopUnifiedChat {...props} /> : null}
      {props.mode === "seller" && props.hasBusiness ? null : (
        <HomeSuggestionChips onSelect={props.onPrompt} seller={false} />
      )}
    </>
  );
}

export function MultiShopUnifiedChat(props: MultiShopUnifiedChatProps) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("relevance");
  const results = [...(props.feed?.results ?? [])];
  if (sort !== "relevance") {
    results.sort((left, right) => {
      if (left.price === null) return right.price === null ? 0 : 1;
      if (right.price === null) return -1;
      return sort === "price-asc" ? left.price - right.price : right.price - left.price;
    });
  }

  return (
    <section className="record-form multi-shop-unified-chat" aria-label="Shop across sellers">
      <div className="section-heading">
        <h3>Shop across sellers</h3>
        <p>Find products, compare prices, and request orders from several shops in one basket.</p>
      </div>
      <form
        className="buy-search-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim() && !props.isSearching) props.onSearch(query.trim());
        }}
      >
        <label>
          Find products
          <input
            type="search"
            maxLength={120}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="What are you looking for?"
          />
        </label>
        <button type="submit" disabled={props.isSearching || !query.trim()}>
          {props.isSearching ? "Searching…" : "Search shops"}
        </button>
      </form>
      {props.feed !== null ? (
        <div
          className="buy-feed"
          aria-label="Products across sellers"
          aria-busy={props.isSearching}
        >
          <p role="status">
            {results.length} results for “{props.feed.query}”
          </p>
          {results.length === 0 ? (
            <p>Try another product or shop name.</p>
          ) : (
            <>
              <label>
                Sort products
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="relevance">Most relevant</option>
                  <option value="price-asc">Price: low to high</option>
                  <option value="price-desc">Price: high to low</option>
                </select>
              </label>
              {results.map((result) => (
                <StatusResultCard
                  key={result.id}
                  result={result}
                  isAuthenticated
                  onAddToCart={props.onAddToCart}
                />
              ))}
            </>
          )}
        </div>
      ) : null}
      {props.cart.length > 0 ? (
        <UnifiedCartSummary
          items={props.cart}
          isCheckingOut={props.isCheckingOut}
          onRemove={props.onRemoveFromCart}
          onCheckout={props.onCheckout}
        />
      ) : null}
    </section>
  );
}
