import type { ProductSummary } from "@grogoni/shared-types";

import { formatMoney } from "./formatters";
import { inboxIntent } from "./inbox-priority";

/**
 * The helper's draft for a customer's message (seller canvas screens 3 and 4,
 * docs/frontend/frontend.md "Helper drafts"): an order card matched against this shop's own
 * catalogue and a reply in the customer's language, both for the owner to change and send. Pure
 * and on the device: nothing is sent or ordered until the owner taps.
 */
export interface SuggestedLine {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number | null;
  inStock: number;
}

export interface OrderSuggestion {
  lines: SuggestedLine[];
  /** Lines whose product is short or out of stock. */
  short: SuggestedLine[];
  /** Order total, or null when a line has no price. */
  total: number | null;
  reply: string;
  kind: "order" | "price";
}

const numberWords: Record<string, number> = {
  moja: 1,
  mbili: 2,
  tatu: 3,
  nne: 4,
  tano: 5,
  sita: 6,
  saba: 7,
  nane: 8,
  tisa: 9,
  kumi: 10,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  ten: 10,
  dozen: 12
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

/** Words a product answers to: its name's main words and the seller's aliases. */
function productKeys(product: { name: string; aliases?: readonly string[] | null }): string[] {
  const words = normalize(product.name)
    .split(" ")
    .filter((word) => word.length >= 3 && !/^\d/u.test(word));
  return [...words, ...(product.aliases ?? []).map(normalize)].filter(Boolean);
}

/** The chunk's quantity: a number (digits or a word) next to the product, else 1. */
function quantityIn(chunk: string): number {
  const digits = /(\d+(?:[.,]\d+)?)/u.exec(chunk);
  if (digits) return Math.max(1, Math.round(Number(digits[1]!.replace(",", "."))));
  for (const word of chunk.split(" ")) if (numberWords[word]) return numberWords[word]!;
  return 1;
}

const swahiliWords =
  /\b(nataka|nipe|niletee|bei|ngapi|sukari|unga|mafuta|na|ya|kwa|tafadhali|habari|sawa|asante|leo|kesho|nini|gani|kilo)\b/iu;

/** The customer's language, for the reply: Swahili when their message reads as Swahili. */
export function messageLanguage(text: string): "sw" | "en" {
  return swahiliWords.test(text) ? "sw" : "en";
}

export function suggestOrder(
  text: string,
  products: readonly ProductSummary[],
  language: "sw" | "en"
): OrderSuggestion | null {
  const intent = inboxIntent(text);
  if (intent !== "order" && intent !== "question") return null;
  const chunks = text
    .split(/[,;\n]|\.\s|\?/u)
    .flatMap((part) => normalize(part).split(/\s+(?:pamoja na|na|and|plus)\s+/u))
    .map((part) => part.trim())
    .filter(Boolean);
  const lines: SuggestedLine[] = [];
  for (const chunk of chunks) {
    let best: { product: ProductSummary; score: number } | null = null;
    for (const product of products) {
      const score = productKeys(product).filter((key) =>
        key.includes(" ") ? chunk.includes(key) : chunk.split(" ").includes(key)
      ).length;
      if (score > 0 && (best === null || score > best.score)) best = { product, score };
    }
    if (best === null || lines.some((line) => line.productId === best.product.id)) continue;
    lines.push({
      productId: best.product.id,
      productName: best.product.name,
      unit: best.product.unit,
      quantity: intent === "question" ? 1 : quantityIn(chunk),
      unitPrice: best.product.sellingPrice,
      inStock: best.product.quantity
    });
  }
  if (lines.length === 0) return null;
  const short = lines.filter((line) => line.inStock < line.quantity);
  const priced = lines.every((line) => line.unitPrice !== null);
  const total = priced
    ? lines.reduce((sum, line) => sum + line.quantity * (line.unitPrice ?? 0), 0)
    : null;
  const kind = intent === "question" ? "price" : "order";
  return { lines, short, total, reply: draftReply(kind, lines, short, total, language), kind };
}

function draftReply(
  kind: "order" | "price",
  lines: SuggestedLine[],
  short: SuggestedLine[],
  total: number | null,
  language: "sw" | "en"
): string {
  const sw = language === "sw";
  const price = (line: SuggestedLine) =>
    line.unitPrice === null ? (sw ? "bei bado" : "price to confirm") : formatMoney(line.unitPrice);
  const shortText = short
    .map((line) =>
      line.inStock <= 0
        ? sw
          ? `${line.productName} imeisha leo.`
          : `${line.productName} is out of stock today.`
        : sw
          ? `${line.productName}: zimebaki ${line.inStock} tu.`
          : `${line.productName}: only ${line.inStock} left.`
    )
    .join(" ");
  if (kind === "price") {
    const prices = lines.map((line) =>
      sw
        ? `Bei ya ${line.productName} ni ${price(line)}.`
        : `${line.productName} is ${price(line)}.`
    );
    return [...prices, shortText, sw ? "Nikuwekee ngapi?" : "How many shall I set aside?"]
      .filter(Boolean)
      .join(" ");
  }
  const available = lines.filter((line) => line.inStock >= line.quantity);
  const list = available.map((line) => `${line.productName} × ${line.quantity}`).join(", ");
  const sum =
    total === null ? "" : sw ? `Jumla ${formatMoney(total)}.` : `Total ${formatMoney(total)}.`;
  return [
    available.length > 0 ? (sw ? `Sawa! ${list}.` : `Sure! ${list}.`) : "",
    short.length === 0 ? sum : "",
    shortText,
    sw ? "Nikuletee lini?" : "When should we deliver?"
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Something else this shop sells in place of a product it has run out of (customer canvas screen
 * 3): an available product that shares the most name words (another unga for an unga), the
 * closest price breaking ties. The buyer chooses; nothing is swapped on its own.
 */
export function substituteFor<T extends Pick<ProductSummary, "id" | "name" | "sellingPrice">>(
  product: T,
  candidates: readonly (T & { available: boolean })[]
): T | null {
  const keys = new Set(productKeys(product));
  let best: { candidate: T; score: number; gap: number } | null = null;
  for (const candidate of candidates) {
    if (candidate.id === product.id || !candidate.available) continue;
    const score = productKeys(candidate).filter((key) => keys.has(key)).length;
    if (score === 0) continue;
    const gap = Math.abs((candidate.sellingPrice ?? 0) - (product.sellingPrice ?? 0));
    if (best === null || score > best.score || (score === best.score && gap < best.gap))
      best = { candidate, score, gap };
  }
  return best?.candidate ?? null;
}
