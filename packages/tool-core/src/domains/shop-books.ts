import type {
  LocalizedText,
  RuntimeToolDefinition,
  RuntimeToolInputFieldSchema,
  RuntimeToolInputFieldType,
  RuntimeToolName,
  ShopModuleId
} from "../contracts/runtime.js";

/**
 * The back-office tools a retail shop needs beside selling and buying (docs/agents/
 * shop-erp-tools.md): lookups that give other tools their ids, returns, stock control, expenses,
 * supplier balances, the cash drawer and profit.
 */
const moneyMethods = "cash, bank_transfer, mobile_money_manual, card_manual, or other_manual.";
const productFields = {
  productId: field("string", "Canonical product ID, when known."),
  productName: field("string", "Product name; use this or productId.")
};

export const shopBooksRuntimeTools = {
  "customers.list": read(
    "customers.list",
    "customers",
    { en: "See customers", sw: "Angalia wateja" },
    "List or search the shop's customers with their IDs, for tools that need a customerId.",
    "customer:read",
    { query: field("string", "Name or phone to look for.") }
  ),
  "suppliers.list": read(
    "suppliers.list",
    "suppliers",
    { en: "See suppliers", sw: "Angalia wasambazaji" },
    "List or search the shop's suppliers with their IDs, for tools that need a supplierId.",
    "supplier:read",
    { query: field("string", "Name or phone to look for.") }
  ),
  "payments.list": read(
    "payments.list",
    "payments",
    { en: "See payments", sw: "Angalia malipo" },
    "List payments customers made, newest first, for the shop or for one invoice.",
    "payment:read",
    { invoice: field("string", "Invoice ID or number, e.g. INV-00012.") }
  ),
  "logistics.list": read(
    "logistics.list",
    "delivery",
    { en: "See deliveries", sw: "Angalia usafirishaji" },
    "List deliveries and pickups with their IDs and status.",
    "logistics:read",
    { status: field("string", "pending, ready, out_for_delivery, completed, or cancelled.") }
  ),
  "credit.list": read(
    "credit.list",
    "payments",
    { en: "Pay-later requests", sw: "Maombi ya mkopo" },
    "List pay-later (mkopo) requests and how each customer paid before. Only the owner approves or declines, on the screen.",
    "payment:read",
    { status: field("string", "pending, approved, or declined.") }
  ),
  "invoice.confirm": write(
    "invoice.confirm",
    "orders",
    { en: "Confirm an invoice", sw: "Thibitisha ankara" },
    "Confirm a draft invoice: it becomes a sale, takes its goods out of stock and can be paid.",
    "invoice:confirm",
    { invoice: field("string", "Draft invoice ID or number, e.g. INV-00012.", true) }
  ),
  "credit.request": write(
    "credit.request",
    "payments",
    { en: "Record a pay-later request", sw: "Rekodi ombi la mkopo" },
    "Record that a customer asks to pay later, for the owner to decide. It approves nothing.",
    "payment:write",
    {
      customerId: field("string", "Customer ID; give this or invoice."),
      invoice: field("string", "Invoice ID or number the request is for."),
      amount: field("number", "Amount to pay later.", true),
      dueAt: field("string", "Promised pay-by date (YYYY-MM-DD), within 60 days.", true),
      note: field("string", "Optional note.")
    }
  ),
  "sale.return": write(
    "sale.return",
    "orders",
    { en: "Record a return", sw: "Rekodi bidhaa iliyorudishwa" },
    "Record goods a customer brought back from a confirmed invoice. Their value first lowers what they still owe; the rest is recorded as a refund. It sends no money.",
    "inventory:adjust",
    {
      invoice: field("string", "Confirmed invoice ID or number, e.g. INV-00012.", true),
      items: field("array", "Returned goods: objects with productId and quantity.", true),
      refundMethod: field("string", `How any refund is given: ${moneyMethods}`, true),
      restock: field(
        "boolean",
        "Whether the goods go back on the shelf; false when damaged.",
        true
      ),
      reason: field("string", "Why they were returned.")
    }
  ),
  "sale.returns": read(
    "sale.returns",
    "orders",
    { en: "See returns", sw: "Angalia zilizorudishwa" },
    "List recorded customer returns and refunds, newest first.",
    "invoice:read",
    {}
  ),
  "stock.low": read(
    "stock.low",
    "catalog",
    { en: "What to reorder", sw: "Bidhaa za kuagiza" },
    "List products at or below their reorder level (2 when none is set), lowest first.",
    "product:read",
    {}
  ),
  "stock.history": read(
    "stock.history",
    "catalog",
    { en: "Stock history", sw: "Historia ya stoki" },
    "List stock changes with their reasons, newest first, for the shop or for one product.",
    "product:read",
    productFields
  ),
  "stock.reorder_level.set": write(
    "stock.reorder_level.set",
    "catalog",
    { en: "Set a reorder level", sw: "Weka kiwango cha kuagiza" },
    "Set the quantity at which a product counts as running low.",
    "product:write",
    { ...productFields, level: field("number", "Reorder when stock is at or below this.", true) }
  ),
  "stock.count": write(
    "stock.count",
    "catalog",
    { en: "Record a stock count", sw: "Rekodi hesabu ya stoki" },
    "Record a physical stock count of several products: corrects stock and keeps each difference as a loss or gain.",
    "inventory:adjust",
    {
      items: field("array", "Counted products: objects with productId and counted.", true),
      note: field("string", "Optional note, e.g. who counted.")
    }
  ),
  "stock.write_off": write(
    "stock.write_off",
    "catalog",
    { en: "Write off stock", sw: "Ondoa stoki iliyoharibika" },
    "Take damaged, expired, stolen or used goods out of stock and record the loss.",
    "inventory:adjust",
    {
      ...productFields,
      quantity: field("number", "Units lost.", true),
      reason: field("string", "Why, e.g. expired, damaged, stolen, own use.", true)
    }
  ),
  "stock.receive": write(
    "stock.receive",
    "catalog",
    { en: "Receive goods", sw: "Pokea bidhaa" },
    "Add delivered goods from a recorded purchase to stock, all or part. purchase.record alone never changes stock. Do not use it for goods already added to stock another way.",
    "inventory:adjust",
    {
      purchaseId: field("string", "Purchase ID from purchase.history.", true),
      quantity: field("number", "Units delivered; everything still to come when omitted.")
    }
  ),
  "expense.record": write(
    "expense.record",
    "payments",
    { en: "Record an expense", sw: "Rekodi matumizi" },
    "Record a running cost such as rent, wages, transport or electricity. Goods bought for sale are purchase.record, not an expense.",
    "payment:write",
    {
      amount: field("number", "Amount spent.", true),
      category: field("string", "Short category, e.g. rent, wages, transport.", true),
      method: field("string", `How it was paid: ${moneyMethods}`, true),
      spentOn: field("string", "Day it was spent (YYYY-MM-DD); today when omitted."),
      note: field("string", "Optional note.")
    }
  ),
  "expenses.list": read(
    "expenses.list",
    "payments",
    { en: "See expenses", sw: "Angalia matumizi" },
    "List recorded expenses, newest first.",
    "payment:read",
    periodFields()
  ),
  "supplier.payment.record": write(
    "supplier.payment.record",
    "suppliers",
    { en: "Record a supplier payment", sw: "Rekodi malipo kwa msambazaji" },
    "Record money the shop paid a supplier. It sends no money.",
    "payment:write",
    {
      supplierId: field("string", "Supplier ID from suppliers.list.", true),
      amount: field("number", "Amount paid.", true),
      method: field("string", `How it was paid: ${moneyMethods}`, true),
      currency: field("string", "ISO currency code; KES when omitted."),
      reference: field("string", "Payment reference, if any."),
      note: field("string", "Optional note.")
    }
  ),
  "supplier.balances": read(
    "supplier.balances",
    "suppliers",
    { en: "What we owe suppliers", sw: "Madeni kwa wasambazaji" },
    "Show what the shop owes each supplier: recorded purchases minus recorded supplier payments. Scanned receipts are not counted.",
    "report:read",
    {}
  ),
  "cash.close": write(
    "cash.close",
    "payments",
    { en: "Close the cash drawer", sw: "Funga hesabu ya pesa taslimu" },
    "Close the day's cash: compares the cash counted with the opening float plus cash payments, less cash refunds, expenses and supplier payments since the last close.",
    "payment:write",
    {
      openingFloat: field("number", "Cash in the drawer when this period started.", true),
      countedCash: field("number", "Cash counted in the drawer now.", true),
      note: field("string", "Optional note about a difference.")
    }
  ),
  "cash.history": read(
    "cash.history",
    "payments",
    { en: "Cash closings", sw: "Historia ya kufunga hesabu" },
    "List past cash drawer closings and their differences, newest first.",
    "payment:read",
    {}
  ),
  "reports.profit": read(
    "reports.profit",
    "insights",
    { en: "Profit and loss", sw: "Faida na hasara" },
    "Profit and loss for a period: sales without tax, returns, cost of goods, stock losses, expenses and net profit.",
    "report:read",
    periodFields()
  )
} satisfies Partial<Record<RuntimeToolName, RuntimeToolDefinition>>;

