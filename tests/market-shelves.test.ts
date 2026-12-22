import { describe, expect, it } from "vitest";

import type { ProductSummary } from "@grogoni/shared-types";
import { buildApi } from "../services/api/src/app";
import {
  productShelf,
  shelfFieldId,
  shelfNameLimit
} from "../services/api/src/cp2/domains/market/shelf";
import { createCp2Store } from "../services/api/src/cp2/store";

// Shelves in the 3D market (docs/frontend/market.md, "Shelves"): the market never sorts goods; a
// shopkeeper who wants shelves fills in their own "Shelf" product field, and the public storefront
// carries that value.
const field = (id: string, label: string) => ({
  id,
  label,
  inputType: "text" as const,
  required: false
});

describe("a shop's own shelves", () => {
  it("finds the shopkeeper's shelf field by its name, in English or Swahili", () => {
    expect(shelfFieldId([field("f1", "Colour"), field("f2", " Shelf ")])).toBe("f2");
    expect(shelfFieldId([field("f3", "Rafu")])).toBe("f3");
    expect(shelfFieldId([field("f4", "Section")])).toBe("f4");
    expect(shelfFieldId([field("f5", "Colour")])).toBeNull();
    expect(shelfFieldId(undefined)).toBeNull();
  });

  it("reads a product's shelf, tidied and short enough for a sign", () => {
    const product = { fieldValues: { f2: "  Sukari   na unga " } } as unknown as ProductSummary;
    expect(productShelf(product, "f2")).toBe("Sukari na unga");
    expect(productShelf(product, null)).toBeNull();
    expect(
      productShelf({ fieldValues: { f2: " " } } as unknown as ProductSummary, "f2")
    ).toBeNull();
    const long = { fieldValues: { f2: "x".repeat(80) } } as unknown as ProductSummary;
    expect(productShelf(long, "f2")).toHaveLength(shelfNameLimit);
  });

  it("puts each good's shelf on the public storefront, and nothing when there is none", async () => {
    const store = createCp2Store();
    store.provisionSystemShop();
    const app = buildApi({ cp2: { store } });
    const list = async () =>
      (await app.inject({ method: "GET", url: "/public/storefronts?limit=50" })).json<{
        storefronts: Array<{
          businessName: string;
          products: Array<{ name: string; shelf: unknown }>;
        }>;
      }>().storefronts;

    const before = await list();
    const shop = before.find((candidate) => candidate.products.length > 0)!;
    expect(shop.products.every((product) => product.shelf === null)).toBe(true);

    // The shopkeeper adds a "Shelf" field and fills it in for one good (as the catalogue card does).
    const sales = (
      store as unknown as {
        salesDomain: {
          productFieldSchemasMap: Map<string, unknown>;
          productsMap: Map<string, ProductSummary>;
        };
      }
    ).salesDomain;
    const target = [...sales.productsMap.values()].find((p) => p.name === shop.products[0]!.name)!;
    sales.productFieldSchemasMap.set(target.businessId, {
      businessId: target.businessId,
      fields: [field("shelf-field", "Shelf")],
      updatedAt: new Date().toISOString()
    });
    sales.productsMap.set(target.id, { ...target, fieldValues: { "shelf-field": "Breakfast" } });

    const after = (await list()).find((candidate) => candidate.businessName === shop.businessName)!;
    expect(after.products.find((product) => product.name === target.name)?.shelf).toBe("Breakfast");
    expect(after.products.filter((product) => product.shelf === "Breakfast")).toHaveLength(1);
  });
});
