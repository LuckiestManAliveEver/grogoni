// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { ProductSummary } from "@grogoni/shared-types";

import { messageLanguage, suggestOrder } from "../apps/web/src/order-suggestion";

// The helper's draft for a customer's message (docs/frontend/frontend.md, "Helper drafts").

const product = (
  id: string,
  name: string,
  sellingPrice: number | null,
  quantity: number,
  aliases: string[] = []
): ProductSummary =>
  ({
    id,
    businessId: "shop-a",
    name,
    sku: null,
    aliases,
    unit: "pc",
    quantity,
    buyingPrice: null,
    sellingPrice,
    createdAt: "",
    updatedAt: ""
  }) as ProductSummary;

const catalogue = [
  product("unga", "Unga Pembe 2kg", 180, 30),
  product("sukari", "Sukari 1kg", 160, 40),
  product("pishori", "Mchele Pishori 2kg", 420, 0, ["mchele"]),
  product("mafuta", "Mafuta ya kupikia 1L", 330, null as never)
];

describe("helper order suggestion", () => {
  it("builds an order card in Swahili from the shop's own catalogue", () => {
    const text = "Nipe unga mbili, sukari 5 na mchele pishori. Mnaleta kesho?";
    expect(messageLanguage(text)).toBe("sw");
    const suggestion = suggestOrder(text, catalogue, "sw")!;
    expect(suggestion.kind).toBe("order");
    expect(suggestion.lines.map((line) => [line.productId, line.quantity])).toEqual([
      ["unga", 2],
      ["sukari", 5],
      ["pishori", 1]
    ]);
    expect(suggestion.short.map((line) => line.productId)).toEqual(["pishori"]);
    expect(suggestion.reply).toContain("Sawa! Unga Pembe 2kg × 2, Sukari 1kg × 5.");
    expect(suggestion.reply).toContain("Mchele Pishori 2kg imeisha leo.");
    expect(suggestion.reply).toContain("Nikuletee lini?");
  });

  it("answers a price question, in English when the customer writes English", () => {
    const text = "How much is sugar today? Sukari price?";
    const suggestion = suggestOrder(
      "How much is the 1kg sukari?",
      catalogue,
      messageLanguage("How much is the cost?")
    )!;
    expect(messageLanguage(text)).toBe("sw");
    expect(suggestion.kind).toBe("price");
    expect(suggestion.reply).toMatch(/^Sukari 1kg is Ksh\s?160/u);
  });

  it("offers nothing for a message that is not about goods, or names nothing it sells", () => {
    expect(suggestOrder("Asante sana!", catalogue, "sw")).toBeNull();
    expect(suggestOrder("Nataka simu mpya", catalogue, "sw")).toBeNull();
  });
});
