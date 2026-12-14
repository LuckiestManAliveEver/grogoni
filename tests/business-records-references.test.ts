import { describe, expect, it } from "vitest";
import {
  effectiveStepInput,
  referenceProblems,
  resolveStepInput,
  stepReferences
} from "../services/api/src/cp2/domains/agent-runtime/business-records-references";

const supplier = {
  id: "supplier",
  capability: "supplier.create",
  input: { name: "Otieno" },
  dependencies: []
};
const product = {
  id: "product",
  capability: "product.create",
  input: { name: "Sugar", unit: "kg" },
  dependencies: []
};
const purchase = {
  id: "buy",
  capability: "purchase.record",
  input: {
    supplierId: "@step:supplier",
    productId: "@step:product",
    quantity: 10,
    buyingPrice: 120
  },
  dependencies: ["supplier", "product"]
};

/** "@step:<id>" lets a step use the record an earlier step of the same task created. */
describe("Business Records step references", () => {
  it("finds references only in the id fields that take a record", () => {
    expect(stepReferences("purchase.record", purchase.input)).toEqual([
      { stepId: "supplier", creates: "supplier.create" },
      { stepId: "product", creates: "product.create" }
    ]);
    expect(
      stepReferences("sale.record", {
        customerId: "@step:ann",
        items: [{ productId: "@step:product", quantity: 1, unitPrice: 5 }, { productId: "p-1" }]
      })
    ).toEqual([
      { stepId: "ann", creates: "customer.create" },
      { stepId: "product", creates: "product.create" }
    ]);
    expect(stepReferences("product.create", { name: "@step:supplier" })).toEqual([]);
  });

  it("accepts references to earlier, awaited steps that create that kind of record", () => {
    expect(referenceProblems([supplier, product, purchase])).toEqual([]);
  });

  it.each([
    ["a later step", [purchase, supplier, product]],
    [
      "the wrong kind of record",
      [{ ...supplier, id: "product" }, { ...product, id: "supplier" }, purchase]
    ],
    [
      "a step it does not wait for",
      [supplier, product, { ...purchase, dependencies: ["product"] }]
    ],
    [
      "a field that holds no record",
      [supplier, { ...product, input: { name: "@step:supplier", unit: "kg" } }]
    ]
  ])("refuses a reference to %s", (_, steps) => {
    expect(referenceProblems(steps)).not.toEqual([]);
  });

  it("resolves each reference to the created record's id, and never guesses", () => {
    const ids = new Map([
      ["supplier", "s-123"],
      ["product", "p-456"]
    ]);
    expect(resolveStepInput(purchase, ids)).toEqual({
      supplierId: "s-123",
      productId: "p-456",
      quantity: 10,
      buyingPrice: 120
    });
    // The compiled step is never changed.
    expect(purchase.input.supplierId).toBe("@step:supplier");
    expect(() => resolveStepInput(purchase, new Map([["supplier", "s-123"]]))).toThrow(
      "needs the verified record of step product"
    );
  });

  it("leaves other environments' inputs untouched without reading anything", async () => {
    const query = async () => {
      throw new Error("must not query");
    };
    const task = {
      id: "t",
      businessId: "b",
      actorId: "a",
      environmentId: "grogoni.retail.inventory",
      plan: []
    };
    expect(await effectiveStepInput(query, task, purchase)).toBe(purchase.input);
  });

  it("resolves only from verified records the database returns", async () => {
    const task = {
      id: "t",
      businessId: "b",
      actorId: "a",
      environmentId: "grogoni.business.records",
      plan: [supplier, product, purchase] as never
    };
    const query = async () => ({ rows: [{ step_id: "supplier", record_id: "s-123" }] }) as never;
    // The product step is not verified yet, so the purchase cannot run.
    await expect(effectiveStepInput(query, task, purchase)).rejects.toThrow(
      "needs the verified record of step product"
    );
  });
});
