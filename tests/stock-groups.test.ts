import { describe, expect, it } from "vitest";
import { marketPriceRanges, packSizeFromName, stockGroupFor } from "../packages/shared-types/src";

// Stock groups and pack sizes for picking stock by category (docs/commerce/stock-sources.md).
describe("stock groups", () => {
  it("reads a group from English or Swahili words, then the dataset department", () => {
    expect(stockGroupFor("Sukari 2kg")).toBe("food");
    expect(stockGroupFor("Cooking oil 5L")).toBe("food");
    expect(stockGroupFor("Hair oil 100ml")).toBe("personal");
    expect(stockGroupFor("Sabuni ya kufulia")).toBe("cleaning");
    expect(stockGroupFor("Colgate toothpaste")).toBe("personal");
    expect(stockGroupFor("Energizer betri AA")).toBe("electrical");
    expect(stockGroupFor("Plastic bucket 10L")).toBe("general");
    expect(stockGroupFor("Plastic bucket 10L", "household_and_cleaning")).toBe("cleaning");
    // Whole words only: "salty" is not "salt", "boiled" is not "oil".
    expect(stockGroupFor("Boiled sweets jar")).toBe("food");
    expect(stockGroupFor("Toiled mat")).toBe("general");
  });

  it("reads pack sizes from names", () => {
    expect(packSizeFromName("Family biscuits 72 ×4")).toBe("72×4");
    expect(packSizeFromName("Unga 2 Kg")).toBe("2 kg");
    expect(packSizeFromName("Maziwa 500ml")).toBe("500 ml");
    expect(packSizeFromName("Cooking oil 5L")).toBe("5 L");
    expect(packSizeFromName("Chumvi 1,5 kilo")).toBe("1.5 kg");
    expect(packSizeFromName("Max guard toothpaste")).toBeNull();
  });
});

describe("marketPriceRanges", () => {
  it("gives the middle half of prices once three different shops price an item", () => {
    const ranges = marketPriceRanges([
      { itemId: "unga", businessId: "a", price: 100 },
      { itemId: "unga", businessId: "b", price: 120 },
      { itemId: "unga", businessId: "c", price: 200 },
      { itemId: "sukari", businessId: "a", price: 150 },
      { itemId: "sukari", businessId: "a", price: 160 },
      { itemId: "sukari", businessId: "b", price: 170 },
      { itemId: "chai", businessId: "a", price: 0 },
      { itemId: "chai", businessId: "b", price: 50 },
      { itemId: "chai", businessId: "c", price: 60 }
    ]);
    expect(ranges.get("unga")).toEqual({ low: 110, high: 160, shops: 3 });
    // Two shops only (one priced it twice), and a zero price does not count.
    expect(ranges.has("sukari")).toBe(false);
    expect(ranges.has("chai")).toBe(false);
  });
});
