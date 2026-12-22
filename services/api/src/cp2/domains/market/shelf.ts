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

/**
 * The shelves in the shop's own order: the shelf field's options, when the shop set them (the
 * market's "Rafu zangu"). Shoppers walk them in this order; shelves named only on goods follow.
 */
export function shelfOrder(fields: readonly ProductFieldDefinition[] | undefined): string[] {
  const id = shelfFieldId(fields);
  const field = (fields ?? []).find((candidate) => candidate.id === id);
  return (field?.options ?? [])
    .map((option) => option.replace(/\s+/gu, " ").trim().slice(0, shelfNameLimit))
    .filter((option) => option.length > 0);
}

export function productShelf(product: ProductSummary, fieldId: string | null): string | null {
  if (fieldId === null) return null;
  const value = (product.fieldValues?.[fieldId] ?? "").replace(/\s+/gu, " ").trim();
  return value ? value.slice(0, shelfNameLimit) : null;
}
