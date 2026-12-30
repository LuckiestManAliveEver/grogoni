import type { ProductSummary, ShareableCatalogueProductSummary } from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2-error.js";
import { isSystemShopBusinessId, systemShop } from "../system-shop/catalogue.js";
import type { MarketDirectoryShop } from "./market-directory.js";
import { seedCatalogueSourceId } from "./seed-catalogue.js";
import { sameProductName, type CatalogueSharingDomain } from "./store.js";

/**
 * The seller's assistant in the marketplace (`catalogue.marketplace.*`): which shops are there,
 * what they sell, and copying stock. Every rule about who may see or copy what stays in
 * CatalogueSharingDomain; this turns names said by a person into the exact records it takes.
 */
export interface MarketAssistantScope {
  sessionId: string | null;
  viewerBusinessId: string;
  now?: Date;
}

export interface MarketShopResult {
  /** The source for catalogue.marketplace.products and .import. */
  businessId: string;
  businessName: string;
  grogoniId: string;
  productCount: number;
  canCopy: boolean;
  sourceKind?: "seed";
}

export interface MarketProductResult {
  id: string;
  name: string;
  unit: string;
  sellingPrice: number | null;
  shopName: string;
  sourceBusinessId: string;
  canCopy: boolean;
}

/** The exact copy an owner is asked to confirm. */
export interface PreparedMarketCopy {
  sourceBusinessId: string;
  sourceName: string;
  productIds: string[];
  productNames: string[];
  /** Matching products left out because this copy is full; saying it again copies them. */
  remaining: number;
}

const marketListName = "the market list";
const maximumCopies = 50;
const quote = (names: readonly string[]) => names.map((name) => `"${name}"`).join(", ");

export class MarketAssistant {
  constructor(
    private readonly sharing: CatalogueSharingDomain,
    private readonly ownProducts: (businessId: string) => ProductSummary[]
  ) {}

  async shops(
    input: MarketAssistantScope & { search?: string; copyableOnly?: boolean }
  ): Promise<MarketShopResult[]> {
    // Sources whose list can be copied come from the same listing the app's copy screen uses.
    const sources = await this.sharing.listShareableCatalogues({ ...input, limit: 50 });
    const copyable = sources.map((source): MarketShopResult => ({
      businessId: source.businessId,
      businessName: source.businessName,
      grogoniId: source.grogoniId,
      productCount: source.productCount,
      canCopy: true,
      ...(source.sourceKind === undefined ? {} : { sourceKind: source.sourceKind })
    }));
    if (input.copyableOnly) return copyable;
    const known = new Set(copyable.map((source) => source.businessId));
    const open = await this.sharing.listMarketShops(input);
    return [
      ...copyable,
      ...open
        .filter((shop) => !known.has(shop.id))
        .map((shop) => ({
          businessId: shop.id,
          businessName: shop.name,
          grogoniId: shop.grogoniId,
          productCount: shop.productCount,
          canCopy: shop.shareable
        }))
    ];
  }

  async products(
    input: MarketAssistantScope & {
      sourceBusinessId?: string;
      shop?: string;
      search?: string;
      offset?: number;
      limit?: number;
    }
  ): Promise<MarketProductResult[]> {
    const { sessionId, viewerBusinessId, now } = input;
    const scope = { sessionId, viewerBusinessId, ...(now === undefined ? {} : { now }) };
    const page = {
      ...(input.search === undefined ? {} : { search: input.search }),
      offset: input.offset ?? 0,
      limit: input.limit ?? 50
    };
    const source = await this.source(scope, input);
    if (source !== null && (source.id === seedCatalogueSourceId || isSystemShop(source.id)))
      return this.listed(scope, source, page);
    const goods = (
      await this.sharing.listMarketProducts({
        ...scope,
        ...page,
        ...(source === null ? {} : { shopId: source.id })
      })
    ).map(({ product, shop }) => ({
      id: product.id,
      name: product.name,
      unit: product.unit,
      sellingPrice: product.sellingPrice,
      shopName: shop.name,
      sourceBusinessId: shop.id,
      canCopy: shop.shareable
    }));
    // Room left on the page is filled from the market list, which every shop may copy.
    if (source !== null || goods.length >= page.limit || page.offset > 0) return goods;
    return [
      ...goods,
      ...(await this.listed(
        scope,
        { id: seedCatalogueSourceId, name: marketListName },
        { ...page, limit: page.limit - goods.length }
      ))
    ];
  }

