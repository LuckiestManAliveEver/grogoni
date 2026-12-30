import type { ShopBooksDomain } from "./store.js";

/** What other domains may use of the shop books; its storage stays private. */
export type ShopBooksPort = Pick<
  ShopBooksDomain,
  | "resolveInvoice"
  | "recordReturn"
  | "listReturns"
  | "setReorderLevel"
  | "listLowStock"
  | "listStockHistory"
  | "recordStockCount"
  | "writeOffStock"
  | "receivePurchase"
  | "recordExpense"
  | "listExpenses"
  | "recordSupplierPayment"
  | "listSupplierBalances"
  | "closeCash"
  | "listCashClosings"
  | "getProfitReport"
>;