function periodFields() {
  return {
    from: field("string", "First day (YYYY-MM-DD); the start of this month when omitted."),
    to: field("string", "Last day (YYYY-MM-DD); today when omitted.")
  };
}

function field(
  type: RuntimeToolInputFieldType,
  description: string,
  required = false
): RuntimeToolInputFieldSchema {
  return { type, description, ...(required ? { required: true } : {}) };
}

type Fields = Record<string, RuntimeToolInputFieldSchema>;

function read(
  name: RuntimeToolName,
  module: ShopModuleId,
  label: LocalizedText,
  description: string,
  requiredPermission: string,
  properties: Fields
): RuntimeToolDefinition {
  return tool(name, module, label, description, requiredPermission, properties, true);
}

/** Every write here changes the shop's books, so each one waits for the owner's yes. */
function write(
  name: RuntimeToolName,
  module: ShopModuleId,
  label: LocalizedText,
  description: string,
  requiredPermission: string,
  properties: Fields
): RuntimeToolDefinition {
  return tool(name, module, label, description, requiredPermission, properties, false);
}

function tool(
  name: RuntimeToolName,
  module: ShopModuleId,
  label: LocalizedText,
  description: string,
  requiredPermission: string,
  properties: Fields,
  readOnly: boolean
): RuntimeToolDefinition {
  return {
    name,
    hub: { module, label },
    description,
    risk: readOnly ? "low" : "high",
    requiresConfirmation: !readOnly,
    readOnly,
    requiredPermission,
    inputSchema: { type: "object", properties },
    mcpExposable: false
  };
}