  /** The same question with its shop resolved to an ID, or says why it cannot (Cp2Error). */
  async prepareProducts(
    input: MarketAssistantScope & { sourceBusinessId?: string; shop?: string },
    values: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const source = await this.source(input, input);
    if (source === null) return values;
    const resolved: Record<string, unknown> = { ...values, sourceBusinessId: source.id };
    delete resolved.shop;
    return resolved;
  }

  /** Resolves a source and what to copy to exact IDs, or says why it cannot (Cp2Error). */
  async prepareCopy(
    input: MarketAssistantScope & {
      sourceBusinessId?: string;
      shop?: string;
      productIds?: string[];
      items?: string[];
      count?: number;
    }
  ): Promise<PreparedMarketCopy> {
    const { sessionId, viewerBusinessId, now } = input;
    const scope = { sessionId, viewerBusinessId, ...(now === undefined ? {} : { now }) };
    const source = await this.source(scope, input);
    if (source === null)
      throw new Cp2Error(400, "catalogue_source_required", "Which shop should I copy from?");
    if (!source.shareable)
      throw new Cp2Error(
        409,
        "shareable_catalogue_not_found",
        `${source.name} does not share its stock list yet, so I cannot copy from it. ` +
          `You can ask them to share it (Add stock, then Another shop), or copy from ${marketListName}: ` +
          `say "copy sugar from the market list".`
      );
    const { name } = source;
    const catalogue = await this.sharing.listCatalogueProducts({
      ...scope,
      sourceBusinessId: source.id
    });
    let wanted = catalogue;
    if (input.productIds !== undefined) {
      const byId = new Map(catalogue.map((product) => [product.id, product]));
      wanted = input.productIds.map((id) => {
        const product = byId.get(id);
        if (product === undefined)
          throw new Cp2Error(
            404,
            "product_not_found",
            `One of those products is not in ${name}. Search it again and choose from the results.`
          );
        return product;
      });
    } else if (input.items !== undefined) {
      const found = input.items.map((item) => matching(catalogue, item));
      const missing = input.items.filter((_item, index) => found[index]!.length === 0);
      if (missing.length === input.items.length)
        throw new Cp2Error(
          404,
          "product_not_found",
          `I found nothing called ${quote(missing)} in ${name}.`
        );
      // One item of each kind first, so "sugar and rice" never fills up on sugar alone.
      const seen = new Set<ShareableCatalogueProductSummary>();
      for (let index = 0; index < Math.max(...found.map((list) => list.length)); index += 1)
        for (const list of found) if (list[index] !== undefined) seen.add(list[index]!);
      wanted = [...seen];
    }
    const own = this.ownProducts(viewerBusinessId);
    const ownNames = new Set(own.map((product) => sameProductName(product.name)));
    const ownSeeds = new Set(
      own.flatMap((product) => product.catalogueSource?.sourceProductId ?? [])
    );
    // An exact choice of IDs is kept as made; the copy itself never adds one twice.
    const missing =
      input.productIds !== undefined
        ? wanted
        : wanted.filter((product) => {
            const productName = sameProductName(product.name);
            if (ownNames.has(productName) || ownSeeds.has(product.id)) return false;
            // The market list holds some names twice; one of each is enough.
            ownNames.add(productName);
            return true;
          });
    if (missing.length === 0)
      throw new Cp2Error(
        409,
        "catalogue_already_copied",
        wanted.length === 0
          ? `${sentence(name)} has no products to copy yet.`
          : `Your shop already has everything I found in ${name}.`
      );
    const chosen = missing.slice(0, Math.min(maximumCopies, input.count ?? maximumCopies));
    return {
      sourceBusinessId: source.id,
      sourceName: name,
      productIds: chosen.map((product) => product.id),
      productNames: chosen.map((product) => product.name),
      remaining: missing.length - chosen.length
    };
  }

