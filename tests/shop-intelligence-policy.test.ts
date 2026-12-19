import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAiModelId } from "../services/api/src/cp2/domains/agent-runtime/model-catalog";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

describe("shop intelligence budget policy", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("keeps settings disabled unless explicitly enabled", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "false");
    const app = buildApi({ cp2: { store: createCp2Store() } });
    const owner = await createOwner(app);
    const url = `/businesses/${owner.businessId}/shop-intelligence/policy`;
    expect(
      (await request(app, "GET", `/businesses/${owner.businessId}/shop-intelligence`, owner.cookie))
        .status
    ).toBe(403);
    expect((await request(app, "GET", url, owner.cookie)).status).toBe(403);
    expect((await request(app, "PUT", url, owner.cookie, { monthlyBudgetMinor: 100 })).status).toBe(
      403
    );
    await app.close();
  });
  it("keeps budgets private, validates amounts and restores persisted policy", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const first = await createOwner(app);
    const second = await createOwner(app);
    const url = `/businesses/${first.businessId}/shop-intelligence/policy`;
    expect(store.snapshot().shopIntelligencePolicies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ businessId: first.businessId, monthlyBudgetMinor: 0 }),
        expect.objectContaining({ businessId: second.businessId, monthlyBudgetMinor: 0 })
      ])
    );
    const legacy = createCp2Store();
    legacy.hydrateSnapshot({ ...store.snapshot(), shopIntelligencePolicies: undefined });
    expect(legacy.snapshot().shopIntelligencePolicies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ businessId: first.businessId, monthlyBudgetMinor: 0 })
      ])
    );
    expect(await ok(app, "GET", url, first.cookie)).toMatchObject({
      monthlyBudgetMinor: 0,
      currency: "KES",
      automaticLearningAuthorized: false,
      trainingAvailable: false
    });
    expect((await request(app, "GET", url, second.cookie)).status).toBe(403);
    expect((await request(app, "GET", url, undefined)).status).toBe(401);
    const manager = await signUp(app);
    addMember(store, first.businessId, manager.userId, "manager");
    expect((await request(app, "GET", url, manager.cookie)).status).toBe(403);
    expect(
      (await request(app, "PUT", url, manager.cookie, { monthlyBudgetMinor: 500 })).status
    ).toBe(403);
    expect(
      (await request(app, "PUT", url, second.cookie, { monthlyBudgetMinor: 500 })).status
    ).toBe(403);
    for (const amount of [-1, 1.5, 100000001, "500"]) {
      expect(
        (await request(app, "PUT", url, first.cookie, { monthlyBudgetMinor: amount })).status
      ).toBe(400);
    }
    expect(
      (
        await request(app, "PUT", url, first.cookie, {
          monthlyBudgetMinor: 500,
          automaticLearningAuthorized: "true"
        })
      ).status
    ).toBe(400);
    const summaryUrl = `/businesses/${first.businessId}/shop-intelligence`;
    const summaryBefore = await ok<{ agent: { id: string }; profileModel: { id: string } }>(
      app,
      "GET",
      summaryUrl,
      first.cookie
    );
    expect(summaryBefore.agent.id).toBeTruthy();
    expect(summaryBefore.profileModel.id).toBe(defaultAiModelId);
    expect((await request(app, "GET", summaryUrl, second.cookie)).status).toBe(403);
    const beforePolicy = store.snapshot();
    expect(
      await ok(app, "PUT", url, first.cookie, {
        monthlyBudgetMinor: 500,
        automaticLearningAuthorized: true
      })
    ).toMatchObject({
      monthlyBudgetMinor: 500,
      automaticLearningAuthorized: true,
      trainingAvailable: false
    });
    expect(store.snapshot().shopIntelligencePolicies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          businessId: first.businessId,
          monthlyBudgetMinor: 500,
          automaticLearningAuthorized: true
        })
      ])
    );
    const summaryAfter = await ok<{ agent: { id: string }; profileModel: { id: string } }>(
      app,
      "GET",
      summaryUrl,
      first.cookie
    );
    expect(summaryAfter.agent).toEqual(summaryBefore.agent);
    expect(summaryAfter.profileModel).toEqual(summaryBefore.profileModel);
    const snapshot = store.snapshot();
    expect(snapshot.agentProfiles).toEqual(beforePolicy.agentProfiles);
    expect(snapshot.activeAiModels).toEqual(beforePolicy.activeAiModels);
    expect(snapshot.nativeRuntimeBindings).toEqual(beforePolicy.nativeRuntimeBindings);
    const restored = createCp2Store();
    restored.hydrateSnapshot(snapshot);
    expect(restored.snapshot().shopIntelligencePolicies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          businessId: first.businessId,
          monthlyBudgetMinor: 500,
          automaticLearningAuthorized: true
        })
      ])
    );
    const corrupted = createCp2Store();
    corrupted.hydrateSnapshot({
      ...snapshot,
      shopIntelligencePolicies: snapshot.shopIntelligencePolicies?.map((policy) =>
        policy.businessId === first.businessId
          ? { ...policy, authorizationUpdatedByUserId: null }
          : policy
      )
    });
    expect(
      corrupted.getShopIntelligencePolicy({
        sessionId: first.cookie.split("=")[1] ?? null,
        businessId: first.businessId
      }).automaticLearningAuthorized
    ).toBe(false);
    expect(
      snapshot.auditEvents.some((entry) => entry.type === "shop_intelligence.budget_updated")
    ).toBe(true);
    expect(
      snapshot.auditEvents.some((entry) => entry.type === "shop_intelligence.authorization_updated")
    ).toBe(true);
    expect(
      await ok(app, "PUT", url, first.cookie, {
        monthlyBudgetMinor: 500,
        automaticLearningAuthorized: false
      })
    ).toMatchObject({ automaticLearningAuthorized: false, trainingAvailable: false });
    await app.close();
  });
});
