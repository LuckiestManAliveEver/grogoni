# Multi-shop unified chat: "Market at your fingertips"

**Objective**: Enable customers to browse, compare, contact vendors, and purchase from multiple shops without leaving a single chat session.

**Status**: Architecture documented. Prototype implemented in `/services/api/src/cp2/domains/multi-shop-discovery/` and `/apps/web/src/multi-shop-discovery-chat.ts`. Not production-deployed; design ready for development iteration.

---

## Vision

A customer opens a chat and says "I need rice, 500–2000 KES." Grogoni instantly shows products from every connected vendor, ranked by price/rating/delivery time. The customer can:

- **Browse** products side-by-side across shops
- **Compare** prices and reviews without navigating elsewhere
- **Contact** shop staff directly in the same chat
- **Build a cart** from multiple vendors
- **Checkout** in one transaction (split invoices per shop)

No navigation. No tab switching. No app jumping. Everything in one conversation.

---

## Architecture overview

```
Customer (chat)
      ↓
      ├─→ [Public API] /buy/multi-shop/discover
      │                /buy/multi-shop/cart
      │                /buy/multi-shop/shops/:shopId
      ├─→ [messaging domain] (extended)
      │   - Multi-shop conversation context
      │   - Shop-aware message routing
      ├─→ [multi-shop-discovery service] (NEW)
      │   - Cross-shop product search
      │   - Price/rating/delivery filtering
      │   - Shop context aggregation
      ├─→ [commerce domain] (extended)
      │   - Multi-shop cart
      │   - Unified checkout
      │   - Per-shop invoices & payment split
      └─→ [External shop integrations]
          - Webhooks (inbound product updates)
          - Polling (inventory sync)
          - API bridges (inventory, pricing, ordering)
```

---

## Core domains

### 1. **multi-shop-discovery** (NEW SERVICE)

**Responsibility**: Search and aggregate products across grogoni shops + external vendor APIs.

**Location**: `services/api/src/cp2/domains/multi-shop-discovery/`

**Key operations**:

- `discoverProducts(query, filters)` → ranked list of products from all shops
- `getShopContext(shopId)` → shop metadata (name, rating, catalog size)
- `getShopsFromResults(results)` → list of shops in a discovery result
- `createMultiShopCart(items)` → aggregate cart with per-shop subtotals/delivery

**Filters**:

- Price range (min/max)
- In-stock only
- Max results
- Sort by: price ↑/↓, rating, delivery time

**Data sources**:

1. **Grogoni shops** (native): Query via `store.searchBuyFeed()` → results map to `MultiShopProductResult`
2. **External shops** (future): Webhook ingestion or polling adapters (see "External integration" below)

**Example flow**:

```typescript
const discovery = domain.discoverProducts({
  sessionId,
  query: {
    query: "rice",
    priceMin: 500,
    priceMax: 2000,
    sortBy: "price_asc",
    maxResults: 8
  }
});

// Returns:
// {
//   results: [
//     { productId, name, price, shopId, shopName, rating, ... },
//     { ... }
//   ],
//   searchedShopIds: ["shop1", "shop2"],
//   totalResultsAvailable: 15
// }
```

### 2. **messaging** (EXTENDED)

**Current**: Conversations, messages, channels, provider adapters (Telegram, WhatsApp, SMS).

**Extended for multi-shop**:

- `shop_id` in conversation metadata (nullable; NULL = cross-shop session, UUID = vendor chat)
- `message_type` enum: `'product'`, `'agent'`, `'quote'`, `'checkout'`, `'system'`
- Product card rendering includes shop source badge
- Vendor messages route through `shop-contact-routing` service → unified chat thread

**Database changes**:

```sql
ALTER TABLE conversations ADD COLUMN shop_id UUID;
  -- Nullable. If set, conversation is 1:1 with that shop.
  -- NULL = customer chat with unified discovery.

ALTER TABLE messages ADD COLUMN message_type TEXT;
  -- Enum: 'text', 'product', 'agent', 'quote', 'checkout', 'system'
  -- Signals what kind of content the message is.
```

