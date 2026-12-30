import type { RuntimeToolProposal } from "../contracts/runtime.js";
import { validateRuntimeToolInput } from "../validation/runtime.js";

/**
 * What an owner asks of the marketplace itself, in English or Kiswahili: which shops are there,
 * what they sell, and copying stock from a shop or from the market list (the starter dataset).
 * Whole phrases only, so a request about the owner's own shop ("show products", "which customers
 * owe me") is never taken for one about the market. Null when the message is not such a request.
 */
export type MarketplaceCommand =
  | { kind: "shops"; language: MarketplaceLanguage; search?: string; copyable?: boolean }
  | { kind: "products"; language: MarketplaceLanguage; search?: string; shop?: string }
  | {
      kind: "copy";
      language: MarketplaceLanguage;
      /** The shop named, or null for the market list. */
      shop: string | null;
      /** What to copy; empty means everything not copied yet. */
      items: string[];
      count?: number;
    };

export type MarketplaceLanguage = "en" | "sw";

/** The starter dataset's catalogue id (services/api catalogue-sharing/seed-catalogue.ts). */
export const marketListSourceId = "dataset:kenyan-commerce-v1";

const market = String.raw`(?:(?:the|grogoni|grogoni's|this|whole)\s+)*market(?:\s?place)?`;
const soko = String.raw`(?:(?:kwenye|katika|ndani\s+ya|huko|la|ya|za|wa)\s+)*soko(?:ni)?(?:\s+(?:la|ya)\s+grogoni)?`;
const inMarket = String.raw`(?:(?:in|on|from|at|across|of|inside|within)\s+${market}|${soko})`;
const show = String.raw`(?:list|show|see|view|browse|find|get|give|display|check|look\s+at|tell\s+me|search(?:\s+for)?|orodhesha|onyesha|nionyeshe|nionyesha|nipe|tafuta|niambie|angalia|taja)(?:\s+(?:me|us|for\s+me))?`;
const all = String.raw`(?:(?:all|the|some|more|other|available|every|any)\s+)*`;
const goods = String.raw`(?:products?|goods|items?|stock|inventory|things|catalogues?|catalogs?|bidhaa|vitu|mali|stoo)`;
const shops = String.raw`(?:shops|stores|sellers|vendors|merchants|maduka|wauzaji)`;
/** One shop or several, where the words around it settle that other shops are meant. */
const anyShop = String.raw`(?:shops?|stores?|sellers?|vendors?|duka|maduka|wauzaji)`;
const available = String.raw`(?:\s+(?:that\s+are\s+|are\s+)?(?:available|there|listed|sold|yaliyopo|zilizopo|zinazouzwa|zote|yote))*`;
const copyVerb = String.raw`(?:copy|import|duplicate|clone|pull|bring(?:\s+in)?|nakili|nakilisha|ingiza|leta|chukua|niletee|ninakilie)`;
const addVerb = String.raw`(?:add|get|take|use|load|stock|fill|prepopulate|ongeza|weka)`;

const pattern = (source: string) => new RegExp(`^${source}$`, "u");

const shopsPatterns = [
  pattern(`(?:${show}\\s+)?${all}${shops}${available}\\s+${inMarket}${available}`),
  pattern(`(?:${show}\\s+)?${all}market(?:\\s?place)?\\s+${shops}${available}`),
  pattern(`${show}\\s+${all}${shops}${available}`),
  pattern(
    `(?:what|which)\\s+(?:other\\s+)?${shops}\\s+(?:are|is)(?:\\s+(?:there|available|open|listed))*(?:\\s+${inMarket})?`
  ),
  pattern(
    `(?:what|which)\\s+(?:other\\s+)?${shops}\\s+(?:do\\s+you\\s+have|can\\s+i\\s+(?:see|visit))(?:\\s+${inMarket})?`
  ),
  pattern(`who\\s+(?:is|sells|is\\s+selling)\\s+${inMarket}`),
  pattern(`(?:kuna\\s+)?maduka\\s+(?:gani|mangapi)(?:\\s+(?:yapo|yako))?(?:\\s+${inMarket})?`),
  pattern(`(?:how\\s+many)\\s+${shops}\\s+are(?:\\s+there)?(?:\\s+${inMarket})?`)
];

