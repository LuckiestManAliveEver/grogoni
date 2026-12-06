import type {
  BusinessSummary,
  BuyerBasketItem,
  BuyerHomeSummary,
  BuyerShopSummary,
  BuyOrderSummary,
  InvoiceSummary,
  PaymentSummary,
  ProductSummary,
  UnifiedCheckoutSummary
} from "@grogoni/shared-types";

/**
 * The buyer's Nunua home (customer canvas screen 1, docs/commerce/buyer-home.md): the last basket
 * to order again, the shops they buy from with what they usually take there, and what they still
 * owe. Pure: the store passes this buyer's own orders and checkouts and the shops' records.
 */
export function buildBuyerHome(input: {
  orders: readonly BuyOrderSummary[];
  checkouts: readonly UnifiedCheckoutSummary[];
  businesses: ReadonlyMap<string, BusinessSummary>;
  products: ReadonlyMap<string, ProductSummary>;
  invoices: ReadonlyMap<string, InvoiceSummary>;
  payments: readonly PaymentSummary[];
}): BuyerHomeSummary {
  const live = input.orders.filter(
    (order) => order.status !== "rejected" && order.status !== "cancelled"
  );
  const item = (
    order: BuyOrderSummary,
    productId: string,
    title: string,
    quantity: number
  ): BuyerBasketItem | null => {
    const business = input.businesses.get(order.businessId);
    if (business === undefined) return null;
    const product = input.products.get(productId);
    const current = product?.businessId === order.businessId ? product : undefined;
    return {
      agentId: business.grogoniId,
      businessId: business.id,
      sourceLabel: business.name,
      productId,
      title: current?.name ?? title,
      quantity,
      price: current?.sellingPrice ?? null,
      available: current !== undefined && current.quantity > 0
    };
  };

  const byId = new Map(live.map((order) => [order.id, order]));
  const lastCheckout = [...input.checkouts]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .find((checkout) =>
      checkout.handoffs.some((handoff) => handoff.kind === "catalogue" && byId.has(handoff.orderId))
    );
  const lastBasket =
    lastCheckout === undefined
      ? null
      : {
          checkoutId: lastCheckout.id,
          createdAt: lastCheckout.createdAt,
          items: lastCheckout.handoffs.flatMap((handoff) => {
            const order = handoff.kind === "catalogue" ? byId.get(handoff.orderId) : undefined;
            if (order === undefined) return [];
            return order.items.flatMap(
              (line) => item(order, line.productId, line.productName, line.quantity) ?? []
            );
          })
        };

  const shops = new Map<string, { orders: BuyOrderSummary[] }>();
  for (const order of live) {
    const entry = shops.get(order.businessId) ?? { orders: [] };
    entry.orders.push(order);
    shops.set(order.businessId, entry);
  }
  const shopList: BuyerShopSummary[] = [...shops.entries()].flatMap(([businessId, entry]) => {
    const business = input.businesses.get(businessId);
    if (business === undefined) return [];
    const taken = new Map<
      string,
      { order: BuyOrderSummary; title: string; quantity: number; times: number }
    >();
    for (const order of entry.orders)
      for (const line of order.items) {
        const seen = taken.get(line.productId);
        taken.set(line.productId, {
          order,
          title: line.productName,
          quantity: Math.max(seen?.quantity ?? 0, line.quantity),
          times: (seen?.times ?? 0) + 1
        });
      }
    const usualItems = [...taken.entries()]
      .sort(
        (left, right) =>
          right[1].times - left[1].times || left[1].title.localeCompare(right[1].title)
      )
      .slice(0, 4)
      .flatMap(([productId, line]) => item(line.order, productId, line.title, line.quantity) ?? []);
    return [
      {
        businessId,
        agentId: business.grogoniId,
        name: business.name,
        orderCount: entry.orders.length,
        lastOrderAt: entry.orders.reduce(
          (latest, order) => (order.createdAt > latest ? order.createdAt : latest),
          ""
        ),
        usualItems
      }
    ];
  });
  shopList.sort((left, right) => right.lastOrderAt.localeCompare(left.lastOrderAt));

  const paid = new Map<string, number>();
  for (const payment of input.payments)
    paid.set(payment.invoiceId, (paid.get(payment.invoiceId) ?? 0) + payment.amount);
  const debts = live.flatMap((order) => {
    const invoice = input.invoices.get(order.invoiceId);
    const business = input.businesses.get(order.businessId);
    if (invoice === undefined || business === undefined || invoice.status !== "confirmed")
      return [];
    const balance = Math.round((invoice.total - (paid.get(invoice.id) ?? 0)) * 100) / 100;
    if (balance <= 0) return [];
    return [
      {
        businessId: business.id,
        agentId: business.grogoniId,
        businessName: business.name,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        balance,
        createdAt: invoice.createdAt
      }
    ];
  });
  debts.sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  const orders = [...live]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 10)
    .flatMap((order) => {
      const business = input.businesses.get(order.businessId);
      if (business === undefined) return [];
      const invoice = input.invoices.get(order.invoiceId);
      const total =
        invoice?.total ??
        order.items.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
      return [
        {
          buyOrderId: order.id,
          businessId: business.id,
          agentId: business.grogoniId,
          businessName: business.name,
          status: order.status,
          invoiceNumber: invoice?.invoiceNumber ?? null,
          confirmed: invoice?.status === "confirmed",
          total,
          balance: Math.max(0, Math.round((total - (paid.get(order.invoiceId) ?? 0)) * 100) / 100),
          paymentChoice: order.paymentChoice ?? null,
          createdAt: order.createdAt
        }
      ];
    });

  return {
    lastBasket,
    shops: shopList,
    orders,
    debts,
    totalOwed: Math.round(debts.reduce((sum, debt) => sum + debt.balance, 0) * 100) / 100
  };
}
