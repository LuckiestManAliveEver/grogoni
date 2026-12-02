import { describe, expect, it } from "vitest";
import type { MarketplaceOnboardingView } from "../packages/shared-types/src";
import { buildApi } from "../services/api/src/app";
import { systemShop } from "../services/api/src/cp2/domains/system-shop/catalogue";
import { normalizeParticipantRoles } from "../services/api/src/cp2/domains/onboarding/store";
import { createLocalDefaultCp2Store as createCp2Store } from "./fixtures/local-default-store";

/**
 * Initial marketplace onboarding and the formal handover (docs/marketplace/onboarding.md), through
 * the real API routes and store.
 */

describe("participant roles", () => {
  it("accept several roles, in a stable order, and refuse anything else", () => {
    expect(normalizeParticipantRoles(["reseller", "customer", "reseller"])).toEqual([
      "customer",
      "reseller"
    ]);
    expect(() => normalizeParticipantRoles([])).toThrow();
    expect(() => normalizeParticipantRoles(["admin"])).toThrow();
    expect(() => normalizeParticipantRoles("customer")).toThrow();
  });
});

describe("marketplace onboarding through the API", () => {
  it("lets a customer join without creating a shop", async () => {
    const t = await setup("+254700088101");
    expect(await t.get()).toMatchObject({ nextStep: "choose_roles", status: "in_progress" });
    const done = await t.put({ participantRoles: ["customer"], acceptTerms: true });
    expect(done).toMatchObject({
      status: "completed",
      nextStep: null,
      needsShop: false,
      businessId: null,
      steps: { shop: "not_needed", agent: "not_needed", handover: "not_needed" }
    });
    expect(t.store.snapshot().businesses.some((b) => b.name === "Should not exist")).toBe(false);
    expect(t.store.snapshot().memberships.filter((m) => m.userId === t.userId)).toHaveLength(0);
    await t.close();
  });

  it("takes a business owner from roles to a shop with its own agent, resumes, and hands over once", async () => {
    const t = await setup("+254700088102");
    let view = await t.put({
      participantRoles: ["small_business", "customer"],
      businessDescription: "  We sell   cereals and cooking oil in Kisumu. "
    });
    expect(view).toMatchObject({ nextStep: "accept_terms", needsShop: true });
    view = await t.put({ acceptTerms: true });
    expect(view).toMatchObject({
      nextStep: "create_shop",
      businessDescription: "We sell cereals and cooking oil in Kisumu."
    });

    // Nothing to provision or hand over before the shop exists.
    expect((await t.post("/v1/onboarding/provision")).statusCode).toBe(409);
    expect((await t.post("/v1/onboarding/handover")).json()).toMatchObject({
      code: "onboarding_shop_required"
    });

    // The shop is created the existing way, by the marketplace assistant with permission.
    const created = await t.post("/businesses", {
      name: "Amani Cereals",
      language: "en",
      viaAssistant: true
    });
    expect(created.statusCode, created.body).toBe(200);
    const businessId = created.json<{ business: { id: string } }>().business.id;

    // Interrupted here: a fresh process with the same records resumes at the right step.
    const resumed = await t.restart();
    expect(await resumed.get()).toMatchObject({
      nextStep: "provision_agent",
      businessId,
      steps: { shop: "done", agent: "pending", marketplace: "done" }
    });
    expect((await resumed.post("/v1/onboarding/handover")).json()).toMatchObject({
      code: "onboarding_agent_not_provisioned"
    });

    // Provisioning is idempotent: twice, one agent.
    const provisioned = (
      await resumed.post("/v1/onboarding/provision")
    ).json<MarketplaceOnboardingView>();
    expect(provisioned).toMatchObject({ nextStep: "handover", steps: { agent: "done" } });
    await resumed.post("/v1/onboarding/provision");
    expect(resumed.audit("onboarding.agent_provisioned")).toHaveLength(1);
    expect(
      resumed.store.snapshot().agentProfiles.filter((p) => p.businessId === businessId)
    ).toHaveLength(1);

    const handedOver = (
      await resumed.post("/v1/onboarding/handover")
    ).json<MarketplaceOnboardingView>();
    expect(handedOver).toMatchObject({
      status: "completed",
      nextStep: null,
      steps: { handover: "done" },
      introduction: { businessId }
    });
    expect(handedOver.introduction?.message).toContain("no access to your shop");

    // The onboarding description is now part of the shop agent's own context.
    const profile = resumed.store
      .snapshot()
      .agentProfiles.find((p) => p.businessId === businessId)!;
    expect(profile.knowledge).toContain("cereals and cooking oil in Kisumu");

    // The temporary store-setup permission ended at handover...
    const handover = resumed.audit("onboarding.handover_completed");
    expect(handover).toHaveLength(1);
    expect(handover[0]!.payload).toMatchObject({ assistantStorePermissionRevoked: true });
    const viaAssistant = await resumed.post("/businesses", {
      name: "Second Shop",
      language: "en",
      viaAssistant: true
    });
    expect(viaAssistant.json()).toMatchObject({ code: "assistant_permission_denied" });

    // ...and handing over again changes nothing.
    const again = (await resumed.post("/v1/onboarding/handover")).json<MarketplaceOnboardingView>();
    expect(again.completedAt).toBe(handedOver.completedAt);
    expect(resumed.audit("onboarding.handover_completed")).toHaveLength(1);

    // Grogoni Shop has no membership in the new shop: only its owner does.
    const members = resumed.store.snapshot().memberships.filter((m) => m.businessId === businessId);
    expect(members.map((m) => m.role)).toEqual(["owner"]);
    expect(members.some((m) => m.userId === systemShop.userId)).toBe(false);

    // The owner can rework their agent without repeating onboarding.
    const renamed = await resumed.app.inject({
      method: "PUT",
      url: `/businesses/${businessId}/agent-profile`,
      headers: { "content-type": "application/json", cookie: resumed.cookie },
      payload: JSON.stringify({ ...profile, name: "Amani Helper" })
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(await resumed.get()).toMatchObject({
      status: "completed",
      introduction: { agentName: "Amani Helper" }
    });
    await resumed.close();
  });

  it("refuses unknown roles and terms that are not accepted", async () => {
    const t = await setup("+254700088103");
    expect((await t.rawPut({ participantRoles: ["platform_admin"] })).statusCode).toBe(400);
    expect((await t.rawPut({ acceptTerms: "yes" })).statusCode).toBe(400);
    expect((await t.rawPut({ businessDescription: "x".repeat(501) })).statusCode).toBe(400);
    const anonymous = await t.app.inject({ method: "GET", url: "/v1/onboarding" });
    expect(anonymous.statusCode).toBe(401);
    await t.close();
  });
});

async function setup(
  phone: string,
  existing?: { store: ReturnType<typeof createCp2Store>; cookie: string; userId: string }
) {
  const store = existing?.store ?? createCp2Store();
  const app = buildApi({ cp2: { store } });
  let cookie = existing?.cookie ?? "";
  let userId = existing?.userId ?? "";
  if (!existing) {
    const signup = await app.inject({
      method: "POST",
      url: "/auth/pin/signup",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ method: "phone", contact: phone, pin: "3927" })
    });
    expect(signup.statusCode, signup.body).toBe(200);
    const header = signup.headers["set-cookie"];
    cookie = (Array.isArray(header) ? header[0] : header)!.split(";")[0]!;
    userId = signup.json<{ user: { id: string } }>().user.id;
  }
  const headers = { "content-type": "application/json", cookie };
  const rawPut = (body: unknown) =>
    app.inject({ method: "PUT", url: "/v1/onboarding", headers, payload: JSON.stringify(body) });
  return {
    app,
    store,
    cookie,
    userId,
    rawPut,
    async get() {
      const response = await app.inject({ method: "GET", url: "/v1/onboarding", headers });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<MarketplaceOnboardingView>();
    },
    async put(body: Record<string, unknown>) {
      const response = await rawPut(body);
      expect(response.statusCode, response.body).toBe(200);
      return response.json<MarketplaceOnboardingView>();
    },
    post: (url: string, body: unknown = {}) =>
      app.inject({ method: "POST", url, headers, payload: JSON.stringify(body) }),
    audit: (type: string) => store.snapshot().auditEvents.filter((event) => event.type === type),
    /** A new process over the same records (what a restart or another isolate sees). */
    async restart() {
      const next = createCp2Store();
      next.hydrateSnapshot(structuredClone(store.snapshot()));
      await app.close();
      return setup(phone, { store: next, cookie, userId });
    },
    close: () => app.close()
  };
}