### 3. **commerce** (EXTENDED)

**Current**: Single-shop cart, checkout, invoices, payments, fulfillment.

**Extended for multi-shop**:

#### Multi-shop cart

- Cart items tagged with `shopId`
- Subtotal computed per shop
- Delivery cost aggregated across shops

#### Unified checkout

- Accepts items from N shops
- Creates N invoices (one per shop)
- Single payment event (split across invoices or one transaction)
- Routes fulfillment per shop

#### Invoice model change

```typescript
// Existing
invoice {
  id, businessId, lineItems[], total, status
}

// Extended
invoice {
  id, businessId, lineItems[], total, status,
  source_shop_id,        // Which shop supplied these items
  invoice_group_id       // Links all invoices in one checkout
}
```

#### Checkout flow

1. Customer adds items from multiple shops to unified cart
2. `POST /commerce/checkout` with multi-shop items
3. Backend creates invoice for each shop
4. Single payment processes (can be split by invoice)
5. Each invoice enters shop-specific fulfillment pipeline

---

## Shop contact routing (NEW SERVICE)

**Responsibility**: Bridge customer ↔ shop staff conversations within the unified chat.

**Location**: `services/api/src/cp2/domains/shop-contact-routing/` (future)

**Flow**:

```
Customer: "Do you have bulk discounts?"
    ↓
[shop-contact-routing] detects shop context
    ↓
Routes to shop agent (Telegram/WhatsApp/SMS)
    ↓
Shop agent: "Yes, 15% off for 50kg+"
    ↓
[shop-contact-routing] injects reply into customer chat
    ↓
Customer sees shop agent's message in same thread
```

**Key design**:

