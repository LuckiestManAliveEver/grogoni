import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RuntimeToolName } from "@grogoni/shared-types";

import { buildApi } from "../../../app.js";
import { createCp2Store } from "../../store.js";

type Store = ReturnType<typeof createCp2Store>;

/** Every back-office tool, run the way a helper runs it: proposed, then confirmed by the owner. */
describe("shop books tools", () => {
  let store: Store;
  let app: ReturnType<typeof buildApi>;
  let owner: Shop;

  beforeEach(async () => {
    store = createCp2Store();
    app = buildApi({ cp2: { store } });
    owner = await openShop("254700009951", "Njeri Duka");
  });
  afterEach(() => app.close());

  interface Shop {
    cookie: string;
    sessionId: string;
    businessId: string;
  }

  async function openShop(phone: string, name: string): Promise<Shop> {
    const signup = await app.inject({
      method: "POST",
      url: "/auth/pin/signup",
      payload: { method: "phone", contact: phone, pin: "1771" }
    });
    const header = signup.headers["set-cookie"];
    const cookie = (Array.isArray(header) ? header[0]! : header!).split(";")[0]!;
    const made = await app.inject({
      method: "POST",
      url: "/businesses",
      headers: { cookie },
      payload: { name, language: "en" }
    });
    return {
      cookie,
      sessionId: cookie.slice(cookie.indexOf("=") + 1),
      businessId: made.json().business.id
    };
  }

  async function post(path: string, payload: object, shop = owner) {
    const response = await app.inject({
      method: "POST",
      url: `/businesses/${shop.businessId}${path}`,
      headers: { cookie: shop.cookie },
      payload
    });
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json();
  }

  async function propose(tool: RuntimeToolName, input: Record<string, unknown>, shop = owner) {
    return store.createRuntimeTurn({
      sessionId: shop.sessionId,
      businessId: shop.businessId,
      message: `/${tool} ${JSON.stringify(input)}`
    });
  }

  /** Runs a tool to the end; a write must wait for the owner first. */
  async function run(tool: RuntimeToolName, input: Record<string, unknown> = {}, shop = owner) {
    const asked = await propose(tool, input, shop);
    if (asked.turn.status !== "needs_confirmation") return asked.turn;
    const done = await store.createRuntimeTurn({
      sessionId: shop.sessionId,
      businessId: shop.businessId,
      runtimeSessionId: asked.session.id,
      message: "confirm",
      confirmationToken: asked.turn.plan.confirmationToken!
    });
    return done.turn;
  }

  const read = async <T>(tool: RuntimeToolName, input: Record<string, unknown> = {}) => {
    const turn = await run(tool, input);
    expect(turn.status, turn.response).toBe("completed");
    return turn.toolResult as T;
  };

  async function refused(tool: RuntimeToolName, input: Record<string, unknown>, text: RegExp) {
    const outcome = await run(tool, input).then(
      (turn) => {
        expect(turn.status).not.toBe("completed");
        return turn.response;
      },
      (error: Error) => error.message
    );
    expect(outcome).toMatch(text);
  }

  const onHand = (id: string) =>
    store.snapshot().products!.find((product) => product.id === id)!.quantity;

  /** 10 soaps in stock at a cost of 60, 4 sold at 100 on a confirmed invoice. */
  async function sellSoap(paid = 0, taxRate = 0) {
    const soap = await post("/products", {
      name: "Soap",
      quantity: 10,
      buyingPrice: 60,
      sellingPrice: 100
    });
    const customer = await post("/customers", { name: "Amina", phone: "+254712000001" });
    const draft = await post("/invoices", {
      customerId: customer.id,
      taxRate,
      items: [{ productId: soap.id, quantity: 4, unitPrice: 100 }]
    });
    const confirmed = await run("invoice.confirm", { invoice: draft.invoiceNumber });
    expect(confirmed.status, confirmed.response).toBe("completed");
    if (paid > 0) await post("/payments", { invoiceId: draft.id, method: "cash", amount: paid });
    return { soap, customer, invoice: draft as { id: string; invoiceNumber: string } };
  }

  const balance = (invoiceId: string) =>
    store
      .listInvoices({ sessionId: owner.sessionId, businessId: owner.businessId })
      .find((invoice) => invoice.id === invoiceId)!;

  it("confirms a draft by its number, which takes the goods out of stock", async () => {
    const { soap, invoice } = await sellSoap();
    expect(onHand(soap.id)).toBe(6);
    expect(balance(invoice.id).status).toBe("confirmed");
  });

  it("changes nothing before the owner confirms", async () => {
    const { soap } = await sellSoap();
    const asked = await propose("stock.write_off", {
      productName: "Soap",
      quantity: 2,
      reason: "damaged"
    });
    expect(asked.turn.status).toBe("needs_confirmation");
    expect(onHand(soap.id)).toBe(6);
    expect(store.snapshot().shopBooks).toHaveLength(0);
  });

  it("takes a return off what is owed first, refunds the rest, and refuses more than was sold", async () => {
    const { soap, customer, invoice } = await sellSoap(250); // owes 150
    const ret = (quantity: number, restock: boolean) => ({
      invoice: invoice.invoiceNumber,
      items: [{ productId: soap.id, quantity }],
      refundMethod: "cash",
      restock,
      reason: "wrong size"
    });

    const first = await run("sale.return", ret(1, true));
    expect(first.toolResult).toMatchObject({ total: 100, balanceCredit: 100, refundAmount: 0 });
    expect(first.response).toContain("Taken off what they owe: 100");
    expect(onHand(soap.id)).toBe(7);
    expect(await read("payments.debtors")).toMatchObject([{ balanceDue: 50 }]);
    // The customer page works out the debt itself and must agree.
    const profile = store.getCustomerProfile({
      sessionId: owner.sessionId,
      businessId: owner.businessId,
      customerId: customer.id
    });
    expect(JSON.stringify(profile)).toContain(":50");

    const second = await run("sale.return", ret(2, false));
    expect(second.toolResult).toMatchObject({ total: 200, balanceCredit: 50, refundAmount: 150 });
    expect(second.response).toContain("Give the customer 150");
    expect(onHand(soap.id)).toBe(7); // damaged goods stay off the shelf
    expect(await read("payments.debtors")).toEqual([]);

    await refused("sale.return", ret(2, true), /Only 1 of Soap can still be returned/u);
    expect(await read<unknown[]>("sale.returns")).toHaveLength(2);
    expect(await read<unknown[]>("payments.list", { invoice: invoice.invoiceNumber })).toEqual([
      expect.objectContaining({ amount: 250, method: "cash" })
    ]);
  });

  it("returns the tax with the goods and refuses a return on a draft", async () => {
    const { soap, customer, invoice } = await sellSoap(464, 0.16);
    const done = await run("sale.return", {
      invoice: invoice.invoiceNumber,
      items: [{ productId: soap.id, quantity: 1 }],
      refundMethod: "mobile_money_manual",
      restock: true
    });
    expect(done.toolResult).toMatchObject({ total: 116, taxTotal: 16, refundAmount: 116 });
    const draft = await post("/invoices", {
      customerId: customer.id,
      items: [{ productId: soap.id, quantity: 1, unitPrice: 100 }]
    });
    await refused(
      "sale.return",
      {
        invoice: draft.invoiceNumber,
        items: [{ productId: soap.id, quantity: 1 }],
        refundMethod: "cash",
        restock: true
      },
      /confirmed sale/u
    );
  });

  it("receives a recorded purchase once, in parts, and tracks what the supplier is owed", async () => {
    const soap = await post("/products", { name: "Soap", quantity: 1, sellingPrice: 100 });
    const supplier = await post("/suppliers", { name: "Muthokinju" });
    const purchase = await post("/purchases", {
      supplierId: supplier.id,
      productId: soap.id,
      quantity: 20,
      buyingPrice: 60,
      currency: "KES"
    });
    expect(onHand(soap.id)).toBe(1);
    expect(await read("suppliers.list", { query: "mutho" })).toMatchObject([{ id: supplier.id }]);

    const part = await run("stock.receive", { purchaseId: purchase.id, quantity: 5 });
    expect(part.response).toContain("Still to come: 15");
    await refused("stock.receive", { purchaseId: purchase.id, quantity: 16 }, /Only 15/u);
    await run("stock.receive", { purchaseId: purchase.id });
    expect(onHand(soap.id)).toBe(21);
    await refused("stock.receive", { purchaseId: purchase.id }, /already received/u);

    await run("supplier.payment.record", {
      supplierId: supplier.id,
      amount: 700,
      method: "bank_transfer"
    });
    expect(await read("supplier.balances")).toEqual([
      {
        supplierName: "Muthokinju",
        currency: "KES",
        purchased: 1200,
        paid: 700,
        balance: 500
      }
    ]);
  });

  it("counts stock, writes off losses, flags low stock and keeps the history", async () => {
    const { soap } = await sellSoap();
    const count = await run("stock.count", { items: [{ productId: soap.id, counted: 5 }] });
    expect(count.response).toContain("Soap: 6 → 5");
    await run("stock.write_off", { productName: "Soap", quantity: 1, reason: "expired" });
    expect(onHand(soap.id)).toBe(4);
    await refused(
      "stock.write_off",
      { productId: soap.id, quantity: 5, reason: "stolen" },
      /has 4/u
    );
    expect(await read("stock.low")).toEqual([]);
    await run("stock.reorder_level.set", { productName: "Soap", level: 8 });
    expect(await read("stock.low")).toMatchObject([{ name: "Soap", onHand: 4, reorderLevel: 8 }]);
    const history = await read<Array<{ reason: string; change: number }>>("stock.history", {
      productName: "Soap"
    });
    expect(history.map((entry) => entry.change)).toEqual(expect.arrayContaining([-1, -4]));
    expect(history.map((entry) => entry.reason)).toEqual(
      expect.arrayContaining(["Stock count", "Write-off: expired"])
    );
  });

  it("closes the cash drawer from cash only, and starts the next period after it", async () => {
    await sellSoap(300);
    await run("expense.record", { amount: 50, category: "Transport", method: "cash" });
    await run("expense.record", { amount: 999, category: "Rent", method: "bank_transfer" });
    const closed = await run("cash.close", { openingFloat: 1000, countedCash: 1240 });
    expect(closed.toolResult).toMatchObject({
      cashPayments: 300,
      cashExpenses: 50,
      expectedCash: 1250,
      difference: -10
    });
    expect(closed.response).toContain("Short by 10");
    const next = await run("cash.close", { openingFloat: 1240, countedCash: 1240 });
    expect(next.response).toContain("It balances");
    expect(await read<unknown[]>("cash.history")).toHaveLength(2);
  });

  it("reports profit after cost, returns, losses and expenses, and says when a cost is unknown", async () => {
    const { soap, invoice } = await sellSoap(400);
    await run("sale.return", {
      invoice: invoice.invoiceNumber,
      items: [{ productId: soap.id, quantity: 1 }],
      refundMethod: "cash",
      restock: true
    });
    await run("stock.write_off", { productId: soap.id, quantity: 1, reason: "damaged" });
    await run("expense.record", { amount: 20, category: "transport", method: "cash" });
    const report = await read<Record<string, unknown>>("reports.profit");
    expect(report).toMatchObject({
      sales: 400,
      returns: 100,
      netSales: 300,
      costOfGoods: 180,
      grossProfit: 120,
      stockLosses: 60,
      expenses: 20,
      netProfit: 40
    });
    expect(report.warning).toBeUndefined();

    const mystery = await post("/products", { name: "Mystery", quantity: 3, sellingPrice: 10 });
    await run("stock.write_off", { productId: mystery.id, quantity: 1, reason: "lost" });
    expect((await read<{ warning: string }>("reports.profit")).warning).toContain("Mystery");
  });

  it("records a pay-later request for the owner to decide, never approving it", async () => {
    const { customer } = await sellSoap();
    expect(await read("customers.list", { query: "amina" })).toMatchObject([{ id: customer.id }]);
    const dueAt = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    await read("credit.request", { customerId: customer.id, amount: 400, dueAt });
    expect(await read("credit.list")).toMatchObject([
      { customerName: "Amina", amount: 400, status: "pending" }
    ]);
    expect(await read("logistics.list")).toEqual([]);
  });

  it("rejects bad input before asking the owner", async () => {
    for (const [tool, input] of [
      ["expense.record", { amount: -5, category: "rent", method: "cash" }],
      ["expense.record", { amount: 5, category: "rent", method: "cheque" }],
      ["reports.profit", { from: "2026-02-31" }],
      ["stock.count", { items: [] }]
    ] as const) {
      const status = await propose(tool, { ...input }).then(
        (asked) => asked.turn.status,
        () => "refused"
      );
      expect(["needs_confirmation", "completed"], tool).not.toContain(status);
    }
  });

  it("keeps shops apart and survives a restart", async () => {
    const { soap, invoice } = await sellSoap();
    await run("sale.return", {
      invoice: invoice.invoiceNumber,
      items: [{ productId: soap.id, quantity: 1 }],
      refundMethod: "cash",
      restock: true
    });
    const other = await openShop("254700009952", "Otieno Duka");
    const seen = await run("sale.returns", {}, other);
    expect(seen.toolResult).toEqual([]);
    const reach = await run(
      "stock.write_off",
      { productId: soap.id, quantity: 1, reason: "x" },
      other
    )
      .then((turn) => turn.status)
      .catch(() => "refused");
    expect(reach).not.toBe("completed");
    expect(onHand(soap.id)).toBe(7);

    const restored = createCp2Store();
    restored.hydrateSnapshot(structuredClone(store.snapshot()));
    expect(restored.snapshot().shopBooks).toEqual(store.snapshot().shopBooks);
    expect(
      restored.listCustomerDebts({ sessionId: owner.sessionId, businessId: owner.businessId })
    ).toMatchObject([{ balanceDue: 300 }]);
  });

  it("holds a cashier to a cashier's permissions", async () => {
    const { soap } = await sellSoap(100);
    const snapshot = structuredClone(store.snapshot());
    for (const membership of snapshot.memberships ?? [])
      if (membership.businessId === owner.businessId) membership.role = "cashier";
    await app.close();
    store = createCp2Store();
    store.hydrateSnapshot(snapshot);
    app = buildApi({ cp2: { store } });

    const status = (tool: RuntimeToolName, input: Record<string, unknown> = {}) =>
      run(tool, input).then(
        (turn) => turn.status,
        () => "refused"
      );
    expect(await status("payments.list")).toBe("completed");
    for (const [tool, input] of [
      ["reports.profit", {}],
      ["supplier.balances", {}],
      ["stock.write_off", { productId: soap.id, quantity: 1, reason: "own use" }]
    ] as const)
      expect(await status(tool, { ...input }), tool).not.toBe("completed");
    expect(onHand(soap.id)).toBe(6);
  });
});
