/**
 * Shop books domain (docs/agents/shop-erp-tools.md): the back-office records a retail shop keeps
 * beside sales, payments and purchases - returns, expenses, supplier payments, goods received,
 * stock losses, reorder levels and cash closings - and the reports built on them.
 *
 * Records are append-only, except a reorder level, which is a setting. Stock changes go through
 * SalesDomain.adjustProductStock, so they carry the same permission check, stock movement and
 * event as any other. Nothing here moves money: it records what the shop already did.
 */
import { randomUUID } from "node:crypto";
import type {
  AuthenticatedActorView,
  CashCloseRecord,
  ExpenseRecord,
  GoodsReceivedRecord,
  InventoryMovementSummary,
  InvoicePaymentSummary,
  InvoiceSummary,
  LowStockItem,
  PaymentSummary,
  ProductPurchasePriceSummary,
  ProductSummary,
  ProfitReport,
  PurchaseRecordSummary,
  ReorderLevelRecord,
  SaleReturnLine,
  SaleReturnRecord,
  ShopBookRecord,
  ShopMoneyMethod,
  StockCountResult,
  StockLossRecord,
  StockMovementEntry,
  SupplierBalance,
  SupplierPaymentRecord,
  SupplierSummary
} from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";
import { isCalendarDay } from "@grogoni/tool-core";

import { Cp2Error } from "../../cp2-error.js";
import { roundMoney } from "../../money.js";

/** The low-stock threshold the shop report uses (buildBusinessReport), for unset products. */
export const defaultReorderLevel = 2;
const listLimit = 100;
/** Kenya keeps UTC+3 all year. */
const nairobiOffsetMs = 3 * 60 * 60 * 1000;
const shopCurrency = "KES";
const moneyMethods: readonly ShopMoneyMethod[] = [
  "cash",
  "bank_transfer",
  "mobile_money_manual",
  "card_manual",
  "other_manual"
];
const recordKinds: readonly ShopBookRecord["kind"][] = [
  "sale_return",
  "expense",
  "supplier_payment",
  "goods_received",
  "stock_loss",
  "reorder_level",
  "cash_close"
];

const nairobiDay = (at: string | Date) =>
  new Date(new Date(at).getTime() + nairobiOffsetMs).toISOString().slice(0, 10);

/** Quantities may be fractional (kg); this drops floating-point dust only. */
const roundQuantity = (value: number) => Math.round(value * 1e6) / 1e6;

export function isShopBookRecord(value: unknown): value is ShopBookRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<ShopBookRecord>;
  return (
    typeof record.id === "string" &&
    typeof record.businessId === "string" &&
    typeof record.createdAt === "string" &&
    recordKinds.includes(record.kind as ShopBookRecord["kind"])
  );
}

interface Scope {
  sessionId: string | null;
  businessId: string;
  now?: Date;
}

export interface ShopBooksDomainDeps {
  requireAuthorizedSession: (
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now: Date
  ) => AuthenticatedActorView;
  recordAuditEvent: (event: {
    type: string;
    aggregateType: string;
    aggregateId: string;
    actorId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  }) => void;
  requireProduct: (businessId: string, productId: string) => ProductSummary;
  requireSupplier: (businessId: string, supplierId: string) => SupplierSummary;
  productsForBusiness: (businessId: string) => ProductSummary[];
  invoicesForBusiness: (businessId: string) => InvoiceSummary[];
  paymentsForBusiness: (businessId: string) => PaymentSummary[];
  movementsForBusiness: (businessId: string) => InventoryMovementSummary[];
  invoicePayment: (invoice: InvoiceSummary) => InvoicePaymentSummary;
  adjustProductStock: (input: {
    sessionId: string | null;
    businessId: string;
    productId: string;
    adjustment: { quantityAfter: number; reason: string };
    now: Date;
  }) => { product: ProductSummary };
  purchases: () => Iterable<PurchaseRecordSummary>;
  purchasePrices: () => Iterable<ProductPurchasePriceSummary>;
}

