import type { Dispatch, SetStateAction } from "react";
import type {
  MultiShopDiscoveryResult,
  ShopContext,
  MultiShopCartItem
} from "@grogoni/shared-types";
import type { ChatMessage } from "./app-shell";
import { postJson } from "./api-helpers";

export async function submitMultiShopDiscoveryChat(input: {
  accountId: string;
  scope: string;
  message: string;
  conversationId: string | null;
  shoppingSessionId: string;
  rememberedSessionIds: Map<string, string>;
  reply: (body: string) => Promise<void>;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStatusMessage: (message: string) => void;
  onDiscoveryResults?: (results: MultiShopDiscoveryResult, shops: ShopContext[]) => void;
}): Promise<void> {
  const { message, conversationId, reply, setChatMessages, setStatusMessage, onDiscoveryResults } =
    input;

  setStatusMessage("Searching across shops...");

  const discovery = await postJson<{
    discovery: MultiShopDiscoveryResult;
    activeShops: ShopContext[];
  }>("/buy/multi-shop/discover", {
    query: message,
    maxResults: 8,
    sortBy: "price_asc"
  });

  if (onDiscoveryResults) {
    onDiscoveryResults(discovery.discovery, discovery.activeShops);
  }

  const productCards = discovery.discovery.results
    .map(
      (product) => `
• ${product.name} (${product.unit})
  Price: KES ${product.sellingPrice} from ${product.shopName}
  Stock: ${product.quantity} units available
  Rating: ${product.shopRating}★ (${product.shopReviewCount} reviews)
  Delivery: ${product.deliveryDays} day(s), KES ${product.deliveryPrice}
`
    )
    .join("\n");

  const reply_text =
    discovery.discovery.results.length > 0
      ? `Found ${discovery.discovery.results.length} sellers with what you're looking for:\n${productCards}\nClick any product to add it to your cart.`
      : `No sellers found for "${message}". Try a different search term.`;

  await reply(reply_text);

  for (const product of discovery.discovery.results) {
    const productMessage: ChatMessage = {
      id: `product-${product.productId}`,
      author: "grogoniclaw",
      body: `${product.name} from ${product.shopName}`,
      content: {
        type: "multi-shop-product",
        productId: product.productId,
        shopId: product.shopId,
        name: product.name,
        shopName: product.shopName,
        price: product.sellingPrice,
        currency: product.currency,
        rating: product.shopRating,
        quantity: product.quantity,
        deliveryDays: product.deliveryDays
      },
      createdAt: new Date().toISOString(),
      status: "delivered"
    };

    if (conversationId) {
      await postJson("/v1/messages", {
        conversationId,
        clientMessageId: productMessage.id,
        author: "grogoniclaw",
        content: productMessage.content,
        clientTimestamp: productMessage.createdAt
      });
    }

    setChatMessages((messages) => [...messages, productMessage]);
  }

  setStatusMessage("Ready to add items to cart or browse other shops");
}

export async function addItemToMultiShopCart(input: {
  productId: string;
  productName: string;
  shopId: string;
  shopName: string;
  quantity: number;
  price: number;
  conversationId: string | null;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
}): Promise<void> {
  const {
    productId,
    productName,
    shopId,
    shopName,
    quantity,
    price,
    conversationId,
    setChatMessages
  } = input;

  const cartItem: MultiShopCartItem = {
    productId,
    productName,
    quantity,
    sellingPrice: price,
    shopId,
    shopName,
    addedAt: new Date().toISOString()
  };

  const confirmMessage: ChatMessage = {
    id: `cart-${productId}-${Date.now()}`,
    author: "grogoniclaw",
    body: `Added ${quantity}x ${productName} from ${shopName}`,
    content: {
      type: "multi-shop-cart-item",
      item: cartItem
    },
    createdAt: new Date().toISOString(),
    status: "delivered"
  };

  if (conversationId) {
    await postJson("/v1/messages", {
      conversationId,
      clientMessageId: confirmMessage.id,
      author: "grogoniclaw",
      content: confirmMessage.content,
      clientTimestamp: confirmMessage.createdAt
    });
  }

  setChatMessages((messages) => [...messages, confirmMessage]);
}

export function isMultiShopDiscoveryRequest(message: string): boolean {
  const keywords = [
    "find",
    "search",
    "compare",
    "where can i",
    "where to buy",
    "best price",
    "looking for",
    "need",
    "want to buy"
  ];
  return keywords.some((keyword) => message.toLowerCase().includes(keyword));
}

export async function viewUnifiedCheckout(input: {
  items: MultiShopCartItem[];
  conversationId: string | null;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
}): Promise<void> {
  const { items, conversationId, setChatMessages } = input;

  const checkoutMessage: ChatMessage = {
    id: `unified-checkout-${Date.now()}`,
    author: "grogoniclaw",
    body: "Your unified checkout from multiple shops",
    content: {
      type: "unified-multi-shop-checkout",
      items,
      itemCount: items.length,
      shopCount: new Set(items.map((i) => i.shopId)).size
    },
    createdAt: new Date().toISOString(),
    status: "delivered"
  };

  if (conversationId) {
    await postJson("/v1/messages", {
      conversationId,
      clientMessageId: checkoutMessage.id,
      author: "grogoniclaw",
      content: checkoutMessage.content,
      clientTimestamp: checkoutMessage.createdAt
    });
  }

  setChatMessages((messages) => [...messages, checkoutMessage]);
}
