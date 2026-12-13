import { useState, useCallback, useRef, useEffect } from "react";
import type {
  MultiShopProductResult,
  ShopContext,
  MultiShopCartItem,
  MultiShopCheckoutSummary
} from "@grogoni/shared-types";
import { submitMultiShopDiscoveryChat, addItemToMultiShopCart } from "./multi-shop-discovery-chat";
import type { ChatMessage } from "./app-shell";
import "./multi-shop-unified-chat.css";

interface MultiShopUnifiedChatProps {
  conversationId: string | null;
  accountId: string;
  scope: string;
  shoppingSessionId: string;
  rememberedSessionIds: Map<string, string>;
  onClose?: () => void;
}

export function MultiShopUnifiedChat({
  conversationId,
  accountId,
  scope,
  shoppingSessionId,
  rememberedSessionIds,
  onClose
}: MultiShopUnifiedChatProps) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [statusMessage, setStatusMessage] = useState(
    "Welcome to Grogoni marketplace. Search for anything."
  );
  const [isLoading, setIsLoading] = useState(false);
  const [activeShops, setActiveShops] = useState<ShopContext[]>([]);
  const [cart, setCart] = useState<MultiShopCartItem[]>([]);
  const [checkoutSummary, setCheckoutSummary] = useState<MultiShopCheckoutSummary | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [chatMessages]);

  const reply = useCallback(async (body: string) => {
    const message: ChatMessage = {
      id: `msg-${Date.now()}`,
      author: "grogoniclaw",
      body,
      content: { type: "text", text: body },
      createdAt: new Date().toISOString(),
      status: "delivered"
    };
    setChatMessages((prev) => [...prev, message]);
  }, []);

  const handleSearch = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        setStatusMessage("Please enter what you're looking for.");
        return;
      }

      setIsLoading(true);
      setStatusMessage("Searching across shops...");

      try {
        const userMessage: ChatMessage = {
          id: `msg-${Date.now()}`,
          author: "contact",
          body: query,
          content: { type: "text", text: query },
          createdAt: new Date().toISOString(),
          status: "delivered"
        };
        setChatMessages((prev) => [...prev, userMessage]);

        await submitMultiShopDiscoveryChat({
          accountId,
          scope,
          message: query,
          conversationId,
          shoppingSessionId,
          rememberedSessionIds,
          reply,
          setChatMessages,
          setStatusMessage,
          onDiscoveryResults: (_results, shops) => {
            setActiveShops(shops);
          }
        });
      } catch (error) {
        const errorMsg =
          error instanceof Error ? error.message : "Search failed. Please try again.";
        setStatusMessage(errorMsg);
        await reply(`Error: ${errorMsg}`);
      } finally {
        setIsLoading(false);
        setInputValue("");
      }
    },
    [accountId, scope, conversationId, shoppingSessionId, rememberedSessionIds, reply]
  );

  const handleAddToCart = useCallback(
    async (product: MultiShopProductResult) => {
      const newItem: MultiShopCartItem = {
        productId: product.productId,
        productName: product.name,
        quantity: 1,
        sellingPrice: product.sellingPrice,
        shopId: product.shopId,
        shopName: product.shopName,
        addedAt: new Date().toISOString()
      };

      setCart((prev) => [...prev, newItem]);

      await addItemToMultiShopCart({
        productId: product.productId,
        productName: product.name,
        shopId: product.shopId,
        shopName: product.shopName,
        quantity: 1,
        price: product.sellingPrice,
        conversationId,
        setChatMessages
      });

      setStatusMessage(`Added ${product.name} to cart`);
    },
    [conversationId]
  );

  const handleCheckout = useCallback(async () => {
    if (cart.length === 0) {
      setStatusMessage("Add items to cart before checkout");
      return;
    }

    setIsLoading(true);
    setStatusMessage("Preparing checkout...");

    try {
      const response = await fetch("/buy/multi-shop/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart })
      });

      if (!response.ok) {
        throw new Error("Checkout failed");
      }

      const summary = (await response.json()) as MultiShopCheckoutSummary;
      setCheckoutSummary(summary);
      setStatusMessage("Ready to complete purchase");
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Checkout failed";
      setStatusMessage(errorMsg);
    } finally {
      setIsLoading(false);
    }
  }, [cart]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputValue.trim()) {
      handleSearch(inputValue);
    }
  };

  return (
    <div className="multi-shop-unified-chat">
      <div className="multi-shop-header">
        <div className="multi-shop-title">
          <h1>Grogoni Marketplace</h1>
          <p>Find products from multiple sellers in one place</p>
        </div>
        {onClose && (
          <button className="close-btn" onClick={onClose} aria-label="Close marketplace">
            ✕
          </button>
        )}
      </div>

      <div className="multi-shop-container">
        {/* Chat messages area */}
        <div className="multi-shop-messages">
          {chatMessages.length === 0 && (
            <div className="multi-shop-empty-state">
              <div className="empty-icon">🛍️</div>
              <h2>Start shopping</h2>
              <p>Search for products you need. We'll find them from multiple sellers.</p>
              <div className="search-suggestions">
                {["Rice", "Vegetables", "Fruits", "Electronics"].map((suggestion) => (
                  <button
                    key={suggestion}
                    className="suggestion-btn"
                    onClick={() => handleSearch(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {chatMessages.map((msg) => (
            <div key={msg.id} className={`multi-shop-message ${msg.author}`}>
              {msg.author === "grogoniclaw" && msg.content?.type === "multi-shop-product" ? (
                (() => {
                  const content = msg.content as Extract<
                    typeof msg.content,
                    { type: "multi-shop-product" }
                  >;
                  return (
                    <div className="product-card">
                      <div className="product-header">
                        <div className="product-info">
                          <h3>{content.name}</h3>
                          <div className="product-shop">
                            <span className="shop-name">{content.shopName}</span>
                            <span className="shop-rating">
                              ★{content.rating?.toFixed(1) || "4.5"}
                            </span>
                          </div>
                        </div>
                        <div className="product-price">
                          KES {content.price?.toLocaleString() || "0"}
                        </div>
                      </div>
                      <div className="product-details">
                        <span>Stock: {content.quantity} available</span>
                        <span>Delivery: {content.deliveryDays} day(s)</span>
                      </div>
                      <button
                        className="add-btn"
                        onClick={() => {
                          const product: MultiShopProductResult = {
                            productId: content.productId as string,
                            name: content.name as string,
                            unit: "unit",
                            sellingPrice: content.price as number,
                            currency: "KES",
                            quantity: content.quantity as number,
                            shopId: content.shopId as string,
                            shopName: content.shopName as string,
                            shopRating: content.rating as number,
                            shopReviewCount: 100,
                            deliveryDays: content.deliveryDays as number,
                            deliveryPrice: 300,
                            inStock: true,
                            sourceType: "grogoni"
                          };
                          handleAddToCart(product);
                        }}
                      >
                        Add to cart
                      </button>
                    </div>
                  );
                })()
              ) : msg.author === "grogoniclaw" && msg.content?.type === "multi-shop-cart-item" ? (
                <div className="cart-confirmation">✓ {msg.body}</div>
              ) : (
                <div className="message-bubble">{msg.body}</div>
              )}
            </div>
          ))}

          <div ref={messagesEndRef} />
        </div>

        {/* Sidebar */}
        <div className="multi-shop-sidebar">
          {/* Active shops */}
          {activeShops.length > 0 && (
            <div className="sidebar-section">
              <h3>Active sellers</h3>
              <div className="shops-list">
                {activeShops.map((shop) => (
                  <div key={shop.shopId} className="shop-item">
                    <div className="shop-name">{shop.shopName}</div>
                    <div className="shop-meta">
                      <span>★ {shop.rating}</span>
                      <span>{shop.catalogSize} items</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cart */}
          <div className="sidebar-section cart-section">
            <h3>Your cart ({cart.length})</h3>
            {cart.length > 0 ? (
              <>
                <div className="cart-items">
                  {cart.map((item, idx) => (
                    <div key={idx} className="cart-item">
                      <div className="item-name">{item.productName}</div>
                      <div className="item-meta">
                        <span>{item.shopName}</span>
                        <span>KES {item.sellingPrice.toLocaleString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="cart-total">
                  Total: KES{" "}
                  {cart
                    .reduce((sum, item) => sum + item.sellingPrice * item.quantity, 0)
                    .toLocaleString()}
                </div>
                <button className="checkout-btn" onClick={handleCheckout} disabled={isLoading}>
                  {isLoading ? "Processing..." : "Proceed to checkout"}
                </button>
              </>
            ) : (
              <p className="empty-cart">Add items to cart</p>
            )}
          </div>

          {/* Status */}
          <div className="sidebar-section status-section">
            <p className="status-message">{statusMessage}</p>
          </div>
        </div>
      </div>

      {/* Search input */}
      <form className="multi-shop-input-area" onSubmit={handleSubmit}>
        <input
          type="text"
          placeholder="Search for products, sellers, or what you need..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          disabled={isLoading}
          className="search-input"
        />
        <button type="submit" disabled={isLoading} className="search-btn">
          {isLoading ? "Searching..." : "Search"}
        </button>
      </form>

      {/* Checkout modal */}
      {checkoutSummary && (
        <div className="checkout-modal-overlay" onClick={() => setCheckoutSummary(null)}>
          <div className="checkout-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Your order summary</h2>
            <div className="checkout-details">
              {Object.entries(checkoutSummary.itemsByShop).map(([shopId, items]) => (
                <div key={shopId} className="shop-section">
                  <h3>{items[0]?.shopName}</h3>
                  {items.map((item, idx) => (
                    <div key={idx} className="checkout-item">
                      <span>{item.productName}</span>
                      <span>KES {item.sellingPrice.toLocaleString()}</span>
                    </div>
                  ))}
                  <div className="shop-subtotal">
                    Subtotal: KES {checkoutSummary.subtotalByShop[shopId]?.toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
            <div className="checkout-total">
              <strong>Grand Total: KES {checkoutSummary.grandTotal.toLocaleString()}</strong>
            </div>
            <div className="checkout-delivery">
              <p>
                Delivery: {checkoutSummary.estimatedDelivery.earliest} to{" "}
                {checkoutSummary.estimatedDelivery.latest}
              </p>
            </div>
            <button className="complete-btn">Complete purchase</button>
            <button className="cancel-btn" onClick={() => setCheckoutSummary(null)}>
              Continue shopping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
