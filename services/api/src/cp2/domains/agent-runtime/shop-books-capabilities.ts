import type {
  CashCloseRecord,
  GoodsReceivedRecord,
  RuntimePlannedAction,
  SaleReturnRecord,
  ShopBookRecord,
  StockCountResult
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";
import { optionalRuntimeString } from "./capability-inputs.js";
import { findRuntimeProductByName } from "./runtime-entity-lookup.js";
import type { AgentRuntimeDomainDeps } from "./store.js";

export const shopBooksToolNames = new Set<string>([
  "customers.list",
  "suppliers.list",
  "payments.list",
  "logistics.list",
  "credit.list",
  "invoice.confirm",
  "credit.request",
  "sale.return",
  "sale.returns",
  "stock.low",
  "stock.history",
  "stock.reorder_level.set",
  "stock.count",
  "stock.write_off",
  "stock.receive",
  "expense.record",
  "expenses.list",
  "supplier.payment.record",
  "supplier.balances",
  "cash.close",
  "cash.history",
  "reports.profit"
]);

/** Rows a chat answer can carry; a narrower search finds the rest. */
const listLimit = 50;

/** Runs the back-office tools (docs/agents/shop-erp-tools.md) on the shop's own domains. */
export function executeShopBooksCapability(
  deps: AgentRuntimeDomainDeps,
  input: {
    sessionId: string | null;
    businessId: string;
    action: RuntimePlannedAction;
    now: Date;
  }
): unknown {
  const values = input.action.input;
  const scope = { sessionId: input.sessionId, businessId: input.businessId, now: input.now };
  const books = deps.shopBooks;
  const text = (field: string) => optionalRuntimeString(values[field]);
  const invoiceId = (field = "invoice") => {
    const reference = text(field);
    return reference === null ? null : books.resolveInvoice(input.businessId, reference).id;
  };
  const productId = () => {
    const id = text("productId");
    if (id !== null) return id;
    const product = findRuntimeProductByName(deps, input.businessId, text("productName") ?? "");
    if (product === null)
      throw new Cp2Error(404, "runtime_product_not_found", "The product was not found.");
    return product.id;
  };

  switch (input.action.toolName) {
    case "customers.list":
      return contactRows(deps.listCustomers(scope), text("query"));
    case "suppliers.list":
      return contactRows(deps.listSuppliers(scope), text("query"));
    case "payments.list": {
      // Checks access before the reference, so a refusal never says whether an invoice exists.
      const payments = deps.listPayments(scope);
      const wanted = invoiceId();
      return payments
        .filter((payment) => wanted === null || payment.invoiceId === wanted)
        .reverse()
        .slice(0, listLimit)
        .map(({ invoiceNumber, customerName, amount, method, reference, createdAt }) => ({
          invoiceNumber,
          customerName,
          amount,
          method,
          reference,
          createdAt
        }));
    }
    case "logistics.list": {
      const status = text("status");
      return deps
        .listLogistics(scope)
        .filter((item) => status === null || item.status === status)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .slice(0, listLimit)
        .map(({ id, invoiceNumber, customerName, method, status: at, destination }) => ({
          id,
          invoiceNumber,
          customerName,
          method,
          status: at,
          destination
        }));
    }
    case "credit.list": {
      const status = text("status");
      return deps
        .listCreditRequests(scope)
        .filter((request) => status === null || request.status === status)
        .slice(0, listLimit)
        .map(({ customerName, amount, dueAt, status: at, record }) => ({
          customerName,
          amount,
          dueAt,
          status: at,
          paidOnTime: record?.paidOnTime,
          paidLate: record?.paidLate,
          overdue: record?.overdue
        }));
    }
    case "invoice.confirm":
      return deps.confirmInvoice({ ...scope, invoiceId: invoiceId() ?? "" }).invoice;
    case "credit.request":
      return deps.createCreditRequest({
        ...scope,
        requestedBy: "helper",
        body: {
          customerId: text("customerId"),
          invoiceId: invoiceId(),
          amount: values.amount,
          dueAt: values.dueAt,
          note: text("note")
        }
      });
    case "sale.return":
      return books.recordReturn({
        ...scope,
        invoiceId: text("invoice") ?? "",
        items: rows(values.items).map((item) => ({
          productId: String(item.productId ?? ""),
          quantity: Number(item.quantity)
        })),
        refundMethod: String(values.refundMethod ?? ""),
        restock: values.restock === true,
        reason: text("reason")
      });
    case "sale.returns":
      return books
        .listReturns(scope)
        .slice(0, listLimit)
        .map((record) => ({
          invoiceNumber: record.invoiceNumber,
          customerName: record.customerName,
          goods: record.lines.map((line) => `${line.quantity} × ${line.productName}`).join(", "),
          total: record.total,
          refundAmount: record.refundAmount,
          reason: record.reason,
          createdAt: record.createdAt
        }));
    case "stock.low":
      return books.listLowStock(scope);
    case "stock.history": {
      const asked = text("productId") !== null || text("productName") !== null;
      return books.listStockHistory({ ...scope, productId: asked ? productId() : null });
    }
    case "stock.reorder_level.set":
      return books.setReorderLevel({
        ...scope,
        productId: productId(),
        level: Number(values.level)
      });
    case "stock.count":
      return books.recordStockCount({
        ...scope,
        items: rows(values.items).map((item) => ({
          productId: String(item.productId ?? ""),
          counted: Number(item.counted)
        })),
        note: text("note")
      });
    case "stock.write_off":
      return books.writeOffStock({
        ...scope,
        productId: productId(),
        quantity: Number(values.quantity),
        reason: text("reason") ?? ""
      });
    case "stock.receive":
      return books.receivePurchase({
        ...scope,
        purchaseId: text("purchaseId") ?? "",
        quantity: typeof values.quantity === "number" ? values.quantity : null
      });
    case "expense.record":
      return books.recordExpense({
        ...scope,
        amount: Number(values.amount),
        category: text("category") ?? "",
        method: String(values.method ?? ""),
        spentOn: text("spentOn"),
        note: text("note")
      });
    case "expenses.list":
      return books
        .listExpenses({ ...scope, from: text("from"), to: text("to") })
        .slice(0, listLimit)
        .map(({ spentOn, category, amount, method, note }) => ({
          spentOn,
          category,
          amount,
          method,
          note
        }));
    case "supplier.payment.record":
      return books.recordSupplierPayment({
        ...scope,
        supplierId: text("supplierId") ?? "",
        amount: Number(values.amount),
        method: String(values.method ?? ""),
        currency: text("currency"),
        reference: text("reference"),
        note: text("note")
      });
    case "supplier.balances":
      return books
        .listSupplierBalances(scope)
        .map(({ supplierName, currency, purchased, paid, balance }) => ({
          supplierName,
          currency,
          purchased,
          paid,
          balance
        }));
    case "cash.close":
      return books.closeCash({
        ...scope,
        openingFloat: Number(values.openingFloat),
        countedCash: Number(values.countedCash),
        note: text("note")
      });
    case "cash.history":
      return books
        .listCashClosings(scope)
        .slice(0, listLimit)
        .map(({ createdAt, expectedCash, countedCash, difference, note }) => ({
          closedAt: createdAt,
          expectedCash,
          countedCash,
          difference,
          note
        }));
    case "reports.profit":
      return books.getProfitReport({ ...scope, from: text("from"), to: text("to") });
    default:
      return null;
  }
}

/**
 * The reply to a confirmed action. It says what changed where the owner must act on or check the
 * result: the refund to hand over, the drawer's difference.
 */
export function confirmedReply(toolName: string, result: unknown): string {
  if (toolName === "pages.make")
    return "Ukurasa uko tayari · Your page is ready. Share the link now: it is shown once.";
  if (toolName === "stock.count") {
    const { counted, corrected } = result as StockCountResult;
    return corrected.length === 0
      ? `Counted ${counted}. The stock matches.`
      : [
          `Counted ${counted}, corrected ${corrected.length}:`,
          ...corrected
            .slice(0, 20)
            .map((item) => `• ${item.product}: ${item.before} → ${item.after}`),
          ...(corrected.length > 20 ? [`and ${corrected.length - 20} more.`] : [])
        ].join("\n");
  }
  const kind = (result as Partial<ShopBookRecord> | null)?.kind;
  if (toolName === "sale.return" && kind === "sale_return") {
    const record = result as SaleReturnRecord;
    return [
      `Return recorded on ${record.invoiceNumber}: ${record.total}.`,
      ...(record.balanceCredit > 0 ? [`Taken off what they owe: ${record.balanceCredit}.`] : []),
      ...(record.refundAmount > 0
        ? [`Give the customer ${record.refundAmount} (no money was sent).`]
        : [])
    ].join(" ");
  }
  if (toolName === "stock.receive" && kind === "goods_received") {
    const record = result as GoodsReceivedRecord;
    return `Received ${record.quantity} of ${record.productName}. Still to come: ${record.remaining}.`;
  }
  if (toolName === "cash.close" && kind === "cash_close") {
    const record = result as CashCloseRecord;
    const outcome =
      record.difference === 0
        ? "It balances."
        : record.difference < 0
          ? `Short by ${-record.difference}.`
          : `Over by ${record.difference}.`;
    return `Cash closed. Expected ${record.expectedCash}, counted ${record.countedCash}. ${outcome}`;
  }
  return `Confirmed and executed ${toolName}.`;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> => item !== null && typeof item === "object"
      )
    : [];
}

function contactRows(
  contacts: ReadonlyArray<{ id: string; name: string; phone: string | null }>,
  query: string | null
) {
  const wanted = query?.toLowerCase();
  return contacts
    .filter(
      (contact) =>
        wanted === undefined ||
        contact.name.toLowerCase().includes(wanted) ||
        contact.phone?.includes(wanted)
    )
    .sort((left, right) => left.name.localeCompare(right.name))
    .slice(0, listLimit)
    .map(({ id, name, phone }) => ({ id, name, phone }));
}
