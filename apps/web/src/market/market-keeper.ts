import { ApiRequestError } from "../lib/api";
import { orderDelivery } from "./market-orders";
import type {
  InvoiceSummary,
  ProductFieldDefinition,
  ProductFieldSchemaSummary,
  ProductSummary,
  PublicOrderSummary,
  ShopPresenceSummary,
  StorefrontLiveConversation,
  StorefrontWantSummary
} from "@grogoni/shared-types";

/*
 * The seller's side of the market (docs/frontend/market.md, "Selling"). A shopkeeper whose Grogoni
 * shop is in the market stands behind their own counter; the engine asks this runtime, as
 * `claude.keeper`, for what it shows and for every change. Each change is one of Grogoni's own
 * routes, made only after the shopkeeper said yes in the market. Nothing here moves money:
 * answering an order leaves its invoice a draft.
 */

export interface KeeperOrder {
  id: string;
  conversationId: string;
  customer: string;
  items: Array<{ name: string; quantity: number; price: number | null; left: number }>;
  /** Today's prices for what was asked; null when a good has no price any more. */
  total: number | null;
  /** The number they gave with the order, to call about paying and collecting. */
  phone: string | null;
  /** "pickup", "boda" or the lorry's road; null when the order does not say. */
  delivery: string | null;
  at: string;
}

export interface KeeperShopper {
  conversationId: string;
  /** Oldest first: the shopper, the shop's helper, or a person at the shop. */
  messages: Array<{ from: "shopper" | "helper" | "shop"; text: string }>;
  /** A person at the shop is answering this shopper, not the helper. */
  taken: boolean;
}

export interface KeeperToday {
  open: boolean;
  products: number;
  /** Sales confirmed in Grogoni today (local day). */
  takings: number;
  sales: number;
  accepted: number;
  declined: number;
  best: Array<{ name: string; count: number }>;
  low: Array<{ name: string; left: number }>;
  orders: KeeperOrder[];
  shoppers: KeeperShopper[];
  wants: Array<{ words: string; shoppers: number }>;
}

export interface KeeperGood {
  name: string;
  price: number;
  quantity: number;
  unit: string;
  shelf: string | null;
}

export interface KeeperShelves {
  shelves: Array<{ name: string; count: number; examples: string[] }>;
  unshelved: number;
}

/** What the shop's assistant answered at the counter. */
export interface KeeperAnswer {
  /** Its reply in plain sentences, ready to be shown and read aloud. */
  text: string;
  /** It prepared a change, which happens only once the shopkeeper taps yes (`settle`). */
  asks: boolean;
}

export interface KeeperRuntime {
  /** The shop's storefront id, as the market's shop list knows it. */
  shopId: string;
  name: string;
  today: () => Promise<KeeperToday>;
  decide: (orderId: string, status: "accepted" | "rejected") => Promise<void>;
  tell: (conversationId: string, text: string) => Promise<void>;
  takeOver: (conversationId: string, on: boolean) => Promise<void>;
  addGood: (good: KeeperGood) => Promise<void>;
  shelves: () => Promise<KeeperShelves>;
  orderShelves: (names: string[]) => Promise<void>;
  addShelf: (name: string) => Promise<void>;
  /** Goods whose names hold every word said; the market asks before moving them. */
  findGoods: (words: string) => Promise<Array<{ id: string; name: string }>>;
  moveGoods: (ids: string[], shelf: string) => Promise<void>;
  setOpen: (open: boolean) => Promise<void>;
  /** Asks the shop's own assistant, in one conversation for as long as the market is open. */
  ask: (words: string) => Promise<KeeperAnswer>;
  /** The shopkeeper's tap on what the assistant prepared last. */
  settle: (yes: boolean) => Promise<KeeperAnswer>;
}

interface AssistantTurn {
  session: { id: string };
  turn: { response: string; plan: { confirmationToken: string | null } };
}

