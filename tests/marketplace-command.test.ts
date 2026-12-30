import { describe, expect, it } from "vitest";
import {
  createMarketplaceProposal,
  parseMarketplaceCommand
} from "../packages/tool-core/src/parsers/marketplace-command";
import { isShopInstruction } from "../services/api/src/daemon/business-skills";

const parsed = (message: string) => {
  const command = parseMarketplaceCommand(message);
  if (command === null) return null;
  const rest: Partial<typeof command> = { ...command };
  delete rest.language;
  return rest;
};

describe("marketplace requests", () => {
  it("never takes the owner's own shop for goods, nor 'another shop' for a shop's name", () => {
    expect(parsed("Help me stock my shop from another shop's catalogue")).toEqual({
      kind: "shops",
      copyable: true
    });
    expect(parsed("stock my shop from Kwa Mama's shop")).toEqual({
      kind: "copy",
      shop: "kwa mama",
      items: []
    });
  });

  it.each([
    "list shops in the marketplace",
    "List the shops from the marketplace.",
    "What shops are there?",
    "which shops are in the marketplace?",
    "show me all the marketplace shops",
    "list shops",
    "please can you show me the shops in the market",
    "nionyeshe maduka sokoni",
    "kuna maduka gani sokoni?",
    "orodhesha maduka ya sokoni"
  ])("lists shops: %s", (message) => {
    expect(parsed(message)).toEqual({ kind: "shops" });
  });

  it.each([
    "list products from the marketplace",
    "show products in the marketplace",
    "Show me the products available in the market place",
    "browse the marketplace",
    "what is sold in the marketplace?",
    "what can I buy in the marketplace",
    "orodhesha bidhaa za sokoni",
    "kuna nini sokoni"
  ])("lists what the market sells: %s", (message) => {
    expect(parsed(message)).toEqual({ kind: "products" });
  });

  it.each([
    ["find sugar in the marketplace", "sugar"],
    ["search the market for unga", "unga"],
    ["look for cooking oil on the marketplace", "cooking oil"],
    ["how much is sugar in the market?", "sugar"],
    ["is there any rice in the marketplace?", "rice"],
    ["which shops sell sugar?", "sugar"],
    ["who sells maize flour in the marketplace", "maize flour"],
    ["tafuta sukari sokoni", "sukari"],
    ["bei ya unga sokoni", "unga"],
    ["nani anauza mchele", "mchele"]
  ])("searches the market: %s", (message, search) => {
    expect(parsed(message)).toEqual({ kind: "products", search });
  });

  it.each([
    ["show products from Kwa Mama shop", "kwa mama"],
    ["list the products in the shop called Duka Bora", "duka bora"],
    ["what does Kwa Mama sell?", "kwa mama"]
  ])("reads one shop: %s", (message, shop) => {
    expect(parsed(message)).toEqual({ kind: "products", shop });
  });

  it.each([
    ["copy inventory from the marketplace dataset", []],
    ["copy inventory from the market place dataset to my shop", []],
    ["import the starter catalogue", []],
    ["import products from the marketplace", []],
    ["copy sugar and cooking oil from the market list", ["sugar", "cooking oil"]],
    ["add sugar from the market list", ["sugar"]],
    ["nakili sukari na unga kutoka sokoni", ["sukari", "unga"]],
    ["I want to copy all products from the marketplace into my inventory", []]
  ])("copies from the market list: %s", (message, items) => {
    expect(parsed(message)).toEqual({ kind: "copy", shop: null, items });
  });

  it.each([
    ["copy products from Kwa Mama", "kwa mama", []],
    ["copy inventory from Kwa Mama's shop", "kwa mama", []],
    ["copy Kwa Mama's stock list", "kwa mama", []],
    ["import sugar and rice from Duka Bora shop to my shop", "duka bora", ["sugar", "rice"]],
    ["nakili bidhaa kutoka duka la Akinyi", "akinyi", []]
  ])("copies from a shop: %s", (message, shop, items) => {
    expect(parsed(message)).toEqual({ kind: "copy", shop, items });
  });

  it("keeps a count, and shows which shops can be copied when none is named", () => {
    expect(parsed("copy 10 products from the marketplace")).toEqual({
      kind: "copy",
      shop: null,
      items: [],
      count: 10
    });
    for (const message of [
      "copy inventory from the marketplace shops",
      "copy products from another shop",
      "which shops can I copy from?"
    ])
      expect(parsed(message), message).toEqual({ kind: "shops", copyable: true });
  });

  it.each([
    "show products",
    "list my products",
    "show stock",
    "open shop",
    "fungua duka",
    "open the shop",
    "show my shops",
    "add 10 bags of sugar",
    "add 10 bags of sugar from the supplier",
    "import products from this excel file",
    "import products from products.csv",
    "copy the invoice",
    "copy products from my phone",
    "import products from supplier Amina",
    "leta duka langu",
    "nani ana deni",
    "who has not paid?",
    "which customers owe me money",
    "who sells the most",
    "how do I sell in the marketplace?",
    "how is the market today",
    "why is my shop not in the marketplace",
    "record a payment of 5000 from Amina",
    "send a message to Market Fresh",
    "hello",
    "copy that"
  ])("leaves everything else alone: %s", (message) => {
    expect(parsed(message)).toBeNull();
  });

  it("proposes the marketplace tools, and only copying needs a yes", () => {
    expect(createMarketplaceProposal("list shops in the marketplace")).toMatchObject({
      toolName: "catalogue.marketplace.search",
      validation: { ok: true }
    });
    expect(createMarketplaceProposal("tafuta sukari sokoni")).toMatchObject({
      toolName: "catalogue.marketplace.products",
      input: { search: "sukari", language: "sw" },
      validation: { ok: true }
    });
    expect(createMarketplaceProposal("copy sugar from Kwa Mama")).toMatchObject({
      toolName: "catalogue.marketplace.import",
      input: { shop: "kwa mama", items: ["sugar"] },
      validation: { ok: true }
    });
  });

  it("is a shop instruction in My Assistant, so it reaches the agent that has the tools", () => {
    for (const message of ["what shops are there?", "copy inventory from the marketplace dataset"])
      expect(isShopInstruction(message), message).toBe(true);
    expect(isShopInstruction("how do I sell in the marketplace?")).toBe(false);
  });
});