  private async listed(
    scope: MarketAssistantScope,
    source: { id: string; name: string },
    page: { search?: string; offset: number; limit: number }
  ): Promise<MarketProductResult[]> {
    const products = await this.sharing.listCatalogueProducts({
      ...scope,
      ...page,
      sourceBusinessId: source.id
    });
    return products.map((product) => ({
      id: product.id,
      name: product.name,
      unit: product.unit,
      sellingPrice: product.sellingPrice,
      shopName: source.name,
      sourceBusinessId: source.id,
      canCopy: true
    }));
  }

  /** The source an ID or a shop's name means; null when neither was given. */
  private async source(
    scope: MarketAssistantScope,
    input: { sourceBusinessId?: string; shop?: string }
  ): Promise<{ id: string; name: string; shareable: boolean } | null> {
    const id = input.sourceBusinessId?.trim();
    if (id === seedCatalogueSourceId) return { id, name: marketListName, shareable: true };
    if (id !== undefined && isSystemShop(id)) return { id, name: systemShop.name, shareable: true };
    const wanted = id ?? input.shop?.trim();
    if (wanted === undefined || wanted === "") return null;
    if (id !== undefined) {
      const [known] = await this.sharing.listMarketShops({ ...marketScope(scope), shopId: id });
      if (known !== undefined)
        return { id: known.id, name: known.name, shareable: known.shareable };
    }
    // A model sometimes gives a shop's name as its ID.
    const key = shopKey(wanted);
    if ([systemShop.name, systemShop.grogoniId].some((value) => shopKey(value) === key))
      return { id: systemShop.businessId, name: systemShop.name, shareable: true };
    const shops = await this.sharing.listMarketShops({ ...marketScope(scope), ...searchFor(key) });
    const exact = shops.filter(
      (shop) => shopKey(shop.name) === key || shopKey(shop.grogoniId) === key
    );
    const close = shops.filter((shop) => shopKey(shop.name).includes(key));
    const matches: MarketDirectoryShop[] = exact.length > 0 ? exact : close;
    if (matches.length === 0)
      throw new Cp2Error(
        404,
        "catalogue_shop_not_found",
        `I found no shop called "${wanted}" in the marketplace. Say "list shops in the marketplace" to see them.`
      );
    if (matches.length > 1)
      throw new Cp2Error(
        409,
        "catalogue_shop_ambiguous",
        `More than one shop has that name: ${matches
          .slice(0, 5)
          .map((shop) => `${shop.name} (${shop.grogoniId})`)
          .join(", ")}. Ask again with the name in brackets.`
      );
    const shop = matches[0]!;
    return { id: shop.id, name: shop.name, shareable: shop.shareable };
  }
}

const marketScope = ({ sessionId, viewerBusinessId, now }: MarketAssistantScope) => ({
  sessionId,
  viewerBusinessId,
  ...(now === undefined ? {} : { now })
});
const isSystemShop = (id: string) => isSystemShopBusinessId(id);
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A shop's name as said aloud: "Kwa Mama's", "kwa-mama" and "KWA MAMA" are one name. */
function shopKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/^grogoni\.|@grogoni\.com$/gu, "")
    .replace(/['\u2019]s\b/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The directory search that cannot miss the shop: its longest word, matched anywhere. */
function searchFor(key: string): { search?: string } {
  const longest = key.split(" ").sort((left, right) => right.length - left.length)[0];
  return longest ? { search: longest } : {};
}

/** Products an item name means: every word of it, in any order, at the start of a word. */
function matching(
  catalogue: ShareableCatalogueProductSummary[],
  item: string
): ShareableCatalogueProductSummary[] {
  const words = shopKey(item).split(" ").filter(Boolean);
  const holds = (name: string, word: string): boolean =>
    name.includes(` ${word}`) ||
    (word.length > 3 && word.endsWith("s") && holds(name, word.slice(0, -1)));
  return words.length === 0
    ? []
    : catalogue.filter((product) => {
        const name = ` ${shopKey(product.name)}`;
        return words.every((word) => holds(name, word));
      });
}