/** A list reads as sentences: bullets and line ends are not said aloud. */
export function spokenReply(text: string): string {
  return text
    .split(/\n+/u)
    .map((line) => line.replace(/^\s*[•*-]\s*/u, "").trim())
    .filter(Boolean)
    .map((line) => (/[.!?:;,]$/u.test(line) ? line : `${line}.`))
    .join(" ");
}

export interface KeeperApi {
  get: <T>(path: string) => Promise<T>;
  post: <T>(
    path: string,
    body: Record<string, unknown>,
    options?: { timeoutMs?: number }
  ) => Promise<T>;
  patch: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  put: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  del: <T>(path: string) => Promise<T>;
}

/** The labels the API reads as the shelf field (services/api/src/cp2/domains/market/shelf.ts). */
const shelfLabels = new Set([
  "shelf",
  "shelves",
  "rafu",
  "section",
  "sections",
  "sehemu",
  "aisle",
  "category",
  "categories",
  "kategoria",
  "department",
  "group"
]);

export const keeperShelfLimit = 34;

const tidy = (text: string) => text.replace(/\s+/gu, " ").trim();
const sameWords = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

export function shelfField(
  fields: readonly ProductFieldDefinition[]
): ProductFieldDefinition | null {
  return fields.find((field) => shelfLabels.has(field.label.trim().toLowerCase())) ?? null;
}

/** The shelves in the shop's order: the field's options, then shelves named only on goods. */
export function keeperShelves(
  products: readonly ProductSummary[],
  fields: readonly ProductFieldDefinition[]
): KeeperShelves {
  const field = shelfField(fields);
  const names: string[] = [...(field?.options ?? [])];
  const goods = new Map<string, string[]>();
  let unshelved = 0;
  for (const product of products) {
    const shelf = field === null ? "" : tidy(product.fieldValues?.[field.id] ?? "");
    if (shelf === "") {
      unshelved += 1;
      continue;
    }
    let name = names.find((known) => sameWords(known, shelf));
    if (name === undefined) {
      name = shelf.slice(0, keeperShelfLimit);
      names.push(name);
    }
    goods.set(name, [...(goods.get(name) ?? []), product.name]);
  }
  return {
    shelves: names.map((name) => ({
      name,
      count: goods.get(name)?.length ?? 0,
      examples: (goods.get(name) ?? []).slice(0, 3)
    })),
    unshelved
  };
}

const sameDay = (iso: string | null, now: Date) => {
  if (iso === null) return false;
  const at = new Date(iso);
  return (
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate()
  );
};

/** Today's view of the shop, from records Grogoni already keeps. */
export function keeperToday(input: {
  products: readonly ProductSummary[];
  invoices: readonly InvoiceSummary[];
  orders: readonly PublicOrderSummary[];
  shoppers: readonly StorefrontLiveConversation[];
  wants: readonly StorefrontWantSummary[];
  presence: Pick<ShopPresenceSummary, "status"> | null;
  now: Date;
}): KeeperToday {
  const byId = new Map(input.products.map((product) => [product.id, product]));
  const sold = input.invoices.filter(
    (invoice) => invoice.status === "confirmed" && sameDay(invoice.confirmedAt, input.now)
  );
  const counts = new Map<string, number>();
  for (const invoice of sold) {
    for (const item of invoice.items) {
      counts.set(item.productName, (counts.get(item.productName) ?? 0) + item.quantity);
    }
  }
  const answeredToday = input.orders.filter((order) => sameDay(order.updatedAt, input.now));
  return {
    open: input.presence?.status !== "offline",
    products: input.products.length,
    takings: sold.reduce((sum, invoice) => sum + invoice.total, 0),
    sales: sold.length,
    accepted: answeredToday.filter((order) => order.status === "accepted").length,
    declined: answeredToday.filter((order) => order.status === "rejected").length,
    best: [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count })),
    low: input.products
      .filter((product) => product.quantity > 0 && product.quantity <= 5)
      .sort((a, b) => a.quantity - b.quantity)
      .slice(0, 3)
      .map((product) => ({ name: product.name, left: product.quantity })),
    orders: input.orders
      .filter((order) => order.status === "requested")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((order) => {
        const items = order.items.map((item) => {
          const product = byId.get(item.productId);
          return {
            name: item.productName,
            quantity: item.quantity,
            price: product?.sellingPrice ?? null,
            left: product?.quantity ?? 0
          };
        });
        return {
          id: order.id,
          conversationId: order.conversationId,
          customer: order.customerName,
          items,
          total: items.every((item) => item.price !== null)
            ? items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0)
            : null,
          phone: order.phone?.trim() || null,
          delivery: orderDelivery(order.note),
          at: order.createdAt
        };
      }),
    shoppers: input.shoppers.map((conversation) => ({
      conversationId: conversation.conversationId,
      messages: conversation.messages.map((message) => ({
        from:
          message.author === "customer"
            ? "shopper"
            : message.author === "agent"
              ? "helper"
              : "shop",
        text: message.body
      })),
      taken: conversation.takeover.active
    })),
    wants: input.wants.map((want) => ({ words: want.words, shoppers: want.shoppers }))
  };
}

