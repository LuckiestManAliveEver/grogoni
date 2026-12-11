/**
 * Shop pages domain (docs/commerce/shop-pages.md). A shop page is a snapshot a helper makes - a
 * weekly report or a stock count - that anyone holding its link can open without the app.
 *
 * Privacy: a page holds totals and product counts only. The weekly report says how many customers
 * owe and how much in all, never who; nothing personal is copied into the snapshot. The link token
 * is stored as its sha256 only (like pay links): the clear token is returned once, when the link is
 * made. "New link" replaces it, and "stop sharing" removes it, so an old link stops opening.
 */
import { randomUUID } from "node:crypto";
import {
  shopPageListLimit,
  shopPageMaker,
  type AuthenticatedActorView,
  type BusinessReportSummary,
  type BusinessSummary,
  type ProductSummary,
  type PublicShopPage,
  type ShopPageContent,
  type ShopPageKind,
  type ShopPageSummary
} from "@grogoni/shared-types";

import { Cp2Error } from "../../cp2-error.js";
import { hashCallbackToken, newCallbackToken } from "../sales/payment-settings.js";

export interface ShopPageRecord {
  id: string;
  businessId: string;
  kind: ShopPageKind;
  content: ShopPageContent;
  /** sha256 of the current link token; null once sharing stopped. */
  tokenHash: string | null;
  sharedSince: string | null;
  createdAt: string;
  createdByUserId: string;
}

const shopPageKinds: readonly ShopPageKind[] = ["weekly-report", "stock-count"];
/** Products listed on a stock count page, lowest stock first. */
export const stockCountItemLimit = 200;

export function isShopPageRecord(value: unknown): value is ShopPageRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<ShopPageRecord>;
  return (
    typeof record.id === "string" &&
    typeof record.businessId === "string" &&
    shopPageKinds.includes(record.kind as ShopPageKind) &&
    typeof record.content === "object" &&
    record.content !== null &&
    (record.tokenHash === null || typeof record.tokenHash === "string") &&
    typeof record.createdAt === "string"
  );
}

export function parseShopPageKind(value: unknown): ShopPageKind {
  if (shopPageKinds.includes(value as ShopPageKind)) return value as ShopPageKind;
  throw new Cp2Error(400, "shop_page_kind_invalid", "Choose a weekly report or a stock count.");
}

/** The weekly report's numbers, from the shop report: totals only, no names. */
export function weeklyReportContent(report: BusinessReportSummary): ShopPageContent {
  return {
    kind: "weekly-report",
    invoiceCount: report.sales.invoiceCount,
    grossSales: report.sales.grossSales,
    collectedTotal: report.sales.collectedTotal,
    outstandingTotal: report.sales.outstandingTotal,
    debtorCount: report.debts.customerCount,
    productCount: report.inventory.productCount,
    lowStockCount: report.inventory.lowStockCount,
    outOfStockCount: report.inventory.outOfStockCount
  };
}

/** A stock count: product names, units and counts, lowest first; low means 2 or fewer. */
export function stockCountContent(products: readonly ProductSummary[]): ShopPageContent {
  return {
    kind: "stock-count",
    items: [...products]
      .sort((left, right) => left.quantity - right.quantity || left.name.localeCompare(right.name))
      .slice(0, stockCountItemLimit)
      .map((product) => ({
        name: product.name,
        unit: product.unit,
        onHand: product.quantity,
        low: product.quantity <= 2
      }))
  };
}

export interface ShopPagesDomainDeps {
  requireAuthorizedSession: (
    sessionId: string | null,
    businessId: string,
    permission: "report:read" | "business:write",
    now: Date
  ) => AuthenticatedActorView;
  buildBusinessReport: (businessId: string, now: Date) => BusinessReportSummary;
  productsForBusiness: (businessId: string) => ProductSummary[];
  businesses: Map<string, BusinessSummary>;
  isQuarantined: (businessId: string) => boolean;
  recordAuditEvent: (event: {
    type: string;
    aggregateType: string;
    aggregateId: string;
    actorId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  }) => void;
}

export class ShopPagesDomain {
  readonly pages = new Map<string, ShopPageRecord>();

  constructor(private readonly deps: ShopPagesDomainDeps) {}

  clear(): void {
    this.pages.clear();
  }

  snapshot(): ShopPageRecord[] {
    return [...this.pages.values()];
  }

  hydrate(records: readonly unknown[] | undefined): void {
    for (const record of records ?? []) if (isShopPageRecord(record)) this.set(record);
  }

  deleteBusiness(businessId: string): void {
    for (const [id, page] of this.pages) if (page.businessId === businessId) this.pages.delete(id);
  }

  private set(record: ShopPageRecord) {
    this.pages.set(record.id, record);
  }

