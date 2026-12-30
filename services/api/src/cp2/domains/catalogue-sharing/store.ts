/**
 * Catalogue-sharing domain slice: lets a shop owner opt their catalogue in to being browsed and
 * duplicated by other shops (the opt-in flag itself lives on the existing `shopPresences`
 * collection in store.ts - see `ShopPresenceSummary.catalogueShareable` - rather than a new
 * collection, since it is one more fact about the same "how is my shop presented to other shops"
 * entity `setShopPresence`/`getShopPresence` already own).
 *
 * This domain owns no persisted state of its own: other shops are read through the market
 * directory (market-directory.ts, which the Edge API reads in SQL); duplicating calls straight into
 * `SalesDomain.createProduct` so every product created this way gets the exact same validation,
 * normalization, eventing, and `product:write` permission check as one added by hand through
 * ProductManagementCard - deliberately not a parallel product-creation path.
 */
import type {
  BusinessSummary,
  CatalogueShareRequestResult,
  MarketPriceRange,
  ProductSummary,
  ShareableCatalogueProductSummary,
  ShareableCatalogueSummary,
  ShopPresenceSummary
} from "@grogoni/shared-types";
import {
  validateProductInput,
  type BusinessPermission,
  type ProductInput
} from "@grogoni/business-core";
import type { AuthenticatedActorView } from "@grogoni/shared-types";
import {
  grogoniIdFromCommerceAddress,
  marketPriceRanges,
  packSizeFromName,
  stockGroupFor
} from "@grogoni/shared-types";
import { assertValid, Cp2Error } from "../../cp2-error.js";
import {
  createStoreMarketDirectory,
  type MarketDirectory,
  type MarketDirectoryProduct,
  type MarketDirectoryShop
} from "./market-directory.js";
import {
  seedCatalogue,
  seedCatalogueSourceId,
  seedCatalogueSummary,
  seedCatalogueMatches
} from "./seed-catalogue.js";
import {
  isSystemShopBusinessId,
  systemShop,
  systemShopProductPlan
} from "../system-shop/catalogue.js";

export interface CatalogueSharingDomainDeps {
  requireAuthorizedSession: (
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now?: Date
  ) => AuthenticatedActorView;
  recordAuditEvent: (input: {
    type: string;
    aggregateType: string;
    aggregateId: string;
    actorId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  }) => void;
  businesses: Map<string, BusinessSummary>;
  quarantinedBusinessIds: Set<string>;
  shopPresenceForBusiness: (businessId: string) => ShopPresenceSummary;
  productsForBusiness: (businessId: string) => ProductSummary[];
  publicProductImage: (product: ProductSummary) => string | null;
  createProduct: (input: {
    sessionId: string | null;
    businessId: string;
    product: ProductInput;
    catalogueSource?: NonNullable<ProductSummary["catalogueSource"]>;
    now?: Date;
  }) => ProductSummary;
  /** Jane's Shop exists (loaded here, or known provisioned by the deployment). */
  systemShopListed?: () => boolean;
  /** Other shops, when this store holds only some of them (Edge). Default: this store's shops. */
  marketDirectory?: MarketDirectory;
  /** Every shop's products (to work out usual market prices when no faster source is given). */
  allProducts: () => Iterable<ProductSummary>;
  /** Usual prices read straight from the database (Edge loads only some shops' products). */
  marketPriceRanges?: () => Map<string, MarketPriceRange>;
  /** Tells a shop's owners something, once per sender (a repeat updates the same notice). */
  notifyBusiness: (input: {
    businessId: string;
    type: "catalogue_share_request";
    title: string;
    body: string;
    sourceId: string;
    now: Date;
  }) => void;
}

const maximumDuplicateProductsPerRequest = 50;

const seedDepartments = new Map(
  seedCatalogue.products.map((product) => [product.id, product.department])
);

/** A shop product copied from the starter dataset keeps that item's department for grouping. */
function seedDepartmentFor(product: ProductSummary): string | null {
  const source = product.catalogueSource;
  return source === undefined ? null : (seedDepartments.get(source.sourceProductId) ?? null);
}

export class CatalogueSharingDomain {
  private readonly directory: MarketDirectory;

  constructor(private readonly deps: CatalogueSharingDomainDeps) {
    this.directory = deps.marketDirectory ?? createStoreMarketDirectory(deps);
  }