- Each shop maintains its own agent/staff connection (Telegram bot, WhatsApp business, etc.)
- Grogoni routes inbound/outbound as a bridge, not a replacement
- Shop control over response time / availability
- Payment & fulfillment stay on grogoni (shop can't intercept)

---

## External shop integration

### Webhook model (preferred)

External shops push product updates to grogoni via authenticated webhook:

```
POST /public/webhooks/external-shop-sync
{
  shop: {
    id: "external-shop-example",
    name: "Retailer Co.",
    sourceType: "external_api"
  },
  products: [
    {
      externalId: "SKU-12345",
      name: "Rice 10kg",
      price: 1200,
      currency: "KES",
      quantity: 50,
      categories: ["grains"],
      imageUrl: "https://retailer.example/img.jpg"
    }
  ],
  timestamp: "2026-12-13T10:00:00Z"
}
```

Grogoni persists as `external_shop_product` records (never creates duplicate local products).

### Polling model (fallback)

For shops without webhooks, grogoni polls their API on schedule:

```typescript
scheduleExternalShopPoll({
  shopId: "external-shop-example",
  apiEndpoint: "https://retailer.example/api/products",
  pollIntervalMinutes: 60,
  credentialsRef: "vault:retailer-api-key"
});
```

Polling fetches products, diffs against last sync, upserts changes.

### Discovery includes external shops

When searching, `discoverProducts()` merges:

1. Grogoni shop results
2. External webhook products
3. Cached polling results (freshness tracked)

All returned as `MultiShopProductResult` with `sourceType` field:

```typescript
{
  sourceType: "grogoni",        // Native grogoni shop
  sourceType: "external_webhook",  // External shop via webhook
  sourceType: "external_api"       // External shop via polling
}
```

---

## Data model

### New tables / columns

#### `multi_shop_carts`

```sql
CREATE TABLE multi_shop_carts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  quantity INT NOT NULL,
  added_at TIMESTAMP NOT NULL,
  updated_at TIMESTAMP NOT NULL,
  CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_shop FOREIGN KEY (shop_id) REFERENCES businesses(id),
  CONSTRAINT fk_product FOREIGN KEY (product_id) REFERENCES products(id)
);
```

#### `external_shop_products`

```sql
CREATE TABLE external_shop_products (
  id UUID PRIMARY KEY,
  external_shop_id TEXT NOT NULL,
  external_product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price NUMERIC NOT NULL,
  currency TEXT NOT NULL,
  quantity INT NOT NULL,
  imageUrl TEXT,
  source_type TEXT NOT NULL, -- 'webhook' | 'polling' | 'api'
  last_synced_at TIMESTAMP NOT NULL,
  CONSTRAINT uq_external_id UNIQUE (external_shop_id, external_product_id)
);
```

#### Existing table extensions

```sql
ALTER TABLE conversations ADD COLUMN shop_id UUID;
ALTER TABLE conversations ADD COLUMN multi_shop_mode BOOLEAN DEFAULT FALSE;
ALTER TABLE conversations ADD COLUMN primary_shop_id UUID;

ALTER TABLE messages ADD COLUMN shop_id UUID;
ALTER TABLE messages ADD COLUMN message_type TEXT;

ALTER TABLE invoices ADD COLUMN source_shop_id UUID;
ALTER TABLE invoices ADD COLUMN invoice_group_id UUID;
```

---

## API endpoints

### Discovery

**POST `/buy/multi-shop/discover`**

Request:

```json
{
  "query": "rice",
  "priceMin": 500,
  "priceMax": 2000,
  "maxResults": 8,
  "sortBy": "price_asc"
}
```

Response:

```json
{
  "discovery": {
    "requestId": "uuid",
    "query": "rice",
    "results": [
      {
        "productId": "uuid",
        "name": "Basmati Rice 10kg",
        "price": 1299,
        "currency": "KES",
        "shopId": "uuid",
        "shopName": "Kimani Wholesale",
        "shopRating": 4.7,
        "quantity": 100,
        "inStock": true,
        "deliveryDays": 1,
        "deliveryPrice": 300,
        "sourceType": "grogoni"
      }
    ],
    "searchedShopIds": ["uuid", "uuid"],
    "totalResultsAvailable": 15
  },
  "activeShops": [
    {
      "shopId": "uuid",
      "shopName": "Kimani Wholesale",
      "rating": 4.7,
      "reviewCount": 847,
      "catalogSize": 150,
      "isConnected": true
    }
  ]
}
```

### Cart

**POST `/buy/multi-shop/cart`**

Request:

```json
{
  "items": [
    {
      "productId": "uuid",
      "productName": "Basmati Rice 10kg",
      "quantity": 2,
      "sellingPrice": 1299,
      "shopId": "uuid",
      "shopName": "Kimani Wholesale"
    },
    {
      "productId": "uuid",
      "productName": "Jasmine Rice 10kg",
      "quantity": 1,
      "sellingPrice": 1150,
      "shopId": "uuid",
      "shopName": "Kioni Foods"
    }
  ]
}
```

Response:

```json
{
  "cartId": "uuid",
  "items": [...],
  "itemsByShop": {
    "uuid": [item1, item2],
    "uuid": [item3]
  },
  "subtotalByShop": {
    "uuid": 2598,
    "uuid": 1150
  },
  "deliveryByShop": {
    "uuid": 300,
    "uuid": 300
  },
  "grandTotal": 4048,
  "grandDelivery": 600,
  "estimatedDelivery": {
    "earliest": "2026-12-14",
    "latest": "2026-12-15"
  }
}
```

### Shop context

**GET `/buy/multi-shop/shops/:shopId`**

Response:

```json
{
  "shopId": "uuid",
  "shopName": "Kimani Wholesale",
  "rating": 4.7,
  "reviewCount": 847,
  "isConnected": true,
  "catalogSize": 150,
  "avatarUrl": "https://..."
}
```

---

## Web layer

**Files**:

- `apps/web/src/multi-shop-discovery-chat.ts` — Core chat logic
  - `submitMultiShopDiscoveryChat()` — Send search, get results
  - `addItemToMultiShopCart()` — Add product to unified cart
  - `viewUnifiedCheckout()` — Show checkout modal
  - `isMultiShopDiscoveryRequest()` — Detect user intent

**UI components** (future):

- `<MultiShopProductCard />` — Product display with shop badge
- `<UnifiedCheckoutModal />` — Multi-shop checkout view
- `<ShopContactPanel />` — Direct messaging with shop staff
- `<MultiShopCart />` — Cart sidebar with per-shop subtotals

**Message content types** (in `ChatMessage`):

```typescript
{
  type: "multi-shop-product",
  productId: string,
  shopId: string,
  name: string,
  shopName: string,
  price: number,
  ...
}

{
  type: "multi-shop-cart-item",
  item: MultiShopCartItem
}

{
  type: "unified-multi-shop-checkout",
  items: MultiShopCartItem[],
  itemCount: number,
  shopCount: number
}
```

---

## Prototype implementation

**Location**: `/services/api/src/cp2/domains/multi-shop-discovery/`

**What's ready**:

- ✅ Domain logic (search, filtering, sorting, cart aggregation)
- ✅ API routes (POST /buy/multi-shop/discover, POST /buy/multi-shop/cart, GET /buy/multi-shop/shops/:shopId)
- ✅ Shared types (MultiShopProductResult, MultiShopQuery, UnifiedCheckoutSummary)
- ✅ Web integration helpers (multi-shop-discovery-chat.ts)
- ✅ Test suite (tests/multi-shop-discovery.test.ts)

**What's NOT ready** (future work):

- ❌ Database migrations (conversations, messages, external_shop_products tables)
- ❌ Shop contact routing service
- ❌ External shop webhook ingestion
- ❌ External shop polling
- ❌ UI components (product cards, checkout modal, etc.)
- ❌ Agent runtime tools for multi-shop operations
- ❌ Payment splitting across shops
- ❌ Shop fulfillment routing

---

## Testing strategy

**Unit tests** (`tests/multi-shop-discovery.test.ts`):

- Product discovery across shops
- Price filtering and sorting
- Cart aggregation with per-shop subtotals
- Delivery cost calculation
- Shop context retrieval

**Integration tests** (future):

- E2E chat flow: search → product card → add to cart → checkout
- Multi-shop invoice creation and payment split
- Shop agent message routing
- External shop webhook sync

**Evals** (future):

- Agent's ability to recommend multi-shop purchases
- Natural language intent detection (shopping requests)
- Cart accuracy with complex multi-shop scenarios

---

## Security & isolation

**Tenancy**:

- Product discovery returns only results accessible to the customer
- Cart/checkout enforces business membership for item sourcing
- External shop integrations never expose internal business data

**Payment**:

- Grogoni handles all payment logic (shops never see payment details)
- Per-shop invoices remain independent (one shop can't see another's customer)
- Payment split is deterministic and auditable

**Shop isolation**:

- Shop contact routing uses separate channels (Telegram, WhatsApp)
- Shop can't intercept payment or see customer account
- Shop agent responses are still subject to content moderation

---

## Deployment notes

1. **Prototype testing**: Run against existing test database with native shops only
2. **External integration**: Add webhook ingestion, then polling, then API bridges
3. **Production migration**: Create new tables, backfill conversation shop_id, deploy routes
4. **Feature gate**: Multi-shop discovery available to opted-in shops + test customers initially
5. **Monitoring**: Track discovery latency, cart abandonment, conversion by shop count

---

## References

- [Platform-agnostic chat commerce](platform-agnostic-chat-commerce.md) — Provider-neutral channels
- [Unified commerce implementation](unified-commerce-implementation-report.md) — Existing sources/offers
- [Commerce domain](../implementation/commerce-domain.md) — Checkout & payments (future)
