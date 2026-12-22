import type { ProductFieldDefinition, ProductSummary } from "@grogoni/shared-types";

/**
 * Shelves in the 3D market (docs/frontend/market.md, "Shelves"). The market never sorts a shop's
 * goods itself: a shopkeeper who wants shelves adds a product field named for them in their
 * catalogue ("Shelf", "Rafu", "Section"...) and fills it in. Its value is the shelf a good sits
 * on; goods without one go on the shop's general shelves.
 */
const shelfLabels = new Set([
  "shelf",
  "shelves",
  "rafu",
  "section",
  "sections",
  "sehemu",
  "aisle",
  "category",
  "categories",
  "kategoria",
  "department",
  "group"
]);

export const shelfNameLimit = 34;

export function shelfFieldId(fields: readonly ProductFieldDefinition[] | undefined): string | null {
  const field = (fields ?? []).find((candidate) =>
    shelfLabels.has(candidate.label.trim().toLowerCase())
  );
  return field?.id ?? null;
}

export function productShelf(product: ProductSummary, fieldId: string | null): string | null {
  if (fieldId === null) return null;
  const value = (product.fieldValues?.[fieldId] ?? "").replace(/\s+/gu, " ").trim();
  return value ? value.slice(0, shelfNameLimit) : null;
}
