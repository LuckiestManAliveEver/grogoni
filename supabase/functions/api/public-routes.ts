import { createClientTimingsRoute } from "./client-timings.ts";
import { createMarketplaceAdsRoute } from "./marketplace-ads.ts";
import { sessionCookie, type Transaction } from "./session-routes.ts";

type RecordView = Record<string, unknown>;

/**
 * Grogoni Shop (formerly Jane's Shop), the marketplace's own shop the Marketplace Agent runs.
 * Pinned first in the list.
 * Mirrors services/api/src/cp2/domains/system-shop/catalogue.ts (`systemShop.businessId`), which
 * tests/system-shop.test.ts keeps in sync.
 */
export const pinnedSystemShopBusinessId = "e1c4bf59-faaf-5051-8ccd-2131d4a460f9";

/**
 * The public part of a shop agent's authority. Mirrors `publicAgentMandate` in
 * packages/shared-types/src/public-agent-mandate.ts (Edge files import no workspace package);
 * tests/public-agent-mandate.test.ts keeps the two identical. Booleans only: discount ceilings,
 * credit days and standing delegations stay private to the shop.
 */
export function edgePublicAgentMandate(policy: RecordView | null, staffed: boolean) {
  return {
    negotiates: policy?.negotiationAllowed === true,
    offersCredit: policy?.creditSalesAllowed === true,
    substitutesOutOfStock: policy?.substituteOutOfStockAllowed === true,
    confirmedByShopStaff: staffed
      ? ["payments", "messages_outside_shop", "deletions", "supplier_orders"]
      : []
  };
}

/**
 * `GET /public/marketplace-agent`: mirrors marketplaceAgentDescriptor in
 * services/api/src/cp2/domains/system-shop/marketplace-agent.ts (Edge files import no workspace
 * package); tests/system-shop.test.ts keeps the two identical.
 */
export const marketplaceAgentDescriptor = {
  kind: "grogoni.marketplace_agent",
  version: 1,
  shop: {
    businessId: pinnedSystemShopBusinessId,
    name: "Grogoni Shop",
    handle: "@grogoni",
    grogoniId: "grogoni.grogoni",
    commerceAddress: "grogoni@grogoni.com",
    storefrontPath: "/s/grogoni.grogoni",
    legacyGrogoniIds: ["grogoni.janes-shop"],
    verified: true,
    ownership: "platform"
  },
  agent: {
    name: "Grogoni Marketplace Agent",
    role: "Grogoni Shop marketplace agent",
    level: "marketplace"
  },
  capabilities: [
    "marketplace.discovery",
    "marketplace.shared_catalogue",
    "marketplace.onboarding",
    "marketplace.advertising"
  ],
  restrictions: ["no_shop_management", "no_private_shop_records", "not_a_transaction_intermediary"]
} as const;

/**
 * Shop directory categories and the longest place, mirrored from packages/shared-types
 * (`shopCategories`, `shopPlaceMaxLength`): Edge function files import no workspace package.
 * tests/shop-directory.test.ts keeps them identical.
 */
export const shopCategories = [
  "groceries",
  "fresh_produce",
  "butchery",
  "bakery",
  "restaurant",
  "pharmacy",
  "beauty",
  "fashion",
  "electronics",
  "phones_airtime",
  "hardware",
  "agrovet",
  "stationery",
  "household",
  "services",
  "other"
] as const;
export const shopPlaceMaxLength = 80;