const copyableShopsPatterns = [
  pattern(
    `(?:(?:${show}\\s+)?${all}|(?:what|which)\\s+)${shops}\\s+(?:that\\s+|which\\s+|who\\s+)?(?:share|sharing|(?:i\\s+can|can\\s+i|to)\\s+copy)(?:\\s+.*)?`
  ),
  pattern(`(?:${show}\\s+)?${all}(?:shared|shareable)\\s+(?:catalogues?|catalogs?|shops?|lists?)`),
  pattern(`${show}\\s+${all}(?:market(?:\\s?place)?\\s+)?(?:catalogues|catalogs|datasets?)`),
  pattern(`maduka\\s+(?:yanayoshiriki|ninayoweza\\s+kunakili)(?:\\s+.*)?`)
];

const allProductsPatterns = [
  pattern(`(?:${show}\\s+)?${all}${goods}${available}\\s+${inMarket}${available}`),
  pattern(`(?:${show}\\s+)?${all}market(?:\\s?place)?\\s+${goods}${available}`),
  pattern(`(?:browse|search|show(?:\\s+me)?|see|explore)\\s+${market}`),
  pattern(
    `(?:what|which)(?:\\s+${goods})?\\s*(?:is|are|'s|can\\s+i\\s+(?:buy|find|get|see)|do\\s+(?:they|people)\\s+sell)(?:\\s+(?:there|available|sold|selling|being\\s+sold))*\\s+${inMarket}`
  ),
  pattern(`(?:kuna\\s+(?:nini|bidhaa\\s+gani)|nini\\s+kipo|bidhaa\\s+gani\\s+zipo)\\s+${soko}`)
];

const productSearchPatterns = [
  pattern(`(?:search|check|look\\s+in|browse)\\s+${market}\\s+for\\s+(?<q>.+)`),
  pattern(`(?:look|search|shop)\\s+for\\s+(?<q>.+?)\\s+${inMarket}`),
  pattern(`${show}\\s+(?<q>.+?)\\s+${inMarket}`),
  pattern(
    `(?:is|are)\\s+there\\s+(?:any\\s+|some\\s+)?(?<q>.+?)(?:\\s+(?:for\\s+sale|available))?\\s+${inMarket}`
  ),
  pattern(
    `(?:how\\s+much\\s+(?:is|are|does|do)|what(?:\\s+is|'s)\\s+the\\s+price\\s+of|price\\s+of|cost\\s+of)\\s+(?<q>.+?)(?:\\s+(?:cost|costs|going\\s+for|selling\\s+for))?\\s+${inMarket}`
  ),
  pattern(`(?:tafuta|kuna|bei\\s+ya)\\s+(?<q>.+?)\\s+${soko}`),
  pattern(`(?<q>.+?)\\s+(?:ni\\s+)?(?:bei\\s+gani|pesa\\s+ngapi)\\s+${soko}`),
  pattern(
    `(?:(?:which|what)\\s+${anyShop}\\s+(?:has|have|stocks?|sells?|is\\s+selling|are\\s+selling)|who(?:\\s+else)?\\s+(?:sells?|is\\s+selling))\\s+(?<q>.+?)(?:\\s+${inMarket})?`
  ),
  pattern(
    `(?:${show}\\s+)?${all}${shops}\\s+(?:that\\s+sell|which\\s+sell|selling|with|yanayouza|wanaouza|yenye)\\s+(?<q>.+?)(?:\\s+${inMarket})?`
  ),
  pattern(`(?:nani\\s+anauza|duka\\s+gani\\s+(?:lina|linauza))\\s+(?<q>.+?)(?:\\s+${soko})?`)
];

const shopProductsPatterns = [
  pattern(
    `${show}\\s+${all}${goods}\\s+(?:from|in|at|of|sold\\s+(?:by|at))\\s+(?<shop>.+?)(?:'s)?\\s+(?:shop|store|duka)`
  ),
  pattern(
    `${show}\\s+${all}${goods}\\s+(?:from|in|at|of|sold\\s+(?:by|at))\\s+(?:the\\s+)?(?:shop|store|duka)\\s+(?:called\\s+|named\\s+)?(?<shop>.+)`
  ),
  pattern(`what\\s+does\\s+(?<shop>.+?)(?:\\s+(?:shop|store|duka))?\\s+(?:sell|have|stock)`),
  pattern(
    `(?:${show}\\s+)?bidhaa\\s+za\\s+duka\\s+(?:la\\s+|linaloitwa\\s+)?(?<shop>.+)|(?<shop2>.+?)\\s+(?:wanauza|anauza|inauza)\\s+nini`
  )
];

