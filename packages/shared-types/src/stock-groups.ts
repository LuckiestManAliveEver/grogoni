/**
 * Stock groups and pack sizes for picking stock by category (docs/commerce/stock-sources.md).
 * Products carry no category of their own, so a group is read from the product's name in English
 * or Swahili, then from the starter dataset's department, else "general". It only helps an owner
 * pick many items at once; nothing is stored.
 */

export type StockGroup = "food" | "cleaning" | "personal" | "electrical" | "general";

export const stockGroups: readonly StockGroup[] = [
  "food",
  "cleaning",
  "personal",
  "electrical",
  "general"
];

const groupWords: Record<Exclude<StockGroup, "general">, readonly string[]> = {
  food: [
    "sugar",
    "sukari",
    "flour",
    "unga",
    "rice",
    "mchele",
    "oil",
    "mafuta ya kupikia",
    "cooking",
    "milk",
    "maziwa",
    "tea",
    "chai",
    "majani",
    "coffee",
    "kahawa",
    "bread",
    "mkate",
    "beans",
    "maharagwe",
    "salt",
    "chumvi",
    "soda",
    "juice",
    "water",
    "maji",
    "biscuit",
    "biskuti",
    "sweets",
    "pipi",
    "spaghetti",
    "pasta",
    "noodles",
    "maize",
    "mahindi",
    "wheat",
    "ngano",
    "blue band",
    "margarine",
    "jam",
    "eggs",
    "mayai",
    "yoghurt",
    "drink",
    "cocoa",
    "ugali",
    "fish",
    "samaki",
    "tilapia",
    "meat",
    "nyama",
    "chicken",
    "kuku",
    "dengu",
    "ndengu",
    "lentils",
    "sardines",
    "omena",
    "tomato",
    "nyanya",
    "spice",
    "royco"
  ],
  cleaning: [
    "soap",
    "sabuni",
    "detergent",
    "omo",
    "jik",
    "bleach",
    "msafi",
    "toilet cleaner",
    "harpic",
    "dishwash",
    "washing",
    "fabric",
    "steel wool",
    "scourer",
    "broom",
    "ufagio",
    "mop",
    "dettol",
    "disinfectant",
    "air freshener",
    "tissue",
    "serviette",
    "napkin"
  ],
  personal: [
    "toothpaste",
    "dawa ya meno",
    "toothbrush",
    "mswaki",
    "lotion",
    "vaseline",
    "jelly",
    "shampoo",
    "conditioner",
    "deodorant",
    "roll on",
    "perfume",
    "sanitary",
    "pads",
    "always",
    "diaper",
    "nappy",
    "pampers",
    "razor",
    "wembe",
    "hair",
    "nywele",
    "body",
    "colgate",
    "sanitizer",
    "cotton wool"
  ],
  electrical: [
    "bulb",
    "taa",
    "battery",
    "betri",
    "torch",
    "tochi",
    "socket",
    "extension",
    "cable",
    "wire",
    "charger",
    "switch",
    "fuse",
    "lamp",
    "solar",
    "electric",
    "umeme"
  ]
};

const departmentGroups: Record<string, StockGroup> = {
  food_and_grocery: "food",
  household_and_cleaning: "cleaning",
  personal_care: "personal",
  lighting_and_electrical: "electrical",
  general_retail: "general"
};

export function stockGroupFor(name: string, department?: string | null): StockGroup {
  const text = ` ${name.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ")} `;
  // Food last: "oil" or "milk" in a personal-care or cleaning name ("hair oil") is not food.
  for (const group of ["personal", "cleaning", "electrical", "food"] as const)
    if (groupWords[group].some((word) => text.includes(` ${word}`))) return group;
  return (department ? departmentGroups[department] : undefined) ?? "general";
}

/** A pack size read from a name: "2 kg", "500 ml", "72×4"; null when the name gives none. */
export function packSizeFromName(name: string): string | null {
  const multi = /(\d+)\s*[x×]\s*(\d+)\b/iu.exec(name);
  if (multi) return `${multi[1]}×${multi[2]}`;
  const size =
    /(\d+(?:[.,]\d+)?)\s*(kgs?|kilo|g|gm|gms|grams?|mls?|l|ltrs?|litres?|liters?)\b/iu.exec(name);
  if (size === null) return null;
  const unit = size[2]!.toLowerCase();
  const normal = /^k/u.test(unit) ? "kg" : /^g/u.test(unit) ? "g" : /^m/u.test(unit) ? "ml" : "L";
  return `${size[1]!.replace(",", ".")} ${normal}`;
}

/** What most shops charge for one market-list item: the middle half of their prices. */
export interface MarketPriceRange {
  low: number;
  high: number;
  shops: number;
}

/** A range is only shown once this many different shops price the item. */
export const marketPriceMinimumShops = 3;

/** Linear-interpolated percentile, the same rule as Postgres `percentile_cont`. */
function percentile(sorted: number[], fraction: number): number {
  const position = (sorted.length - 1) * fraction;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below]! + (sorted[above]! - sorted[below]!) * (position - below);
}

/**
 * Usual price per market-list item from the prices shops set on their copies. Keyed by the
 * market-list item id. Items priced by fewer than three shops get no range.
 */
export function marketPriceRanges(
  prices: { itemId: string; businessId: string; price: number }[]
): Map<string, MarketPriceRange> {
  const byItem = new Map<string, { prices: number[]; shops: Set<string> }>();
  for (const entry of prices) {
    if (!Number.isFinite(entry.price) || entry.price <= 0) continue;
    const item = byItem.get(entry.itemId) ?? { prices: [], shops: new Set<string>() };
    item.prices.push(entry.price);
    item.shops.add(entry.businessId);
    byItem.set(entry.itemId, item);
  }
  const ranges = new Map<string, MarketPriceRange>();
  for (const [itemId, item] of byItem) {
    if (item.shops.size < marketPriceMinimumShops) continue;
    const sorted = [...item.prices].sort((left, right) => left - right);
    ranges.set(itemId, {
      low: Math.round(percentile(sorted, 0.25)),
      high: Math.round(percentile(sorted, 0.75)),
      shops: item.shops.size
    });
  }
  return ranges;
}
