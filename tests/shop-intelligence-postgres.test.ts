import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createPostgresCp2Store } from "../services/api/src/cp2/postgres-store";
import { createOwner, ok } from "./fixtures/fulfillment-test-helpers";

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const describePostgres = databaseUrl === undefined ? describe.skip : describe;

describePostgres("shop intelligence policy PostgreSQL persistence", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("persists a budget through the write route and restores it after a store restart", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    let store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    let app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
    const owner = await createOwner(app, "Intelligence persistence test");
    const url = `/businesses/${owner.businessId}/shop-intelligence/policy`;
    try {
      await ok(app, "PUT", url, owner.cookie, { monthlyBudgetMinor: 12345 });
      await store.flush();
      await app.close();
      await store.close();
      store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
      expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
        monthlyBudgetMinor: 12345,
        trainingAvailable: false
      });
    } finally {
      await app.close();
      await store.close();
    }
  }, 60_000);
});