  async listShareableCatalogues(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    search?: string;
    limit?: number;
    now?: Date;
  }): Promise<ShareableCatalogueSummary[]> {
    this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:read",
      input.now
    );
    const search = input.search?.trim().toLowerCase().slice(0, 120) ?? "";
    const limit = Math.min(50, Math.max(1, input.limit ?? 24));

    const shops = (
      await this.directory.shops({
        viewerBusinessId: input.viewerBusinessId,
        shareableOnly: true,
        search,
        limit
      })
    ).map(shareableCatalogueSummary);
    // Jane's Shop leads the list, then the starter dataset, then other shops.
    const janeMatches =
      this.deps.systemShopListed?.() === true &&
      input.viewerBusinessId !== systemShop.businessId &&
      (search.length === 0 ||
        [systemShop.name, systemShop.grogoniId].some((value) =>
          value.toLowerCase().includes(search)
        ) ||
        seedCatalogueMatches(search));
    return [
      ...(janeMatches ? [systemShopCatalogueSummary()] : []),
      ...(seedCatalogueMatches(search) ? [seedCatalogueSummary()] : []),
      ...shops
    ].slice(0, limit);
  }

  async listCatalogueProducts(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    sourceBusinessId: string;
    search?: string;
    offset?: number;
    limit?: number;
    now?: Date;
  }): Promise<ShareableCatalogueProductSummary[]> {
    this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:read",
      input.now
    );
    if (input.sourceBusinessId === seedCatalogueSourceId) {
      const search = input.search?.trim().toLowerCase().slice(0, 120) ?? "";
      const offset = input.offset ?? 0;
      const limit = input.limit ?? seedCatalogue.products.length;
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > 10000 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 1000
      )
        throw new Cp2Error(400, "catalogue_page_invalid", "Choose a valid catalogue page.");
      const usual = this.usualMarketPrices();
      return seedCatalogue.products
        .filter((product) =>
          [product.name, product.category ?? "", product.department].some((value) =>
            value.toLowerCase().includes(search)
          )
        )
        .slice(offset, offset + limit)
        .map((product) => ({
          id: product.id,
          name: product.name,
          unit: "unit",
          sellingPrice: null,
          image: null,
          group: stockGroupFor(product.name, product.department),
          pack: packSizeFromName(product.name),
          usualPrice: usual.get(product.id) ?? null
        }));
    }
    if (isSystemShopBusinessId(input.sourceBusinessId)) {
      this.requireSystemShopListed();
      const search = input.search?.trim().toLowerCase().slice(0, 120) ?? "";
      const offset = input.offset ?? 0;
      const plan = systemShopProductPlan();
      const limit = input.limit ?? plan.length;
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > 10000 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 1000
      )
        throw new Cp2Error(400, "catalogue_page_invalid", "Choose a valid catalogue page.");
      // Demo prices are never shown here: copies do not carry them.
      return plan
        .filter((product) =>
          [product.name, product.category ?? "", product.department].some((value) =>
            value.toLowerCase().includes(search)
          )
        )
        .slice(offset, offset + limit)
        .map((product) => ({
          id: product.id,
          name: product.name,
          unit: "unit",
          sellingPrice: null,
          image: null,
          group: stockGroupFor(product.name, product.department),
          pack: packSizeFromName(product.name)
        }));
    }
    const shop = await this.requireShareableSource(input.sourceBusinessId, input.viewerBusinessId);
    const search = input.search?.trim().toLowerCase().slice(0, 120) ?? "";
    const offset = input.offset ?? 0;
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 10000 ||
      (input.limit !== undefined &&
        (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1000))
    )
      throw new Cp2Error(400, "catalogue_page_invalid", "Choose a valid catalogue page.");
    const products = await this.directory.products({
      viewerBusinessId: input.viewerBusinessId,
      shopId: shop.id,
      shareableOnly: true,
      search,
      offset,
      limit: input.limit ?? 10_000
    });
    return products.map(({ product }) => ({
      id: product.id,
      name: product.name,
      unit: product.unit,
      sellingPrice: product.sellingPrice,
      image: this.deps.publicProductImage(product),
      group: stockGroupFor(product.name, seedDepartmentFor(product)),
      pack: packSizeFromName(product.name)
    }));
  }

  /** Shops a seller sees in the marketplace: every open shop, and any that shares its list. */
  async listMarketShops(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    /** One shop, by ID. */
    shopId?: string;
    search?: string;
    shareableOnly?: boolean;
    limit?: number;
    now?: Date;
  }): Promise<MarketDirectoryShop[]> {
    this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:read",
      input.now
    );
    return this.directory.shops({
      viewerBusinessId: input.viewerBusinessId,
      ...(input.shopId === undefined ? {} : { shopId: input.shopId }),
      shareableOnly: input.shareableOnly === true,
      search: input.search?.trim().toLowerCase().slice(0, 120) ?? "",
      inProducts: true,
      limit: input.limit ?? 50
    });
  }

  /** What is for sale in the marketplace, or in one shop, as buyers see it. */
  async listMarketProducts(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    shopId?: string;
    search?: string;
    offset?: number;
    limit?: number;
    now?: Date;
  }): Promise<MarketDirectoryProduct[]> {
    this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:read",
      input.now
    );
    return this.directory.products({
      viewerBusinessId: input.viewerBusinessId,
      ...(input.shopId === undefined ? {} : { shopId: input.shopId }),
      shareableOnly: false,
      search: input.search?.trim().toLowerCase().slice(0, 120) ?? "",
      offset: input.offset ?? 0,
      limit: input.limit ?? 50
    });
  }

  /**
   * Copies products into the viewer's shop. A product the shop already has under the same name is
   * returned as it is instead of being added twice, so copying again only adds what is missing.
   */
  async duplicateProducts(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    sourceBusinessId: string;
    productIds: string[];
    /** Copy the source shop's selling prices; false starts every copy with no price. */
    copyPrices?: boolean;
    now?: Date;
  }): Promise<ProductSummary[]> {
    const now = input.now ?? new Date();
    const session = this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:write",
      now
    );
    if (input.sourceBusinessId === seedCatalogueSourceId) {
      return this.importSeedProducts(input, session.user.id, now);
    }
    if (isSystemShopBusinessId(input.sourceBusinessId)) {
      this.requireSystemShopListed();
      if (input.viewerBusinessId === systemShop.businessId)
        throw new Cp2Error(400, "catalogue_self_duplicate", "You already own this catalogue.");
      return this.importSystemShopProducts(input, session.user.id, now);
    }
    const shop = await this.requireShareableSource(input.sourceBusinessId, input.viewerBusinessId);

    const uniqueProductIds = [...new Set(input.productIds)];
    if (
      uniqueProductIds.length === 0 ||
      uniqueProductIds.length > maximumDuplicateProductsPerRequest
    ) {
      throw new Cp2Error(
        400,
        "duplicate_product_ids_invalid",
        `Select between 1 and ${maximumDuplicateProductsPerRequest} products.`
      );
    }

    const found = new Map(
      (
        await this.directory.products({
          viewerBusinessId: input.viewerBusinessId,
          shopId: shop.id,
          shareableOnly: true,
          search: "",
          productIds: uniqueProductIds,
          offset: 0,
          limit: uniqueProductIds.length
        })
      ).map(({ product }) => [product.id, product])
    );
    const sourceProducts = uniqueProductIds.map((productId) => {
      const product = found.get(productId);
      if (product === undefined)
        throw new Cp2Error(404, "product_not_found", "Product was not found.");
      return product;
    });

    const drafts = sourceProducts.map((product): ProductInput => ({
      name: product.name,
      unit: product.unit,
      quantity: 0,
      buyingPrice: null,
      sellingPrice: input.copyPrices === false ? null : product.sellingPrice,
      ...(product.aliases === undefined ? {} : { aliases: product.aliases })
    }));
    // Validate every draft before creating any of them - createProduct persists as it goes, so
    // validating the whole batch upfront (the same pre-check document-imports's confirm step does
    // before writing rows) keeps a bad product in the batch from leaving earlier ones already
    // committed to the buyer's catalogue with no rollback.
    for (const draft of drafts) {
      assertValid(validateProductInput(draft));
    }

    const owned = new Map(
      this.deps
        .productsForBusiness(input.viewerBusinessId)
        .map((product) => [sameProductName(product.name), product])
    );
    let createdCount = 0;
    const copies = drafts.map((draft) => {
      const name = sameProductName(draft.name);
      const existing = owned.get(name);
      if (existing !== undefined) return existing;
      const product = this.deps.createProduct({
        sessionId: input.sessionId,
        businessId: input.viewerBusinessId,
        product: draft,
        now
      });
      owned.set(name, product);
      createdCount += 1;
      return product;
    });

    this.deps.recordAuditEvent({
      type: "catalogue.products_duplicated",
      aggregateType: "business",
      aggregateId: input.viewerBusinessId,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        sourceBusinessId: shop.id,
        productCount: createdCount
      }
    });

    return copies;
  }

  /**
   * Jane's Shop mirrors the seed catalogue at demo prices. Copying from it imports the matching
   * seed products, so the copy gets the seed path's guarantees: no demo price leaks into a real
   * shop, stock starts at zero, and a repeated copy reuses products instead of duplicating them.
   */
  private importSystemShopProducts(
    input: {
      sessionId: string | null;
      viewerBusinessId: string;
      sourceBusinessId: string;
      productIds: string[];
    },
    actorId: string,
    now: Date
  ): ProductSummary[] {
    const ids = [...new Set(input.productIds)];
    if (ids.length < 1 || ids.length > maximumDuplicateProductsPerRequest)
      throw new Cp2Error(
        400,
        "duplicate_product_ids_invalid",
        `Select between 1 and ${maximumDuplicateProductsPerRequest} products.`
      );
    // Jane's product IDs are derived from the seed plan, so they resolve without loading her
    // records (which an Edge catalogue request never does).
    const sourceById = new Map(systemShopProductPlan().map((p) => [p.id, p.sourceProductId]));
    const seedIds = ids.map((productId) => {
      const sourceProductId = sourceById.get(productId);
      if (sourceProductId === undefined)
        throw new Cp2Error(
          404,
          "system_shop_product_not_found",
          "Select products returned by Jane's Shop's catalogue."
        );
      return sourceProductId;
    });
    return this.importSeedProducts(
      { ...input, productIds: seedIds },
      actorId,
      now,
      input.sourceBusinessId
    );
  }

  private importSeedProducts(
    input: {
      sessionId: string | null;
      viewerBusinessId: string;
      productIds: string[];
    },
    actorId: string,
    now: Date,
    viaSourceBusinessId?: string
  ): ProductSummary[] {
    const ids = [...new Set(input.productIds)];
    if (ids.length < 1 || input.productIds.length > maximumDuplicateProductsPerRequest)
      throw new Cp2Error(400, "duplicate_product_ids_invalid", "Select between 1 and 50 products.");
    // Resolve the entire selection before making any writes.
    const selected = ids.map((id) => {
      const product = seedCatalogue.products.find((candidate) => candidate.id === id);
      if (!product)
        throw new Cp2Error(
          404,
          "seed_product_not_found",
          "Select products returned by the seed catalogue."
        );
      return product;
    });
    for (const source of selected)
      assertValid(
        validateProductInput({
          name: source.name,
          unit: "unit",
          quantity: 0,
          buyingPrice: null,
          sellingPrice: null
        })
      );
    const existing = this.deps.productsForBusiness(input.viewerBusinessId);
    let createdCount = 0;
    const result = selected.map((source) => {
      const previous = existing.find(
        (product) =>
          product.catalogueSource?.datasetId === seedCatalogue.id &&
          product.catalogueSource.sourceProductId === source.id
      );
      if (previous) return previous;
      const product = this.deps.createProduct({
        sessionId: input.sessionId,
        businessId: input.viewerBusinessId,
        now,
        product: {
          name: source.name,
          unit: "unit",
          quantity: 0,
          buyingPrice: null,
          sellingPrice: null
        },
        catalogueSource: {
          datasetId: seedCatalogue.id,
          datasetVersion: seedCatalogue.version,
          sourceProductId: source.id
        }
      });
      createdCount += 1;
      return product;
    });
    this.deps.recordAuditEvent({
      type: "catalogue.seed_products_imported",
      aggregateType: "business",
      aggregateId: input.viewerBusinessId,
      actorId,
      occurredAt: now.toISOString(),
      payload: {
        datasetId: seedCatalogue.id,
        datasetVersion: seedCatalogue.version,
        sourceWorkbookSha256: seedCatalogue.sourceWorkbookSha256,
        ...(viaSourceBusinessId === undefined ? {} : { viaSourceBusinessId }),
        createdCount,
        products: result.map((product, index) => ({
          productId: product.id,
          sourceProductId: selected[index]!.id
        }))
      }
    });
    return result;
  }

  /** Jane's Shop is browsable and copyable only once it exists (or is known to on Edge). */
  private requireSystemShopListed(): void {
    if (this.deps.systemShopListed?.() !== true)
      throw new Cp2Error(
        404,
        "shareable_catalogue_not_found",
        "This shop's catalogue isn't available to duplicate."
      );
  }

  /**
   * "Omba": ask a shop that does not share its stock list yet to share it. The shop's owners get
   * one notice per asking shop; asking again only refreshes it. Nothing is shared until the
   * owner turns sharing on themselves.
   */
  requestCatalogueShare(input: {
    sessionId: string | null;
    viewerBusinessId: string;
    /** The shop's address (name@grogoni.com), Grogoni ID or id. */
    shop: string;
    now?: Date;
  }): CatalogueShareRequestResult {
    const now = input.now ?? new Date();
    this.deps.requireAuthorizedSession(
      input.sessionId,
      input.viewerBusinessId,
      "product:read",
      now
    );
    const asking = this.deps.businesses.get(input.viewerBusinessId);
    const wanted = input.shop.trim().toLowerCase();
    const grogoniId = wanted.length === 0 ? "" : grogoniIdFromCommerceAddress(wanted);
    const target = [...this.deps.businesses.values()].find(
      (business) =>
        business.id === input.shop.trim() || business.grogoniId.toLowerCase() === grogoniId
    );
    if (
      asking === undefined ||
      target === undefined ||
      isSystemShopBusinessId(target.id) ||
      this.deps.quarantinedBusinessIds.has(target.id)
    )
      throw new Cp2Error(404, "catalogue_shop_not_found", "No shop has that address.");
    if (target.id === input.viewerBusinessId)
      throw new Cp2Error(400, "catalogue_self_duplicate", "You already own this catalogue.");
    const result = { businessId: target.id, businessName: target.name };
    if (this.deps.shopPresenceForBusiness(target.id).catalogueShareable)
      return { status: "already_shared", ...result };
    this.deps.notifyBusiness({
      businessId: target.id,
      type: "catalogue_share_request",
      title: `${asking.name} anaomba orodha yako ya bidhaa · asks for your stock list`,
      body:
        `${asking.name} would like to copy items from your stock list. ` +
        "To say yes, turn on sharing your stock list in your shop settings. " +
        "Your prices are only copied if they choose to.",
      sourceId: asking.id,
      now
    });
    this.deps.recordAuditEvent({
      type: "catalogue.share_requested",
      aggregateType: "business",
      aggregateId: target.id,
      actorId: asking.id,
      occurredAt: now.toISOString(),
      payload: { askingBusinessId: asking.id }
    });
    return { status: "sent", ...result };
  }

  /** What most shops charge for each market-list item they copied (see marketPriceRanges). */
  private usualMarketPrices(): Map<string, MarketPriceRange> {
    if (this.deps.marketPriceRanges !== undefined) return this.deps.marketPriceRanges();
    const prices: { itemId: string; businessId: string; price: number }[] = [];
    for (const product of this.deps.allProducts()) {
      const source = product.catalogueSource;
      if (
        source === undefined ||
        source.datasetId !== seedCatalogue.id ||
        product.sellingPrice === null ||
        // Jane's Shop prices are demo prices: they never count as what shops charge.
        isSystemShopBusinessId(product.businessId) ||
        this.deps.quarantinedBusinessIds.has(product.businessId)
      )
        continue;
      prices.push({
        itemId: source.sourceProductId,
        businessId: product.businessId,
        price: product.sellingPrice
      });
    }
    return marketPriceRanges(prices);
  }

  private async requireShareableSource(
    sourceBusinessId: string,
    viewerBusinessId: string
  ): Promise<MarketDirectoryShop> {
    if (sourceBusinessId === viewerBusinessId) {
      throw new Cp2Error(400, "catalogue_self_duplicate", "You already own this catalogue.");
    }
    const [shop] = await this.directory.shops({
      viewerBusinessId,
      shareableOnly: true,
      search: "",
      shopId: sourceBusinessId,
      limit: 1
    });
    if (shop === undefined) {
      throw new Cp2Error(
        404,
        "shareable_catalogue_not_found",
        "This shop's catalogue isn't available to duplicate."
      );
    }
    return shop;
  }
}

/** Whether two product names are the same product to a shopkeeper: case and spacing aside. */
export function sameProductName(name: string): string {
  return name.replace(/\s+/gu, " ").trim().toLowerCase();
}

function shareableCatalogueSummary(shop: MarketDirectoryShop): ShareableCatalogueSummary {
  return {
    businessId: shop.id,
    grogoniId: shop.grogoniId,
    businessName: shop.name,
    productCount: shop.productCount,
    updatedAt: shop.updatedAt
  };
}

/** Jane's Shop as a shared catalogue, from the seed plan alone (see listShareableCatalogues). */
function systemShopCatalogueSummary(): ShareableCatalogueSummary {
  return {
    businessId: systemShop.businessId,
    grogoniId: systemShop.grogoniId,
    businessName: systemShop.name,
    productCount: systemShopProductPlan().length,
    updatedAt: seedCatalogue.generatedAt,
    pinned: true,
    operatedBy: "marketplace_agent"
  };
}
