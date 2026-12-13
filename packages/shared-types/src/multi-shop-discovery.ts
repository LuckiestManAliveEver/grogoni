export interface MultiShopProductResult {
  productId: string;
  name: string;
  description?: string;
  unit: string;
  sellingPrice: number;
  currency: string;
  quantity: number;
  imageUrl?: string;
  shopId: string;
  shopName: string;
  shopRating: number;
  shopReviewCount: number;
  deliveryDays: number;
  deliveryPrice: number;
  inStock: boolean;
  sourceType: "grogoni" | "external_webhook" | "external_api";
}

export interface MultiShopQuery {
  query: string;
  priceMin?: number;
  priceMax?: number;
  maxResults?: number;
  sortBy?: "price_asc" | "price_desc" | "rating" | "delivery_time";
}

export interface MultiShopDiscoveryResult {
  requestId: string;
  query: string;
  results: MultiShopProductResult[];
  totalResultsAvailable: number;
  searchedShopIds: string[];
  executedAt: string;
}

export interface ShopContext {
  shopId: string;
  shopName: string;
  shopCategory?: string;
  rating: number;
  reviewCount: number;
  isConnected: boolean;
  catalogSize: number;
  avatarUrl?: string;
}

export interface MultiShopCartItem {
  productId: string;
  productName: string;
  quantity: number;
  sellingPrice: number;
  shopId: string;
  shopName: string;
  addedAt: string;
}

export interface MultiShopCheckoutSummary {
  cartId: string;
  items: MultiShopCartItem[];
  itemsByShop: Record<string, MultiShopCartItem[]>;
  subtotalByShop: Record<string, number>;
  deliveryByShop: Record<string, number>;
  grandTotal: number;
  grandDelivery: number;
  estimatedDelivery: {
    earliest: string;
    latest: string;
  };
}

export interface ShopAgentMessage {
  shopId: string;
  shopName: string;
  agentName?: string;
  agentAvatarUrl?: string;
  message: string;
  timestamp: string;
  messageType: "text" | "quote" | "product_suggestion" | "delivery_update";
}

export interface BuyerMultiShopTurnResult {
  reply: string;
  multiShopResults?: MultiShopDiscoveryResult;
  activeShops?: ShopContext[];
  cartSummary?: MultiShopCheckoutSummary;
  checkoutId?: string;
  pendingCheckout?: boolean;
  shopAgentMessages?: ShopAgentMessage[];
}