export class ShopBooksDomain {
  readonly records = new Map<string, ShopBookRecord>();

  constructor(private readonly deps: ShopBooksDomainDeps) {}

  clear(): void {
    this.records.clear();
  }

  snapshot(): ShopBookRecord[] {
    return [...this.records.values()];
  }

  hydrate(records: readonly unknown[] | undefined): void {
    for (const record of records ?? [])
      if (isShopBookRecord(record)) this.records.set(record.id, record);
  }

  deleteBusiness(businessId: string): void {
    for (const [id, record] of this.records)
      if (record.businessId === businessId) this.records.delete(id);
  }

  // ---- Invoices ----

  /** Accepts the ID or the number people say aloud (INV-00012). */
  resolveInvoice(businessId: string, reference: string): InvoiceSummary {
    const wanted = reference.trim();
    const invoice = this.deps
      .invoicesForBusiness(businessId)
      .find(
        (candidate) =>
          candidate.id === wanted || candidate.invoiceNumber.toLowerCase() === wanted.toLowerCase()
      );
    if (invoice === undefined)
      throw new Cp2Error(404, "invoice_not_found", `Invoice ${wanted.slice(0, 40)} was not found.`);
    return invoice;
  }

  // ---- Returns ----

  recordReturn(
    input: Scope & {
      invoiceId: string;
      items: Array<{ productId: string; quantity: number }>;
      refundMethod: string;
      restock: boolean;
      reason?: string | null;
    }
  ): SaleReturnRecord {
    const now = input.now ?? new Date();
    // It changes both money owed and stock, so it needs both permissions.
    this.deps.requireAuthorizedSession(input.sessionId, input.businessId, "payment:write", now);
    const actor = this.deps.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "inventory:adjust",
      now
    );
    const method = moneyMethod(input.refundMethod);
    const reason = optionalText(input.reason, 160);
    const invoice = this.resolveInvoice(input.businessId, input.invoiceId);
    if (invoice.status !== "confirmed")
      throw new Cp2Error(409, "invoice_not_confirmed", "Only a confirmed sale can be returned.");

    const wanted = mergeQuantities(input.items);
    const earlier = this.ofKind(input.businessId, "sale_return").filter(
      (record) => record.invoiceId === invoice.id
    );
    const returnedByLine = new Map<string, number>();
    for (const line of earlier.flatMap((record) => record.lines))
      returnedByLine.set(
        line.invoiceItemId,
        roundQuantity((returnedByLine.get(line.invoiceItemId) ?? 0) + line.quantity)
      );

    // Prices exclude tax; what the customer paid includes it.
    const taxFactor = 1 + invoice.taxRate;
    const lines: SaleReturnLine[] = [];
    for (const [productId, quantity] of wanted) {
      let left = quantity;
      for (const item of invoice.items.filter((line) => line.productId === productId)) {
        const open = roundQuantity(item.quantity - (returnedByLine.get(item.id) ?? 0));
        const take = Math.min(open, left);
        if (take <= 0) continue;
        left = roundQuantity(left - take);
        // Goods another shop supplied straight to the customer never were this shop's stock.
        const ownStock = !invoice.offerFulfillment?.some(
          (line) => line.lineId === item.id && line.snapshot.productBusinessId !== input.businessId
        );
        lines.push({
          invoiceItemId: item.id,
          productId,
          productName: item.productName,
          quantity: take,
          value: roundMoney(item.unitPrice * take * taxFactor),
          unitCost: ownStock ? this.unitCost(input.businessId, productId, soldAt(invoice)) : null,
          restocked: input.restock && ownStock
        });
      }
      if (left > 0) {
        const name = invoice.items.find((line) => line.productId === productId)?.productName;
        throw new Cp2Error(
          409,
          "return_exceeds_sale",
          name === undefined
            ? `${invoice.invoiceNumber} does not include that product.`
            : `Only ${roundQuantity(quantity - left)} of ${name} can still be returned on ${invoice.invoiceNumber}.`
        );
      }
    }

