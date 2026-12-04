import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Pool as PgPool, PoolClient } from "pg";
import { publicAgentMandate, publicAgentStaffGates } from "../packages/shared-types/src";
import { createCp2Store } from "../services/api/src/cp2/store";
import { saveTransactionalCp2Snapshot } from "../services/api/src/cp2/postgres-store";
import {
  createPublicRoutes,
  edgePublicAgentMandate
} from "../supabase/functions/api/public-routes";
import { agentMandateSummary, staffGateSentence } from "../apps/web/src/agent-mandate";

// A shop's public agent mandate (docs/marketplace/agent-mandates.md): what a buyer, or a buyer's
// agent, may know about the authority the shop gave its agent. Booleans only.

const policy = (overrides: Record<string, unknown> = {}) => ({
  negotiationAllowed: false,
  creditSalesAllowed: false,
  substituteOutOfStockAllowed: false,
  maximumDiscountPercent: 12,
  maximumCreditDays: 30,
  standingDelegations: [{ id: "secret", toolName: "customer.create" }],
  ...overrides
});

function shopFor(store: ReturnType<typeof createCp2Store>, name: string) {
  const owner = store.continueWithChannelPin({
    channel: "email",
    destination: `${name.toLowerCase().replace(/\W+/gu, "-")}-${randomUUID()}@example.test`,
    pin: "3927"
  });
  const business = store.createBusiness({
    sessionId: owner.session.id,
    name,
    language: "en",
    phoneNumber: `+2547${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
    phoneCountry: "KE"
  }).business;
  return { sessionId: owner.session.id, business };
}

function allowNegotiation(
  store: ReturnType<typeof createCp2Store>,
  shop: ReturnType<typeof shopFor>
) {
  const current = store.getAgentProfile({
    sessionId: shop.sessionId,
    businessId: shop.business.id
  });
  store.updateAgentProfile({
    sessionId: shop.sessionId,
    businessId: shop.business.id,
    profile: {
      ...current,
      instructionPolicy: {
        ...current.instructionPolicy,
        negotiationAllowed: true,
        maximumDiscountPercent: 7,
        creditSalesAllowed: true,
        maximumCreditDays: 14
      }
    } as never
  });
}

describe("public agent mandate (pure)", () => {
  it("publishes three booleans and the platform's staff gates, never a limit or a grant", () => {
    const mandate = publicAgentMandate(policy({ negotiationAllowed: true }));
    expect(mandate).toEqual({
      negotiates: true,
      offersCredit: false,
      substitutesOutOfStock: false,
      confirmedByShopStaff: publicAgentStaffGates
    });
    const published = JSON.stringify(mandate);
    for (const secret of ["12", "30", "secret", "customer.create", "Discount", "Days"])
      expect(published).not.toContain(secret);
  });

  it("promises no staff confirmation for a shop with no people", () => {
    expect(publicAgentMandate(policy(), { staffed: false }).confirmedByShopStaff).toEqual([]);
  });

  it("matches the Edge mirror for every combination", () => {
    for (const negotiationAllowed of [true, false])
      for (const creditSalesAllowed of [true, false])
        for (const substituteOutOfStockAllowed of [true, false])
          for (const staffed of [true, false]) {
            const source = policy({
              negotiationAllowed,
              creditSalesAllowed,
              substituteOutOfStockAllowed
            });
            expect(edgePublicAgentMandate(source, staffed)).toEqual(
              publicAgentMandate(source, { staffed })
            );
          }
    // A profile saved before instructionPolicy existed reads as the defaults: nothing allowed.
    expect(edgePublicAgentMandate(null, true)).toEqual(
      publicAgentMandate(policy(), { staffed: true })
    );
  });
});

describe("agent mandate copy", () => {
  it("names only what the shop allowed, and the payment promise", () => {
    const base = publicAgentMandate(policy());
    expect(agentMandateSummary(base)).toBe("Its agent quotes catalogue prices");
    expect(agentMandateSummary({ ...base, negotiates: true })).toBe("Its agent can negotiate");
    expect(
      agentMandateSummary({
        ...base,
        negotiates: true,
        offersCredit: true,
        substitutesOutOfStock: true
      })
    ).toBe("Its agent can negotiate, offer credit and suggest substitutes");
    expect(staffGateSentence(base)).toBe("A person at the shop confirms every payment");
    expect(staffGateSentence({ ...base, confirmedByShopStaff: [] })).toBeNull();
  });
});

describe("public storefronts publish the agent mandate", () => {
  it("lists the saved policy, and the defaults for a shop that never saved one", () => {
    const store = createCp2Store();
    const negotiating = shopFor(store, "Kamau Hardware");
    const plain = shopFor(store, "Plain Duka");
    allowNegotiation(store, negotiating);
    const listed = Object.fromEntries(
      store.listPublicStorefronts().map((storefront) => [storefront.businessName, storefront])
    );
    expect(listed["Kamau Hardware"]!.agentMandate).toMatchObject({
      negotiates: true,
      offersCredit: true,
      substitutesOutOfStock: false
    });
    expect(listed["Plain Duka"]!.agentMandate).toMatchObject({
      negotiates: false,
      offersCredit: false
    });
    expect(JSON.stringify(listed["Kamau Hardware"])).not.toMatch(/maximum|"7"|:7\b|:14\b/i);
    expect(
      store.getPublicStorefront({ agentId: negotiating.business.grogoniId }).agentMandate
    ).toEqual(listed["Kamau Hardware"]!.agentMandate);
    void plain;
  });

  it("tells the truth about Grogoni Shop, which has no staff and takes no payment", () => {
    const store = createCp2Store({ systemShopProvisioned: true } as never);
    const grogoniShop = store
      .listPublicStorefronts()
      .find((storefront) => storefront.operatedBy === "marketplace_agent");
    expect(grogoniShop?.agentMandate.confirmedByShopStaff).toEqual([]);
  });
});

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
const { Pool } = requireApi("pg") as { Pool: typeof PgPool };

describe.skipIf(!databaseUrl)("public agent mandate on PostgreSQL (Edge)", () => {
  it("publishes the saved policy from the Edge directory query", async () => {
    const pool = new Pool({ connectionString: databaseUrl, max: 4 });
    async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(
          "select pg_advisory_xact_lock_shared(hashtext('grogoni.cp2.normalized_store'))"
        );
        const result = await work(client);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    }
    try {
      const store = createCp2Store();
      const baseline = store.snapshot();
      const name = `Mandate shop ${randomUUID().slice(0, 8)}`;
      allowNegotiation(store, shopFor(store, name));
      await transaction((client) =>
        saveTransactionalCp2Snapshot(client, store.snapshot(), baseline)
      );
      const response = await createPublicRoutes(transaction as never)(
        new Request(`https://grogoni.com/public/storefronts?search=${encodeURIComponent(name)}`),
        "/public/storefronts"
      );
      const { storefronts } = (await response!.json()) as {
        storefronts: Array<{ businessName: string; agentMandate: unknown }>;
      };
      expect(storefronts.find((item) => item.businessName === name)?.agentMandate).toEqual(
        store.listPublicStorefronts({ search: name })[0]!.agentMandate
      );
    } finally {
      await pool.end();
    }
  });
});