const toMyShop =
  /\s+(?:(?:in)?to|into|for|in|kwenye|katika|kwa|hadi)\s+(?:my|our|the\s+shop'?s|this)?\s*(?:own\s+)?(?:shop|store|inventory|stock|products?|catalogue|catalog|list|duka(?:ni)?|stoo|bidhaa)(?:\s+(?:langu|yangu|zangu|letu|yetu))?$/u;
const polite =
  /^(?:(?:hey|hi|hello|habari|sasa|ok|okay|please|kindly|tafadhali|naomba|can\s+you|could\s+you|would\s+you|will\s+you|can\s+i|could\s+i|i\s+(?:want|need|would\s+like|'?d\s+like)(?:\s+you)?\s+to|i'd\s+like\s+to|help\s+me(?:\s+to)?|let\s+me|let's|nisaidie|nataka|ningependa|unaweza)[\s,]+)+/u;
const politeEnd =
  /(?:[\s,]+(?:please|tafadhali|for\s+me|thanks|thank\s+you|asante|now|sasa|today|leo))+$/u;
/** "import products from this Excel file" is a document import, not the market. */
const notAShop =
  /\b(?:files?|excel|sheets?|spreadsheets?|csv|pdf|photos?|pictures?|images?|camera|documents?|receipts?|invoices?|risiti|picha|faili|whatsapp|sms|phone|simu|contacts?|website|link|url|google|quickbooks|suppliers?|customers?|orders?|clipboard|scan|text|notes?|book|daftari)\b|https?:|\.\w{2,4}$/u;
const mine =
  /^(?:my|our|this|that|it|them|him|her|yangu|zangu|langu|yetu|hii|here|me|us|you)\b|\b(?:langu|yangu|zangu|yetu|letu)$/u;
const kiswahili =
  /\b(?:orodhesha|onyesha|nionyesh[ae]|tafuta|niambie|angalia|nipe|taja|maduka|duka|bidhaa|soko(?:ni)?|nakili(?:sha)?|ninakilie|ingiza|leta|niletee|chukua|ongeza|kutoka|kwenye|gani|vitu|bei|nani|zote|yote|nataka|naomba|tafadhali)\b/u;

const marketListSource = new RegExp(
  `^(?:${market}|${soko}|(?:(?:the|grogoni|grogoni's)\\s+)*(?:market(?:\\s?place)?\\s+|starter\\s+|global\\s+|seed\\s+|kenyan?\\s+)*(?:data\\s?set|market\\s+list|(?:starter|global|seed|market(?:\\s?place)?)\\s+(?:list|catalogue|catalog|products?|inventory|items?))|orodha\\s+ya\\s+soko(?:ni)?|(?:grogoni(?:\\s+(?:catalogue|catalog|list))?))$`,
  "u"
);
const anyShopSource = new RegExp(
  `^(?:(?:the|a|an|any|some|all)\\s+)*(?:(?:another|other|different|nearby|market(?:\\s?place)?)\\s+)+(?:people'?s\\s+)?${anyShop}(?:\\s+${inMarket})?$|^${shops}\\s+${inMarket}$|^(?:the\\s+)?(?:shops|stores|maduka)$|^(?:ma)?duka\\s+(?:lingine|mengine)$`,
  "u"
);
const everything = pattern(
  `(?:(?:all|the|some|every|their|its|his|her|entire|whole|full|complete|of|zote|yote|new)\\s+)*(?:${goods}|everything|all|list|stock\\s+list|price\\s+list|kila\\s+kitu|orodha(?:\\s+ya\\s+bidhaa)?|zote|vyote)(?:\\s+(?:list|zote|yote|vyote))?`
);

export function parseMarketplaceCommand(message: string): MarketplaceCommand | null {
  if (message.length > 300 || /[\n\r]/u.test(message.trim())) return null;
  const text = normalize(message);
  if (text === "" || text.startsWith("/") || text.startsWith("#")) return null;
  const language: MarketplaceLanguage = kiswahili.test(text) ? "sw" : "en";

  const copy = parseCopy(text);
  if (copy !== null) return { ...copy, language } as MarketplaceCommand;
  if (copyableShopsPatterns.some((rule) => rule.test(text)))
    return { kind: "shops", copyable: true, language };
  if (shopsPatterns.some((rule) => rule.test(text))) return { kind: "shops", language };
  if (allProductsPatterns.some((rule) => rule.test(text))) return { kind: "products", language };
  for (const rule of productSearchPatterns) {
    const query = clean(rule.exec(text)?.groups?.q);
    if (query === null) continue;
    // "Find my products in the market", "who sells most in the market" are not a search for goods.
    if (/^(?:my|our|the\s+most|most|best|more|less|what|which|well|better)\b/u.test(query))
      return null;
    if (everything.test(query)) return { kind: "products", language };
    return { kind: "products", language, search: query };
  }
  for (const rule of shopProductsPatterns) {
    const groups = rule.exec(text)?.groups;
    const shop = shopName(groups?.shop ?? groups?.shop2);
    if (shop !== null) return { kind: "products", language, shop };
  }
  return null;
}

function parseCopy(
  text: string
):
  | { kind: "copy"; shop: string | null; items: string[]; count?: number }
  | { kind: "shops"; copyable: true }
  | null {
  const command = new RegExp(`^(?<verb>${copyVerb}|${addVerb})\\s+(?<rest>.+)$`, "u").exec(text);
  if (command?.groups === undefined) return null;
  // "Copy" and its synonyms need only a source; "add" must also name the market or a shop.
  const strict = new RegExp(`^${addVerb}$`, "u").test(command.groups.verb ?? "");
  const rest = (command.groups.rest ?? "").replace(toMyShop, "").trim();
  const split =
    /^(?<items>.+?)\s+(?:from|out\s+of|off|kutoka(?:\s+(?:kwa|kwenye|katika))?|toka(?:\s+kwa)?)\s+(?<source>.+)$/u.exec(
      rest
    ) ??
      /^(?<items>bidhaa|vitu|orodha(?:\s+ya\s+bidhaa)?|stoo)\s+(?:za|ya)\s+(?<source>.+)$/u.exec(
        rest
      ) ??
      /^(?<source>.+?)(?:'s|s')\s+(?<items>products?|goods|items|stock(?:\s+list)?|inventory|catalogue|catalog|list|price\s+list|everything)$/u.exec(
        rest
      ) ?? { groups: { items: "everything", source: rest } };
  const { items = "", source: rawSource = "" } = split.groups ?? {};
  const named = split.groups?.items !== "everything" || rest.includes(" from ");
  const source = rawSource.replace(toMyShop, "").trim();
  if (source === "" || mine.test(source)) return null;
  if (marketListSource.test(source)) {
    // "import the market" alone is too vague unless it names the list itself.
    return { kind: "copy", shop: null, ...parseItems(items) };
  }
  const owner = source.replace(
    /(?:'s)?\s+(?:catalogue|catalog|inventory|products?|stock(?:\s+list)?|list)$/u,
    ""
  );
  if (anyShopSource.test(source) || anyShopSource.test(owner))
    return { kind: "shops", copyable: true };
  if (!named || notAShop.test(source)) return null;
  const saysShop = /\b(?:shop|store|duka|catalogue|catalog)\b/u.test(source);
  if ((strict || /^(?:bring|leta|niletee|chukua|import|ingiza)/u.test(text)) && !saysShop)
    return null;
  const shop = shopName(source);
  return shop === null ? null : { kind: "copy", shop, ...parseItems(items) };
}

function parseItems(raw: string): { items: string[]; count?: number } {
  let text = raw.trim();
  let count: number | undefined;
  const counted =
    /^(?:the\s+)?(?:first\s+|top\s+)?(\d{1,3})\s+(products?|items?|goods|things|bidhaa|vitu)$/u.exec(
      text
    ) ?? /^(?:bidhaa|vitu)\s+(\d{1,3})$/u.exec(text);
  if (counted?.[1] !== undefined) {
    count = Math.max(1, Math.min(50, Number(counted[1])));
    text = "products";
  }
  if (text === "" || everything.test(text)) return { items: [], ...(count ? { count } : {}) };
  const items = text
    .split(/\s*(?:,|&|\band\b|\bna\b|\bplus\b)\s*/u)
    .map((item) =>
      item
        .replace(/^(?:(?:all|the|some|their|its|a|an|zote|bidhaa\s+za)\s+)+/u, "")
        .replace(/\s+(?:products?|items?|goods|zote|yote|bidhaa)$/u, "")
        .trim()
    )
    // "Stock my shop from Kwa Mama" names no goods: "my shop" is where they go.
    .filter((item) => item !== "" && !everything.test(item) && !mine.test(item))
    .slice(0, 12);
  return { items };
}

function shopName(raw: string | undefined): string | null {
  const name = (raw ?? "")
    .replace(new RegExp(`\\s+${inMarket}$`, "u"), "")
    .replace(
      /^(?:the\s+)?(?:(?:shop|store)\s+(?:called\s+|named\s+)?|duka\s+(?:la|linaloitwa|called|named)\s+)/u,
      ""
    )
    .replace(/^the\s+/u, "")
    .replace(/(?:'s)?\s+(?:catalogue|catalog|inventory|products?|stock(?:\s+list)?|list)$/u, "")
    .replace(/(?:'s)?\s+(?:shop|store|duka)$/u, "")
    .replace(/'s$/u, "")
    .trim();
  if (name.length < 2 || name.length > 80 || mine.test(name) || notAShop.test(name)) return null;
  if (/^(?:it|they|he|she|everyone|anyone|the|a|market(?:\s?place)?|who)$/u.test(name)) return null;
  return name;
}

function clean(raw: string | undefined): string | null {
  const text = (raw ?? "")
    .replace(/^(?:(?:the|some|any|a|an|for|me|us)\s+)+/u, "")
    .replace(/\s+(?:prices?|products?|for\s+sale|available)$/u, "")
    .trim();
  return text === "" || text.length > 80 ? null : text;
}

function normalize(message: string): string {
  const text = message
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`]/gu, "'")
    .replace(/["\u201c\u201d]/gu, "")
    .replace(/[?!]+/gu, " ")
    .replace(/[.,;:]+(?=\s|$)/gu, (mark) => (mark.startsWith(",") ? "," : " "))
    .replace(/\s+/gu, " ")
    .trim();
  return text.replace(polite, "").replace(politeEnd, "").trim();
}

/** The marketplace request as the runtime tool call that answers it. */
export function createMarketplaceProposal(message: string): RuntimeToolProposal | null {
  const command = parseMarketplaceCommand(message);
  if (command === null) return null;
  const language = command.language === "sw" ? { language: "sw" } : {};
  const proposal = (
    toolName:
      | "catalogue.marketplace.search"
      | "catalogue.marketplace.products"
      | "catalogue.marketplace.import",
    input: Record<string, unknown>,
    reason: string
  ): RuntimeToolProposal => ({
    toolName,
    input: { ...input, ...language },
    reason,
    validation: validateRuntimeToolInput(toolName, input)
  });
  if (command.kind === "shops")
    return proposal(
      "catalogue.marketplace.search",
      {
        ...(command.search === undefined ? {} : { search: command.search }),
        ...(command.copyable ? { copyableOnly: true } : {})
      },
      "List the shops in the marketplace."
    );
  if (command.kind === "products")
    return proposal(
      "catalogue.marketplace.products",
      {
        ...(command.shop === undefined ? {} : { shop: command.shop }),
        ...(command.search === undefined ? {} : { search: command.search }),
        limit: 10
      },
      "List products in the marketplace."
    );
  return proposal(
    "catalogue.marketplace.import",
    {
      ...(command.shop === null
        ? { sourceBusinessId: marketListSourceId }
        : { shop: command.shop }),
      ...(command.items.length === 0 ? {} : { items: command.items }),
      ...(command.count === undefined ? {} : { count: command.count })
    },
    "Copy products from the marketplace."
  );
}