  private summary(record: ShopPageRecord, token?: string): ShopPageSummary {
    return {
      id: record.id,
      businessId: record.businessId,
      kind: record.kind,
      madeBy: shopPageMaker[record.kind],
      createdAt: record.createdAt,
      sharedSince: record.sharedSince,
      ...(token === undefined ? {} : { path: `/p/${token}` })
    };
  }

  /** Who may make or re-share a page: an owner or manager who can read the shop's reports. */
  private requireMaker(sessionId: string | null, businessId: string, now: Date) {
    this.deps.requireAuthorizedSession(sessionId, businessId, "report:read", now);
    return this.deps.requireAuthorizedSession(sessionId, businessId, "business:write", now);
  }

  createPage(input: {
    sessionId: string | null;
    businessId: string;
    kind: unknown;
    now?: Date;
  }): ShopPageSummary {
    const now = input.now ?? new Date();
    const actor = this.requireMaker(input.sessionId, input.businessId, now);
    const kind = parseShopPageKind(input.kind);
    const content =
      kind === "weekly-report"
        ? weeklyReportContent(this.deps.buildBusinessReport(input.businessId, now))
        : stockCountContent(this.deps.productsForBusiness(input.businessId));
    const token = newCallbackToken();
    const record: ShopPageRecord = {
      id: randomUUID(),
      businessId: input.businessId,
      kind,
      content,
      tokenHash: token.hash,
      sharedSince: now.toISOString(),
      createdAt: now.toISOString(),
      createdByUserId: actor.user.id
    };
    this.set(record);
    // The shelf keeps the newest pages; the oldest beyond the limit go.
    const owned = [...this.pages.values()]
      .filter((page) => page.businessId === input.businessId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    for (const old of owned.slice(shopPageListLimit)) this.pages.delete(old.id);
    this.audit("shop_page.created", record, actor, now, { kind });
    return this.summary(record, token.token);
  }

  listPages(input: { sessionId: string | null; businessId: string; now?: Date }) {
    const now = input.now ?? new Date();
    this.deps.requireAuthorizedSession(input.sessionId, input.businessId, "report:read", now);
    return {
      pages: [...this.pages.values()]
        .filter((page) => page.businessId === input.businessId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map((page) => this.summary(page))
    };
  }

  /** A new link for a page: the old one stops opening. */
  renewLink(input: {
    sessionId: string | null;
    businessId: string;
    pageId: string;
    now?: Date;
  }): ShopPageSummary {
    const now = input.now ?? new Date();
    const actor = this.requireMaker(input.sessionId, input.businessId, now);
    const page = this.requireOwnPage(input.businessId, input.pageId);
    const token = newCallbackToken();
    const next = { ...page, tokenHash: token.hash, sharedSince: now.toISOString() };
    this.set(next);
    this.audit("shop_page.link_renewed", next, actor, now, {});
    return this.summary(next, token.token);
  }

  /** Stops sharing: the link no longer opens. The page stays on the shelf. */
  stopSharing(input: {
    sessionId: string | null;
    businessId: string;
    pageId: string;
    now?: Date;
  }): ShopPageSummary {
    const now = input.now ?? new Date();
    const actor = this.requireMaker(input.sessionId, input.businessId, now);
    const page = this.requireOwnPage(input.businessId, input.pageId);
    const next = { ...page, tokenHash: null, sharedSince: null };
    this.set(next);
    this.audit("shop_page.sharing_stopped", next, actor, now, {});
    return this.summary(next);
  }

  /** What anyone holding a page link sees. */
  getPublicPage(input: { token: string }): PublicShopPage {
    const hash = hashCallbackToken(input.token);
    const page = [...this.pages.values()].find((candidate) => candidate.tokenHash === hash);
    const business = page ? this.deps.businesses.get(page.businessId) : undefined;
    if (page === undefined || business === undefined || this.deps.isQuarantined(business.id))
      throw new Cp2Error(404, "shop_page_not_found", "This page is not shared any more.");
    return {
      kind: page.kind,
      shopName: business.name,
      madeBy: shopPageMaker[page.kind],
      createdAt: page.createdAt,
      content: page.content
    };
  }

  private requireOwnPage(businessId: string, pageId: string): ShopPageRecord {
    const page = this.pages.get(pageId);
    if (page === undefined || page.businessId !== businessId)
      throw new Cp2Error(404, "shop_page_not_found", "Page not found.");
    return page;
  }

  private audit(
    type: string,
    page: ShopPageRecord,
    actor: AuthenticatedActorView,
    now: Date,
    payload: Record<string, unknown>
  ) {
    this.deps.recordAuditEvent({
      type,
      aggregateType: "shop_page",
      aggregateId: page.id,
      actorId: actor.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: page.businessId, ...payload }
    });
  }
}
