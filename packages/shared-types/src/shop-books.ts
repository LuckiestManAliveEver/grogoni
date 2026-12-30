import type { InventoryMovementSummary, PaymentMethod } from "./index.js";

// The shop's back-office books (docs/agents/shop-erp-tools.md): what a retail shop records beside
// sales, payments and purchases. Recording never moves money; it says what the shop already did.

/** How money left the shop. "mpesa" is reserved for payments the provider itself confirmed. */
export type ShopMoneyMethod = Exclude<PaymentMethod, "mpesa">;

interface ShopBookEntryBase {
  id: string;
  businessId: string;
  recordedBy: string;
  createdAt: string;
}

export interface SaleReturnLine {
  invoiceItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  /** What the customer paid or owed for these goods, tax included. */
  value: number;
  /** Cost per unit when it was sold; null when the shop never recorded one. */
  unitCost: number | null;
  /** The goods went back on the shelf. */
  restocked: boolean;
}

/** Goods a customer brought back: lowers what they owe first, then refunds the rest. */
export interface SaleReturnRecord extends ShopBookEntryBase {
  kind: "sale_return";
  invoiceId: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string | null;
  lines: SaleReturnLine[];
  total: number;
  /** The tax inside `total`. */
  taxTotal: number;
  /** Taken off what the customer still owed on the order. */
  balanceCredit: number;
  /** Given back to the customer. */
  refundAmount: number;
  refundMethod: ShopMoneyMethod | null;
  reason: string | null;
}

export interface ExpenseRecord extends ShopBookEntryBase {
  kind: "expense";
  amount: number;
  category: string;
  method: ShopMoneyMethod;
  /** The Nairobi day it belongs to (YYYY-MM-DD). */
  spentOn: string;
  note: string | null;
}

export interface SupplierPaymentRecord extends ShopBookEntryBase {
  kind: "supplier_payment";
  supplierId: string;
  supplierName: string;
  amount: number;
  currency: string;
  method: ShopMoneyMethod;
  reference: string | null;
  note: string | null;
}

/** Goods from a recorded purchase put into stock, whole or in parts. */
export interface GoodsReceivedRecord extends ShopBookEntryBase {
  kind: "goods_received";
  purchaseId: string;
  productId: string;
  productName: string;
  quantity: number;
  /** Still to come on that purchase after this delivery. */
  remaining: number;
}

/** Stock that changed without a sale: damaged, expired or stolen goods, or a count correction. */
export interface StockLossRecord extends ShopBookEntryBase {
  kind: "stock_loss";
  source: "write_off" | "count";
  productId: string;
  productName: string;
  /** Units gone; negative when a count found more than the books said. */
  quantity: number;
  unitCost: number | null;
  reason: string | null;
}

/** "Tell me when this is down to N"; one per product, replaced when set again. */
export interface ReorderLevelRecord extends ShopBookEntryBase {
  kind: "reorder_level";
  productId: string;
  level: number;
}

export interface CashCloseRecord extends ShopBookEntryBase {
  kind: "cash_close";
  /** Cash since this moment: the previous close, or the start of the Nairobi day. */
  since: string;
  openingFloat: number;
  cashPayments: number;
  cashRefunds: number;
  cashExpenses: number;
  cashToSuppliers: number;
  expectedCash: number;
  countedCash: number;
  /** Counted minus expected: negative is short, positive is over. */
  difference: number;
  note: string | null;
}

export type ShopBookRecord =
  | SaleReturnRecord
  | ExpenseRecord
  | SupplierPaymentRecord
  | GoodsReceivedRecord
  | StockLossRecord
  | ReorderLevelRecord
  | CashCloseRecord;

export interface LowStockItem {
  productId: string;
  name: string;
  onHand: number;
  unit: string;
  reorderLevel: number;
}

export interface SupplierBalance {
  supplierId: string;
  supplierName: string;
  currency: string;
  purchased: number;
  paid: number;
  /** Purchased minus paid; negative when the shop paid ahead. */
  balance: number;
}

export interface StockCountResult {
  counted: number;
  corrected: Array<{ product: string; before: number; after: number; difference: number }>;
}

export interface StockMovementEntry {
  product: string;
  at: string;
  change: number;
  onHandAfter: number;
  type: InventoryMovementSummary["type"];
  reason: string;
}

/** Profit and loss for a period of Nairobi days, from what the shop recorded. */
export interface ProfitReport {
  from: string;
  to: string;
  salesCount: number;
  /** Confirmed sales, tax excluded. */
  sales: number;
  taxOnSales: number;
  /** Returned goods, tax excluded. */
  returns: number;
  netSales: number;
  costOfGoods: number;
  grossProfit: number;
  stockLosses: number;
  expenses: number;
  expensesByCategory: Record<string, number>;
  netProfit: number;
  /** Present when some goods have no recorded buying price: the profit shown is too high. */
  warning?: string;
}