export function createPublicRoutes(
  transaction: Transaction,
  options: {
    /** Provisions Grogoni Shop if it is missing; resolves (never rejects) before listing. */
    ensureSystemShop?: () => Promise<unknown>;
    /** Clock for the advertising cycle; tests inject one. */
    now?: () => Date;
  } = {}
) {
  const clientTimings = createClientTimingsRoute();
  const marketplaceAds = createMarketplaceAdsRoute(transaction, {
    systemShopBusinessId: pinnedSystemShopBusinessId,
    ...(options.now ? { now: options.now } : {})
  });
  return async (request: Request, path: string): Promise<Response | null> => {
    // Send and reply timings from the web app: logged, never stored, no database.
    if (request.method === "POST" && path === "/v1/client-timings")
      return clientTimings(request, path);
    if (
      request.method === "GET" &&
      (path === "/auth/oauth/providers" || path === "/api/auth/oauth/providers")
    )
      return Response.json({ providers: [] });
    // Marketplace advertising statuses for homepage feeds (marketplace-ads.ts).
    if (request.method === "GET" && path === "/public/marketplace-ads") return marketplaceAds();
    if (request.method === "GET" && path === "/public/marketplace-agent")
      return Response.json(marketplaceAgentDescriptor, {
        headers: { "cache-control": "public, max-age=300" }
      });
    if (request.method === "GET" && path === "/public/storefronts") {
      const url = new URL(request.url);
      const rawLimit = url.searchParams.get("limit") ?? "24";
      if (!/^\d+$/.test(rawLimit)) return Response.json({ code: "limit_invalid" }, { status: 400 });
      const limit = Math.min(50, Math.max(1, Number(rawLimit)));
      const search = (url.searchParams.get("search") ?? "").trim().toLowerCase().slice(0, 120);
      // Shop directory filters (mirrors Cp2Store.listPublicStorefronts).
      const category = (url.searchParams.get("category") ?? "").trim();
      if (category !== "" && !(shopCategories as readonly string[]).includes(category))
        return Response.json({ code: "shop_category_invalid" }, { status: 400 });
      const place = (url.searchParams.get("place") ?? "")
        .replace(/\s+/gu, " ")
        .trim()
        .toLowerCase()
        .slice(0, shopPlaceMaxLength);
      // The saved, JavaScript-lower-cased place (Cp2Store.setShopDirectoryListing). Plain search
      // matches in-stock products only, as Cp2Store.listPublicStorefronts does.
      const placeKey = `coalesce(p.record->>'placeKey', lower(coalesce(p.record->>'place', '')))`;
      await options.ensureSystemShop?.().catch(() => undefined);
      return transaction(async (client) => {
        const result = await client.query(
          `
          select b.record as business, p.record as presence,
            ap.record->'instructionPolicy' as policy,
            coalesce((select jsonb_agg(jsonb_build_object(
              'id', c.record->>'id', 'name', c.record->>'name', 'unit', c.record->>'unit',
              'available', true, 'sellingPrice', c.record->'sellingPrice', 'image', null))
              from cp2_products c where c.business_id = b.entity_id
              and (c.record->>'quantity')::numeric > 0), '[]'::jsonb) as products
          from cp2_businesses b left join cp2_shop_presences p on p.entity_id = b.entity_id
          left join cp2_agent_profiles ap on ap.entity_id = b.entity_id
          where coalesce(p.record->>'status', 'online') <> 'private'
            and coalesce(b.record->>'quarantined', 'false') <> 'true'
            and ($4 = '' or p.record->>'category' = $4)
            and ($5 = '' or position($5 in ${placeKey}) > 0)
            and ($1 = '' or position($1 in lower(b.record->>'name')) > 0
              or position($1 in lower(b.record->>'grogoniId')) > 0
              or position($1 in ${placeKey}) > 0
              or exists (select 1 from cp2_products c where c.business_id = b.entity_id
                and (c.record->>'quantity')::numeric > 0
                and position($1 in lower(c.record->>'name')) > 0))
          order by (b.entity_id = $3) desc, b.record->>'name' limit $2`,
          [search, limit, pinnedSystemShopBusinessId, category, place]
        );
        return Response.json({
          storefronts: result.rows.map((row) => {
            const business = row.business as RecordView;
            const presence = row.presence as RecordView | null;
            const pinned = business.id === pinnedSystemShopBusinessId;
            return {
              agentId: business.grogoniId,
              grogoniId: business.grogoniId,
              commerceAddress: `${String(business.grogoniId)
                .trim()
                .toLowerCase()
                .replace(/^grogoni\./, "")}@grogoni.com`,
              businessName: business.name,
              ...(pinned ? { pinned: true, operatedBy: "marketplace_agent" } : {}),
              presence: {
                status: presence?.status ?? "online",
                updatedAt: presence?.updatedAt ?? new Date(0).toISOString()
              },
              ...(typeof presence?.category === "string" && presence.category
                ? { category: presence.category }
                : {}),
              ...(typeof presence?.place === "string" && presence.place
                ? { place: presence.place }
                : {}),
              agentMandate: edgePublicAgentMandate(
                (row.policy as RecordView | null) ?? null,
                !pinned
              ),
              products: row.products
            };
          })
        });
      });
    }
    if (!(
      (request.method === "GET" && path === "/v1/marketplace-intro") ||
      (request.method === "POST" && path === "/v1/marketplace-intro/complete")
    ))
      return null;
    const sessionId = sessionCookie(request);
    if (!sessionId) return Response.json({ code: "auth_required" }, { status: 401 });
    const input = request.method === "POST" ? await request.json() : {};
    const businessId =
      request.method === "POST"
        ? (input.businessId ?? null)
        : new URL(request.url).searchParams.get("businessId");
    return transaction(async (client) => {
      const actor = (
        await client.query(
          `select account_id, user_id from sessions where id = $1
        and revoked_at is null and expires_at > now() and inactivity_expires_at > now()
        and absolute_expires_at > now()`,
          [sessionId]
        )
      ).rows[0];
      if (!actor) return Response.json({ code: "auth_required" }, { status: 401 });
      if (businessId !== null) {
        const member = await client.query(
          "select 1 from business_memberships where business_id = $1 and user_id = $2",
          [businessId, actor.user_id]
        );
        if (!member.rows.length)
          return Response.json({ code: "membership_required" }, { status: 403 });
      }
      const id = `${actor.account_id}:${businessId ?? "marketplace"}`;
      const previous = (
        await client.query("select record from cp2_marketplace_intro_states where entity_id = $1", [
          id
        ])
      ).rows[0]?.record as RecordView | undefined;
      const now = new Date().toISOString();
      const record = previous ?? {
        accountId: actor.account_id,
        userId: actor.user_id,
        businessId,
        completedAt: null,
        updatedAt: now
      };
      if (request.method === "POST") {
        record.completedAt ??= now;
        record.updatedAt = now;
        await client.query(
          `insert into cp2_marketplace_intro_states (entity_id, account_id, user_id, business_id, record)
          values ($1,$2,$3,$4,$5::jsonb) on conflict (entity_id) do update set record = excluded.record, updated_at = now()`,
          [id, actor.account_id, actor.user_id, businessId, JSON.stringify(record)]
        );
      }
      return Response.json(record);
    });
  };
}
