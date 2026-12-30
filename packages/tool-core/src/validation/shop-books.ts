import { invalid, valid, type ValidationResult } from "../contracts/runtime.js";

const moneyMethods = [
  "cash",
  "bank_transfer",
  "mobile_money_manual",
  "card_manual",
  "other_manual"
];

const isText = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const isAmount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0;
const isNonNegative = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** A real calendar day written YYYY-MM-DD. */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

const all = (...checks: Array<[ok: boolean, message: string]>): ValidationResult => {
  const errors = checks.filter(([ok]) => !ok).map(([, message]) => message);
  return errors.length === 0 ? valid() : invalid(...errors);
};

const itemsOk = (value: unknown, quantityField: string, check: (value: unknown) => boolean) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= 200 &&
  value.every(
    (item) =>
      item !== null &&
      typeof item === "object" &&
      isText((item as Record<string, unknown>).productId) &&
      check((item as Record<string, unknown>)[quantityField])
  );

/** Input checks for the shop-books tools that write or take a period; null for any other tool. */
export function validateShopBooksInput(
  toolName: string,
  input: Record<string, unknown>
): ValidationResult | null {
  const product: [boolean, string] = [
    isText(input.productId) || isText(input.productName),
    "Which product is it?"
  ];
  const amount: [boolean, string] = [isAmount(input.amount), "How much was it?"];
  const method = (value: unknown): [boolean, string] => [
    moneyMethods.includes(String(value)),
    "How was it paid: cash, bank, mobile money, card or other?"
  ];
  const day = (value: unknown): [boolean, string] => [
    value === undefined || isCalendarDay(value),
    "Write dates as YYYY-MM-DD."
  ];
  switch (toolName) {
    case "invoice.confirm":
      return all([isText(input.invoice), "Which invoice should I confirm?"]);
    case "credit.request":
      return all(
        [isText(input.customerId) || isText(input.invoice), "Which customer or invoice is it for?"],
        [isAmount(input.amount), "How much does the customer want to pay later?"],
        [isText(input.dueAt), "When will the customer pay?"]
      );
    case "sale.return":
      return all(
        [isText(input.invoice), "Which invoice were the goods sold on?"],
        [
          itemsOk(input.items, "quantity", isAmount),
          "Which products came back, and how many of each?"
        ],
        [
          moneyMethods.includes(String(input.refundMethod)),
          "How is a refund given: cash, bank, mobile money, card or other?"
        ],
        [typeof input.restock === "boolean", "Can the goods be sold again?"]
      );
    case "stock.reorder_level.set":
      return all(product, [isNonNegative(input.level), "At what quantity should I warn you?"]);
    case "stock.count":
      return all([
        itemsOk(input.items, "counted", isNonNegative),
        "Which products did you count, and how many of each are there?"
      ]);
    case "stock.write_off":
      return all(
        product,
        [isAmount(input.quantity), "How many were lost?"],
        [isText(input.reason), "Why are they written off?"]
      );
    case "stock.receive":
      return all(
        [isText(input.purchaseId), "Which recorded purchase was delivered?"],
        [
          input.quantity === undefined || isAmount(input.quantity),
          "Delivered quantity must be a positive number."
        ]
      );
    case "expense.record":
      return all(
        amount,
        [isText(input.category), "What was the money spent on?"],
        method(input.method),
        day(input.spentOn)
      );
    case "supplier.payment.record":
      return all(
        [isText(input.supplierId), "Which supplier was paid?"],
        amount,
        method(input.method)
      );
    case "cash.close":
      return all(
        [isNonNegative(input.openingFloat), "How much cash was in the drawer at the start?"],
        [isNonNegative(input.countedCash), "How much cash is in the drawer now?"]
      );
    case "expenses.list":
    case "reports.profit":
      return all(day(input.from), day(input.to));
    default:
      return null;
  }
}
