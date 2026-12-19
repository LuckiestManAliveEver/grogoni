import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createPostgresCp2Store } from "../services/api/src/cp2/postgres-store";
import { createOwner, ok, request } from "./fixtures/fulfillment-test-helpers";

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const describePostgres = databaseUrl === undefined ? describe.skip : describe;

describePostgres("shop intelligence policy PostgreSQL persistence", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("preserves different shops' budgets when two stores started from the same snapshot", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const firstStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const firstApp = buildApi({
      cp2: { store: firstStore },
      mutationPersistenceFlush: () => firstStore.flush()
    });
    const ownerA = await createOwner(firstApp, "First intelligence shop");
    const ownerB = await createOwner(firstApp, "Second intelligence shop");
    await firstStore.flush();
    const secondStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const secondApp = buildApi({
      cp2: { store: secondStore },
      mutationPersistenceFlush: () => secondStore.flush()
    });
    try {
      await ok(
        firstApp,
        "PUT",
        `/businesses/${ownerA.businessId}/shop-intelligence/policy`,
        ownerA.cookie,
        { monthlyBudgetMinor: 111 }
      );
      await firstStore.flush();
      await ok(
        secondApp,
        "PUT",
        `/businesses/${ownerB.businessId}/shop-intelligence/policy`,
        ownerB.cookie,
        { monthlyBudgetMinor: 222 }
      );
      await secondStore.flush();
      const restored = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      try {
        expect(
          restored.getShopIntelligencePolicy({
            sessionId: ownerA.cookie.split("=")[1] ?? null,
            businessId: ownerA.businessId
          }).monthlyBudgetMinor
        ).toBe(111);
        expect(
          restored.getShopIntelligencePolicy({
            sessionId: ownerB.cookie.split("=")[1] ?? null,
            businessId: ownerB.businessId
          }).monthlyBudgetMinor
        ).toBe(222);
      } finally {
        await restored.close();
      }
    } finally {
      await firstApp.close();
      await secondApp.close();
      await firstStore.close();
      await secondStore.close();
    }
  }, 60_000);

  it("persists a budget through the write route and restores it after a store restart", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    let store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    let app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
    const owner = await createOwner(app, "Intelligence persistence test");
    const url = `/businesses/${owner.businessId}/shop-intelligence/policy`;
    try {
      await ok(app, "PUT", url, owner.cookie, {
        monthlyBudgetMinor: 12345,
        automaticLearningAuthorized: true
      });
      await store.flush();
      await app.close();
      await store.close();
      store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
      expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
        monthlyBudgetMinor: 12345,
        automaticLearningAuthorized: true,
        trainingAvailable: false
      });
    } finally {
      await app.close();
      await store.close();
    }
  }, 60_000);

  it("persists an inert task draft through a store restart", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    let store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    let app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
    const owner = await createOwner(app, "Task draft persistence test");
    const url = `/businesses/${owner.businessId}/shop-intelligence/tasks`;
    try {
      const created = await request(app, "POST", url, owner.cookie, {
        taskKey: "customer.enquiry",
        version: 1,
        description: "Interpret enquiries",
        risk: "LOW",
        inputSchema: { type: "object" },
        outputSchema: { type: "object" }
      });
      expect(created.status).toBe(201);
      await store.flush();
      await app.close();
      await store.close();
      store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
      expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
        tasks: [{ taskKey: "customer.enquiry", version: 1, status: "DRAFT" }]
      });
    } finally {
      await app.close();
      await store.close();
    }
  }, 60_000);
});