export function createKeeperRuntime(options: {
  businessId: string;
  shopId: string;
  name: string;
  language: () => "en" | "sw";
  api: KeeperApi;
  now?: () => Date;
}): KeeperRuntime {
  const { api } = options;
  const base = `/businesses/${encodeURIComponent(options.businessId)}`;
  const optional = <T>(path: string, fallback: T) => api.get<T>(path).catch(() => fallback);
  const fields = async () =>
    (await api.get<ProductFieldSchemaSummary>(`${base}/products/fields`)).fields;
  const products = () => api.get<ProductSummary[]>(`${base}/products`);

  /** The shelf field with `shelf` among its options, made if the shop has none yet. */
  const withShelf = async (shelf: string | null) => {
    const all = await fields();
    let field = shelfField(all);
    if (shelf === null) return { field, all };
    const name = tidy(shelf).slice(0, keeperShelfLimit);
    if (field === null) {
      field = {
        id: "shelf",
        label: options.language() === "sw" ? "Rafu" : "Shelf",
        inputType: "select",
        required: false,
        options: [name]
      };
      if (all.some((candidate) => candidate.id === field?.id)) field.id = `shelf-${Date.now()}`;
      await api.post(`${base}/products/fields`, { fields: [...all, field] });
      return { field, all: [...all, field], name };
    }
    const known = (field.options ?? []).find((option) => sameWords(option, name));
    if (known !== undefined) return { field, all, name: known };
    const updated = { ...field, options: [...(field.options ?? []), name] };
    const next = all.map((candidate) => (candidate.id === field?.id ? updated : candidate));
    await api.post(`${base}/products/fields`, { fields: next });
    return { field: updated, all: next, name };
  };

  let assistantSession: string | null = null;
  let pending: string | null = null;
  const turn = async (body: Record<string, unknown>): Promise<KeeperAnswer> => {
    const result = await api.post<AssistantTurn>(
      `${base}/runtime/turns`,
      { ...(assistantSession === null ? {} : { runtimeSessionId: assistantSession }), ...body },
      { timeoutMs: 90_000 }
    );
    assistantSession = result.session.id;
    pending = result.turn.plan.confirmationToken;
    return { text: spokenReply(result.turn.response), asks: pending !== null };
  };

  return {
    shopId: options.shopId,
    name: options.name,
    async today() {
      const [items, invoices, orders, shoppers, wants, presence] = await Promise.all([
        products(),
        optional<InvoiceSummary[]>(`${base}/invoices`, []),
        optional<PublicOrderSummary[]>(`${base}/storefront/orders`, []),
        optional<StorefrontLiveConversation[]>(`${base}/storefront/live`, []),
        // The shop's list of asks arrives with the API's seller side; until then it is empty.
        optional<StorefrontWantSummary[]>(`${base}/storefront/wants`, []),
        optional<ShopPresenceSummary | null>(`${base}/presence`, null)
      ]);
      return keeperToday({
        products: items,
        invoices,
        orders,
        shoppers,
        wants,
        presence,
        now: options.now?.() ?? new Date()
      });
    },
    async decide(orderId, status) {
      await api.patch(`${base}/storefront/orders/${encodeURIComponent(orderId)}`, { status });
    },
    async tell(conversationId, text) {
      await api.post("/v1/messages", {
        conversationId,
        clientMessageId: `market-${crypto.randomUUID()}`,
        content: { type: "text", text: tidy(text).slice(0, 2000) }
      });
    },
    async takeOver(conversationId, on) {
      const path = `${base}/storefront/conversations/${encodeURIComponent(conversationId)}/takeover`;
      if (on) await api.put(path, {});
      else await api.del(path);
    },
    async addGood(good) {
      const shelf = await withShelf(good.shelf);
      await api.post(`${base}/products`, {
        name: tidy(good.name).slice(0, 120),
        sku: null,
        unit: good.unit,
        quantity: good.quantity,
        sellingPrice: good.price,
        ...(shelf.field !== null && shelf.name !== undefined
          ? { fieldValues: { [shelf.field.id]: shelf.name } }
          : {})
      });
    },
    async shelves() {
      const [items, all] = await Promise.all([products(), fields()]);
      return keeperShelves(items, all);
    },
    async orderShelves(names) {
      const all = await fields();
      const field = shelfField(all);
      if (field === null) return;
      const ordered = names.map((name) => tidy(name).slice(0, keeperShelfLimit)).filter(Boolean);
      await api.post(`${base}/products/fields`, {
        fields: all.map((candidate) =>
          candidate.id === field.id ? { ...candidate, options: ordered } : candidate
        )
      });
    },
    async addShelf(name) {
      await withShelf(name);
    },
    async findGoods(words) {
      const wanted = fold(words).split(" ").filter(Boolean);
      if (wanted.length === 0) return [];
      return (await products())
        .filter((product) => {
          const name = ` ${fold(product.name)} `;
          return wanted.every((word) => name.includes(` ${word}`));
        })
        .slice(0, 20)
        .map((product) => ({ id: product.id, name: product.name }));
    },
    async moveGoods(ids, shelf) {
      const { field, name } = await withShelf(shelf);
      if (field === null || name === undefined) return;
      const items = await products();
      for (const id of ids) {
        const product = items.find((candidate) => candidate.id === id);
        if (product === undefined) continue;
        // An update takes the whole product (a missing count would read as 0), so everything
        // else is sent back as it is; aliases and weight are kept when left out.
        await api.patch(`${base}/products/${encodeURIComponent(id)}`, {
          name: product.name,
          sku: product.sku,
          unit: product.unit,
          quantity: product.quantity,
          buyingPrice: product.buyingPrice,
          sellingPrice: product.sellingPrice,
          fieldValues: { ...(product.fieldValues ?? {}), [field.id]: name }
        });
      }
    },
    async setOpen(open) {
      await api.patch(`${base}/presence`, { status: open ? "online" : "offline" });
    },
    async ask(words) {
      try {
        return await turn({ message: tidy(words).slice(0, 2000) });
      } catch (error) {
        // The server's own reason (no working model yet, say) beats "check your connection".
        if (error instanceof ApiRequestError && error.status === 409)
          return { text: spokenReply(error.message), asks: false };
        throw error;
      }
    },
    async settle(yes) {
      const confirmationToken = pending;
      pending = null;
      if (confirmationToken === null) return { text: "", asks: false };
      if (yes) return turn({ message: "confirm", confirmationToken });
      await api.post(`${base}/runtime/approvals/reject`, {
        runtimeSessionId: assistantSession,
        confirmationToken
      });
      return { text: "", asks: false };
    }
  };
}