    const returnedBefore = earlier.reduce((sum, record) => sum + record.total, 0);
    const stillReturnable = roundMoney(invoice.total - returnedBefore);
    const returnsEverything = invoice.items.every(
      (item) =>
        roundQuantity(
          (returnedByLine.get(item.id) ?? 0) +
            lines
              .filter((line) => line.invoiceItemId === item.id)
              .reduce((sum, line) => sum + line.quantity, 0)
        ) >= item.quantity
    );
    // The last return takes exactly what is left, so rounding never strands a cent.
    const total = returnsEverything
      ? stillReturnable
      : Math.min(stillReturnable, roundMoney(lines.reduce((sum, line) => sum + line.value, 0)));
    const balanceCredit = Math.min(total, this.deps.invoicePayment(invoice).balanceDue);
    const refundAmount = roundMoney(total - balanceCredit);

    // Everything is checked by now, so stock and record change together.
    const restocked = new Map<string, number>();
    for (const line of lines.filter((candidate) => candidate.restocked))
      restocked.set(line.productId, (restocked.get(line.productId) ?? 0) + line.quantity);
    const products = [...restocked].map(([productId, quantity]) => ({
      product: this.deps.requireProduct(input.businessId, productId),
      quantity
    }));
    for (const { product, quantity } of products)
      this.setStock(
        input,
        product.id,
        product.quantity + quantity,
        `Return ${invoice.invoiceNumber}`,
        now
      );
    return this.append(
      {
        ...this.base(input.businessId, actor, now),
        kind: "sale_return",
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        lines,
        total,
        taxTotal: roundMoney(total - total / taxFactor),
        balanceCredit,
        refundAmount,
        refundMethod: refundAmount > 0 ? method : null,
        reason
      },
      { invoiceId: invoice.id, total, refundAmount }
    );
  }

  listReturns(input: Scope): SaleReturnRecord[] {
    this.authorize(input, "invoice:read");
    return this.ofKind(input.businessId, "sale_return").slice(0, listLimit);
  }

  /** What returned goods took off this invoice's balance. */
  returnCredit(businessId: string, invoiceId: string): number {
    let credit = 0;
    for (const record of this.records.values())
      if (
        record.kind === "sale_return" &&
        record.businessId === businessId &&
        record.invoiceId === invoiceId
      )
        credit += record.balanceCredit;
    return roundMoney(credit);
  }

  /**
   * Payments plus, for each return, the part taken off the balance, for views that work out what is
   * owed from an invoice and its payments. Never shown as payments the shop received.
   */
  settlements(payments: readonly PaymentSummary[], invoiceIds: ReadonlySet<string>) {
    const credits: PaymentSummary[] = [];
    for (const record of this.records.values())
      if (
        record.kind === "sale_return" &&
        record.balanceCredit > 0 &&
        invoiceIds.has(record.invoiceId)
      )
        credits.push({
          id: record.id,
          businessId: record.businessId,
          invoiceId: record.invoiceId,
          invoiceNumber: record.invoiceNumber,
          customerId: record.customerId,
          customerName: record.customerName,
          method: "other_manual",
          amount: record.balanceCredit,
          reference: null,
          note: "Goods returned",
          actorId: record.recordedBy,
          createdAt: record.createdAt
        });
    return [...payments, ...credits];
  }

  // ---- Stock ----

  setReorderLevel(input: Scope & { productId: string; level: number }) {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "product:write");
    const product = this.deps.requireProduct(input.businessId, input.productId);
    if (!Number.isFinite(input.level) || input.level < 0)
      throw new Cp2Error(400, "reorder_level_invalid", "Reorder level must be zero or more.");
    const record: ReorderLevelRecord = {
      ...this.base(input.businessId, actor, now),
      id: `reorder:${product.id}`,
      kind: "reorder_level",
      productId: product.id,
      level: input.level
    };
    this.append(record, { productId: product.id, level: input.level });
    return { product: product.name, onHand: product.quantity, reorderLevel: input.level };
  }

  listLowStock(input: Scope): LowStockItem[] {
    this.authorize(input, "product:read");
    const levels = new Map(
      this.ofKind(input.businessId, "reorder_level").map((record) => [
        record.productId,
        record.level
      ])
    );
    return this.deps
      .productsForBusiness(input.businessId)
      .map((product) => ({
        productId: product.id,
        name: product.name,
        onHand: product.quantity,
        unit: product.unit,
        reorderLevel: levels.get(product.id) ?? defaultReorderLevel
      }))
      .filter((item) => item.onHand <= item.reorderLevel)
      .sort((left, right) => left.onHand - right.onHand || left.name.localeCompare(right.name))
      .slice(0, listLimit);
  }

  listStockHistory(input: Scope & { productId?: string | null }): StockMovementEntry[] {
    this.authorize(input, "product:read");
    const names = new Map(
      this.deps
        .productsForBusiness(input.businessId)
        .map((product) => [product.id, product.name] as const)
    );
    return this.deps
      .movementsForBusiness(input.businessId)
      .filter((movement) => !input.productId || movement.productId === input.productId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, listLimit)
      .map((movement) => ({
        product: names.get(movement.productId) ?? "Removed product",
        at: movement.createdAt,
        change: roundQuantity(movement.delta),
        onHandAfter: movement.quantityAfter,
        type: movement.type,
        reason: movement.reason
      }));
  }

  recordStockCount(
    input: Scope & { items: Array<{ productId: string; counted: number }>; note?: string | null }
  ): StockCountResult {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "inventory:adjust");
    const note = optionalText(input.note, 100);
    if (new Set(input.items.map((item) => item.productId)).size !== input.items.length)
      throw new Cp2Error(400, "stock_count_duplicate", "Count each product once.");
    const counts = input.items.map((item) => {
      if (!Number.isFinite(item.counted) || item.counted < 0)
        throw new Cp2Error(400, "stock_count_invalid", "A count must be zero or more.");
      return {
        product: this.deps.requireProduct(input.businessId, item.productId),
        counted: item.counted
      };
    });
    if (counts.length === 0)
      throw new Cp2Error(400, "stock_count_empty", "Count at least one product.");
    const corrected: StockCountResult["corrected"] = [];
    for (const { product, counted } of counts) {
      const difference = roundQuantity(counted - product.quantity);
      if (difference === 0) continue;
      this.setStock(input, product.id, counted, note ? `Stock count: ${note}` : "Stock count", now);
      this.appendLoss(input.businessId, actor, now, product, "count", -difference, note);
      corrected.push({
        product: product.name,
        before: product.quantity,
        after: counted,
        difference
      });
    }
    return { counted: counts.length, corrected };
  }

  writeOffStock(
    input: Scope & { productId: string; quantity: number; reason: string }
  ): StockLossRecord {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "inventory:adjust");
    const reason = requiredText(input.reason, "Say why the stock is written off.", 100);
    const product = this.deps.requireProduct(input.businessId, input.productId);
    const quantity = positive(input.quantity, "Write off a positive quantity.");
    if (quantity > product.quantity)
      throw new Cp2Error(
        409,
        "stock_insufficient",
        `${product.name} has ${product.quantity} ${product.unit} available.`
      );
    this.setStock(input, product.id, product.quantity - quantity, `Write-off: ${reason}`, now);
    return this.appendLoss(input.businessId, actor, now, product, "write_off", quantity, reason);
  }

  receivePurchase(
    input: Scope & { purchaseId: string; quantity?: number | null }
  ): GoodsReceivedRecord {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "inventory:adjust");
    const purchase = [...this.deps.purchases()].find(
      (candidate) =>
        candidate.id === input.purchaseId.trim() && candidate.businessId === input.businessId
    );
    if (purchase === undefined)
      throw new Cp2Error(404, "purchase_not_found", "That purchase was not found.");
    const product = this.deps.requireProduct(input.businessId, purchase.productId);
    if (purchase.unit.trim().toLowerCase() !== product.unit.trim().toLowerCase())
      throw new Cp2Error(
        409,
        "purchase_unit_mismatch",
        `It was bought by the ${purchase.unit} but ${product.name} is stocked by the ${product.unit}. Adjust the stock instead.`
      );
    const received = this.ofKind(input.businessId, "goods_received")
      .filter((record) => record.purchaseId === purchase.id)
      .reduce((sum, record) => sum + record.quantity, 0);
    const open = roundQuantity(purchase.quantity - received);
    if (open <= 0)
      throw new Cp2Error(
        409,
        "purchase_already_received",
        "Everything on that purchase was already received."
      );
    const quantity = positive(input.quantity ?? open, "Receive a positive quantity.");
    if (quantity > open)
      throw new Cp2Error(
        409,
        "receipt_exceeds_purchase",
        `Only ${open} ${purchase.unit} of that purchase are still to come.`
      );
    this.setStock(
      input,
      product.id,
      product.quantity + quantity,
      `Received from ${purchase.supplierNameSnapshot}`.slice(0, 160),
      now
    );
    return this.append(
      {
        ...this.base(input.businessId, actor, now),
        kind: "goods_received",
        purchaseId: purchase.id,
        productId: product.id,
        productName: product.name,
        quantity,
        remaining: roundQuantity(open - quantity)
      },
      { purchaseId: purchase.id, quantity }
    );
  }

  // ---- Money out ----

  recordExpense(
    input: Scope & {
      amount: number;
      category: string;
      method: string;
      spentOn?: string | null;
      note?: string | null;
    }
  ): ExpenseRecord {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "payment:write");
    const spentOn = input.spentOn ?? nairobiDay(now);
    if (!isCalendarDay(spentOn) || spentOn > nairobiDay(now))
      throw new Cp2Error(400, "expense_day_invalid", "Choose today or an earlier day.");
    const record: ExpenseRecord = {
      ...this.base(input.businessId, actor, now),
      kind: "expense",
      amount: money(input.amount),
      category: requiredText(input.category, "Say what the money was spent on.", 40).toLowerCase(),
      method: moneyMethod(input.method),
      spentOn,
      note: optionalText(input.note, 160)
    };
    return this.append(record, { amount: record.amount, category: record.category });
  }

  listExpenses(input: Scope & { from?: string | null; to?: string | null }): ExpenseRecord[] {
    this.authorize(input, "payment:read");
    const { from, to } = period(input);
    return this.ofKind(input.businessId, "expense")
      .filter((record) => record.spentOn >= from && record.spentOn <= to)
      .slice(0, listLimit);
  }

  recordSupplierPayment(
    input: Scope & {
      supplierId: string;
      amount: number;
      method: string;
      currency?: string | null;
      reference?: string | null;
      note?: string | null;
    }
  ): SupplierPaymentRecord {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "payment:write");
    const supplier = this.deps.requireSupplier(input.businessId, input.supplierId);
    const currency = (input.currency ?? shopCurrency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/u.test(currency))
      throw new Cp2Error(400, "currency_invalid", "Currency must be a three-letter ISO code.");
    const record: SupplierPaymentRecord = {
      ...this.base(input.businessId, actor, now),
      kind: "supplier_payment",
      supplierId: supplier.id,
      supplierName: supplier.name,
      amount: money(input.amount),
      currency,
      method: moneyMethod(input.method),
      reference: optionalText(input.reference, 80),
      note: optionalText(input.note, 160)
    };
    return this.append(record, { supplierId: supplier.id, amount: record.amount, currency });
  }

  listSupplierBalances(input: Scope): SupplierBalance[] {
    this.authorize(input, "report:read");
    const balances = new Map<string, SupplierBalance>();
    const entry = (supplierId: string, supplierName: string, currency: string) => {
      const key = `${supplierId}:${currency}`;
      const found = balances.get(key) ?? {
        supplierId,
        supplierName,
        currency,
        purchased: 0,
        paid: 0,
        balance: 0
      };
      balances.set(key, found);
      return found;
    };
    for (const purchase of this.deps.purchases())
      if (purchase.businessId === input.businessId)
        entry(purchase.supplierId, purchase.supplierNameSnapshot, purchase.currency).purchased +=
          purchase.totalCost;
    for (const payment of this.ofKind(input.businessId, "supplier_payment"))
      entry(payment.supplierId, payment.supplierName, payment.currency).paid += payment.amount;
    return [...balances.values()]
      .map((item) => ({
        ...item,
        purchased: roundMoney(item.purchased),
        paid: roundMoney(item.paid),
        balance: roundMoney(item.purchased - item.paid)
      }))
      .sort((left, right) => right.balance - left.balance);
  }

  // ---- Cash drawer ----

  closeCash(
    input: Scope & { openingFloat: number; countedCash: number; note?: string | null }
  ): CashCloseRecord {
    const now = input.now ?? new Date();
    const actor = this.authorize(input, "payment:write");
    for (const amount of [input.openingFloat, input.countedCash])
      if (!Number.isFinite(amount) || amount < 0)
        throw new Cp2Error(400, "cash_amount_invalid", "Cash amounts must be zero or more.");
    const previous = this.ofKind(input.businessId, "cash_close")[0];
    const since = previous?.createdAt ?? new Date(startOfNairobiDay(now)).toISOString();
    const inPeriod = (record: { createdAt: string }) =>
      record.createdAt > since && record.createdAt <= now.toISOString();
    const sum = <T extends { createdAt: string }>(items: T[], amount: (item: T) => number) =>
      roundMoney(items.filter(inPeriod).reduce((total, item) => total + amount(item), 0));
    const isCash = (item: { method: string }) => item.method === "cash";

    const cashPayments = sum(
      this.deps.paymentsForBusiness(input.businessId).filter(isCash),
      (payment) => payment.amount
    );
    const cashRefunds = sum(
      this.ofKind(input.businessId, "sale_return").filter((item) => item.refundMethod === "cash"),
      (item) => item.refundAmount
    );
    const cashExpenses = sum(
      this.ofKind(input.businessId, "expense").filter(isCash),
      (item) => item.amount
    );
    const cashToSuppliers = sum(
      this.ofKind(input.businessId, "supplier_payment").filter(
        (item) => isCash(item) && item.currency === shopCurrency
      ),
      (item) => item.amount
    );
    const openingFloat = roundMoney(input.openingFloat);
    const countedCash = roundMoney(input.countedCash);
    const expectedCash = roundMoney(
      openingFloat + cashPayments - cashRefunds - cashExpenses - cashToSuppliers
    );
    return this.append(
      {
        ...this.base(input.businessId, actor, now),
        kind: "cash_close",
        since,
        openingFloat,
        cashPayments,
        cashRefunds,
        cashExpenses,
        cashToSuppliers,
        expectedCash,
        countedCash,
        difference: roundMoney(countedCash - expectedCash),
        note: optionalText(input.note, 160)
      },
      { expectedCash, countedCash }
    );
  }

  listCashClosings(input: Scope): CashCloseRecord[] {
    this.authorize(input, "payment:read");
    return this.ofKind(input.businessId, "cash_close").slice(0, listLimit);
  }

  // ---- Profit ----

  getProfitReport(input: Scope & { from?: string | null; to?: string | null }): ProfitReport {
    this.authorize(input, "report:read");
    const { from, to } = period(input);
    const within = (day: string) => day >= from && day <= to;
    let sales = 0;
    let taxOnSales = 0;
    let costOfGoods = 0;
    const missingCost = new Set<string>();
    const unitCost = this.costLookup(input.businessId);
    const invoices = this.deps
      .invoicesForBusiness(input.businessId)
      .filter((invoice) => invoice.status === "confirmed" && within(nairobiDay(soldAt(invoice))));
    for (const invoice of invoices) {
      sales += invoice.subtotal;
      taxOnSales += invoice.taxTotal;
      for (const item of invoice.items) {
        const cost = unitCost(item.productId, soldAt(invoice));
        if (cost === null) missingCost.add(item.productName);
        else costOfGoods += cost * item.quantity;
      }
    }
    let returns = 0;
    for (const record of this.ofKind(input.businessId, "sale_return")) {
      if (!within(nairobiDay(record.createdAt))) continue;
      returns += record.total - record.taxTotal;
      taxOnSales -= record.taxTotal;
      // Goods back on the shelf were not used up; damaged ones stay a cost.
      for (const line of record.lines)
        if (line.restocked) costOfGoods -= (line.unitCost ?? 0) * line.quantity;
    }
    let stockLosses = 0;
    for (const record of this.ofKind(input.businessId, "stock_loss")) {
      if (!within(nairobiDay(record.createdAt))) continue;
      if (record.unitCost === null) missingCost.add(record.productName);
      else stockLosses += record.unitCost * record.quantity;
    }
    let expenses = 0;
    const expensesByCategory: Record<string, number> = {};
    for (const record of this.ofKind(input.businessId, "expense")) {
      if (!within(record.spentOn)) continue;
      expenses += record.amount;
      expensesByCategory[record.category] = roundMoney(
        (expensesByCategory[record.category] ?? 0) + record.amount
      );
    }
    const netSales = sales - returns;
    const grossProfit = netSales - costOfGoods;
    const unknown = [...missingCost];
    return {
      from,
      to,
      salesCount: invoices.length,
      sales: roundMoney(sales),
      taxOnSales: roundMoney(taxOnSales),
      returns: roundMoney(returns),
      netSales: roundMoney(netSales),
      costOfGoods: roundMoney(costOfGoods),
      grossProfit: roundMoney(grossProfit),
      stockLosses: roundMoney(stockLosses),
      expenses: roundMoney(expenses),
      expensesByCategory,
      netProfit: roundMoney(grossProfit - stockLosses - expenses),
      ...(unknown.length === 0
        ? {}
        : {
            warning: `No buying price for ${unknown.slice(0, 5).join(", ")}${
              unknown.length > 5 ? ` and ${unknown.length - 5} more` : ""
            }, so the real profit is lower.`
          })
    };
  }

  private unitCost(businessId: string, productId: string, at: string): number | null {
    return this.costLookup(businessId)(productId, at);
  }

  /**
   * What one unit cost the shop at a moment: the KES buying price in force then. A product priced
   * only later uses its first known price; null when there is none to go by.
   */
  private costLookup(businessId: string): (productId: string, at: string) => number | null {
    const history = new Map<string, ProductPurchasePriceSummary[]>();
    for (const price of this.deps.purchasePrices()) {
      if (price.businessId !== businessId) continue;
      const prices = history.get(price.productId);
      if (prices === undefined) history.set(price.productId, [price]);
      else prices.push(price);
    }
    for (const prices of history.values())
      prices.sort(
        (left, right) =>
          left.effectiveFrom.localeCompare(right.effectiveFrom) ||
          left.createdAt.localeCompare(right.createdAt)
      );
    const catalogue = new Map(
      this.deps
        .productsForBusiness(businessId)
        .map((product) => [product.id, product.buyingPrice] as const)
    );
    return (productId, at) => {
      const recorded = history.get(productId);
      if (recorded === undefined) return catalogue.get(productId) ?? null;
      const prices = recorded.filter((price) => price.currency === shopCurrency);
      const inForce = prices.filter((price) => price.effectiveFrom <= at).at(-1) ?? prices[0];
      return inForce?.price ?? null;
    };
  }

  // ---- Helpers ----

  private authorize(input: Scope, permission: BusinessPermission): AuthenticatedActorView {
    return this.deps.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      permission,
      input.now ?? new Date()
    );
  }

  /** Newest first. */
  private ofKind<K extends ShopBookRecord["kind"]>(
    businessId: string,
    kind: K
  ): Extract<ShopBookRecord, { kind: K }>[] {
    return [...this.records.values()]
      .filter(
        (record): record is Extract<ShopBookRecord, { kind: K }> =>
          record.kind === kind && record.businessId === businessId
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  private base(businessId: string, actor: AuthenticatedActorView, now: Date) {
    return {
      id: randomUUID(),
      businessId,
      recordedBy: actor.user.id,
      createdAt: now.toISOString()
    };
  }

  private setStock(input: Scope, productId: string, quantity: number, reason: string, now: Date) {
    this.deps.adjustProductStock({
      sessionId: input.sessionId,
      businessId: input.businessId,
      productId,
      adjustment: { quantityAfter: roundQuantity(quantity), reason },
      now
    });
  }

  private appendLoss(
    businessId: string,
    actor: AuthenticatedActorView,
    now: Date,
    product: ProductSummary,
    source: StockLossRecord["source"],
    quantity: number,
    reason: string | null
  ): StockLossRecord {
    return this.append(
      {
        ...this.base(businessId, actor, now),
        kind: "stock_loss",
        source,
        productId: product.id,
        productName: product.name,
        quantity,
        unitCost: this.unitCost(businessId, product.id, now.toISOString()),
        reason
      },
      { productId: product.id, quantity, source }
    );
  }

  private append<T extends ShopBookRecord>(record: T, payload: Record<string, unknown>): T {
    this.records.set(record.id, record);
    this.deps.recordAuditEvent({
      type: `shop_books.${record.kind}_recorded`,
      aggregateType: "shop_book",
      aggregateId: record.id,
      actorId: record.recordedBy,
      occurredAt: record.createdAt,
      payload: { businessId: record.businessId, ...payload }
    });
    return record;
  }
}

const soldAt = (invoice: InvoiceSummary) => invoice.confirmedAt ?? invoice.createdAt;

function startOfNairobiDay(now: Date): number {
  return Date.parse(`${nairobiDay(now)}T00:00:00Z`) - nairobiOffsetMs;
}

/** Whole Nairobi days, this month so far by default. */
function period(input: { from?: string | null; to?: string | null; now?: Date }) {
  const today = nairobiDay(input.now ?? new Date());
  const to = input.to ?? today;
  const from = input.from ?? `${to.slice(0, 8)}01`;
  if (!isCalendarDay(from) || !isCalendarDay(to) || from > to)
    throw new Cp2Error(400, "period_invalid", "Choose a first day on or before the last day.");
  return { from, to };
}

function mergeQuantities(items: Array<{ productId: string; quantity: number }>) {
  const merged = new Map<string, number>();
  for (const item of items)
    merged.set(
      item.productId,
      roundQuantity(
        (merged.get(item.productId) ?? 0) + positive(item.quantity, "Return a positive quantity.")
      )
    );
  if (merged.size === 0)
    throw new Cp2Error(400, "return_empty", "Say which products were returned.");
  return merged;
}

function positive(value: number, message: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Cp2Error(400, "quantity_invalid", message);
  return value;
}

function money(value: number): number {
  const amount = roundMoney(value);
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Cp2Error(400, "amount_invalid", "The amount must be more than zero.");
  return amount;
}

function moneyMethod(value: string): ShopMoneyMethod {
  const method = moneyMethods.find((candidate) => candidate === value);
  if (method === undefined)
    throw new Cp2Error(400, "payment_method_invalid", "Choose a supported payment method.");
  return method;
}

function optionalText(value: string | null | undefined, limit: number): string | null {
  const text = value?.trim().slice(0, limit);
  return text ? text : null;
}

function requiredText(value: string, message: string, limit: number): string {
  const text = optionalText(value, limit);
  if (text === null) throw new Cp2Error(400, "text_required", message);
  return text;
}
