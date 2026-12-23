import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import type { Pool as PgPool } from "pg";
import { buildApi } from "../services/api/src/app";
import { createPostgresCp2Store } from "../services/api/src/cp2/postgres-store";
import { createPostgresShopIntelligenceFoundationRepository } from "../services/api/src/cp2/domains/shop-intelligence/foundation-records";
import { createOwner, ok, request } from "./fixtures/fulfillment-test-helpers";

const databaseUrl = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const { Pool } = createRequire(new URL("../services/api/package.json", import.meta.url))("pg") as {
  Pool: typeof PgPool;
};
const describePostgres = databaseUrl === undefined ? describe.skip : describe;

describePostgres("shop intelligence policy PostgreSQL persistence", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("persists a teacher recommendation audit across a restart", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_ENABLED", "true");
    let store = await createPostgresCp2Store({
      databaseUrl: databaseUrl ?? "",
      shopIntelligenceTeacherGenerator: {
        modelId: "test-local",
        provider: "LOCAL_TEST",
        async generate() {
          return JSON.stringify({
            recommendations: [
              {
                taskKey: null,
                suggestion: "Review a workflow.",
                rationale: "Unverified hypothesis."
              }
            ]
          });
        }
      }
    });
    let app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
    const owner = await createOwner(app, "Teacher audit shop");
    try {
      const result = await ok<{ id: string }>(
        app,
        "POST",
        `/businesses/${owner.businessId}/shop-intelligence/teacher/recommendations`,
        owner.cookie,
        { focus: "MAINTENANCE", shareTaskMetadata: true }
      );
      await app.close();
      await store.close();
      store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
      const audit = store
        .snapshot()
        .auditEvents.filter(
          (event) =>
            event.type === "shop_intelligence.teacher_recommendations_created" &&
            event.aggregateId === owner.businessId
        );
      expect(audit).toHaveLength(1);
      expect(audit[0]?.payload).toMatchObject({
        recommendationId: result.id,
        focus: "MAINTENANCE",
        recommendationCount: 1
      });
      expect(JSON.stringify(audit)).not.toContain("Review a workflow");
    } finally {
      await app.close();
      await store.close();
    }
  }, 60_000);
  it("persists owner-scoped foundation metadata without activating a lifecycle", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const pool = new Pool({ connectionString: databaseUrl });
    const repository = createPostgresShopIntelligenceFoundationRepository(pool);
    let store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    let app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
    try {
      const owner = await createOwner(app, "Foundation records shop");
      const other = await createOwner(app, "Other foundation records shop");
      await expect(
        pool.query(
          "insert into cp2_shop_intelligence_foundation_records (id, business_id, created_by_user_id, record_type, data, created_at) values ($1, $2, $3, $4, $5::jsonb, now())",
          [
            "invalid-type",
            owner.businessId,
            owner.userId,
            "READINESS",
            JSON.stringify({ type: null })
          ]
        )
      ).rejects.toThrow();
      await expect(
        repository.append(owner.businessId, other.userId, {
          type: "TEACHER_ASSIGNMENT",
          modelId: "test-model",
          provider: "test",
          source: "OWNER"
        })
      ).rejects.toThrow("owner membership");
      const created = await repository.append(owner.businessId, owner.userId, {
        type: "READINESS",
        taskVersionId: "test-task",
        mode: "INITIAL",
        verifiedExamples: 0,
        readinessPercent: null
      });
      await repository.append(other.businessId, other.userId, {
        type: "TEACHER_ASSIGNMENT",
        modelId: "test-model",
        provider: "test",
        source: "OWNER"
      });
      await expect(
        pool.query(
          "update cp2_shop_intelligence_foundation_records set data = data where id = $1",
          [created.id]
        )
      ).rejects.toThrow();
      await app.close();
      await store.close();
      store = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      app = buildApi({ cp2: { store }, mutationPersistenceFlush: () => store.flush() });
      const url = `/businesses/${owner.businessId}/shop-intelligence/records`;
      expect(await ok(app, "GET", url, owner.cookie)).toMatchObject({
        records: [{ id: created.id, businessId: owner.businessId, data: { type: "READINESS" } }]
      });
      expect((await request(app, "GET", url, other.cookie)).status).toBe(403);
      expect(
        (
          await ok<{ records: unknown[] }>(
            app,
            "GET",
            `/businesses/${other.businessId}/shop-intelligence/records`,
            other.cookie
          )
        ).records
      ).toHaveLength(1);
    } finally {
      await app.close();
      await store.close();
      await pool.end();
    }
  }, 60_000);
  it("purges unseen audit events when an account is deleted by a stale store", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const firstStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const firstApp = buildApi({
      cp2: { store: firstStore },
      mutationPersistenceFlush: () => firstStore.flush()
    });
    const owner = await createOwner(firstApp, "Audit purge shop");
    await firstStore.flush();
    const staleStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const url = `/businesses/${owner.businessId}/shop-intelligence/tasks`;
      expect(
        (
          await request(firstApp, "POST", url, owner.cookie, {
            taskKey: "customer.enquiry",
            version: 1,
            description: "Interpret enquiries",
            risk: "LOW",
            inputSchema: { type: "object" },
            outputSchema: { type: "object" }
          })
        ).status
      ).toBe(201);
      const repository = createPostgresShopIntelligenceFoundationRepository(pool);
      await repository.append(owner.businessId, owner.userId, {
        type: "TEACHER_ASSIGNMENT",
        modelId: "test-model",
        provider: "test",
        source: "OWNER"
      });
      const now = new Date();
      staleStore.requestAccountDeletion({
        sessionId: owner.cookie.split("=")[1] ?? null,
        businessId: owner.businessId,
        deletion: { confirmation: "DELETE", reason: "Disposable test" },
        now
      });
      await staleStore.flush();
      const result = await staleStore.purgeExpiredAccountDeletions(
        new Date(now.getTime() + 40 * 86400000)
      );
      expect(result.completed).toBe(1);
      await staleStore.flush();
      expect(
        (
          await request(
            firstApp,
            "GET",
            `/businesses/${owner.businessId}/shop-intelligence/records`,
            owner.cookie
          )
        ).status
      ).toBe(403);
      expect((await request(firstApp, "GET", url, owner.cookie)).status).toBe(403);
      expect(
        (
          await request(
            firstApp,
            "GET",
            `/businesses/${owner.businessId}/shop-intelligence/policy`,
            owner.cookie
          )
        ).status
      ).toBe(403);
      expect(
        (
          await request(
            firstApp,
            "GET",
            `/businesses/${owner.businessId}/shop-intelligence`,
            owner.cookie
          )
        ).status
      ).toBe(403);
      await expect(repository.list(owner.businessId, owner.userId)).rejects.toThrow();
      expect(
        (
          await pool.query(
            "select id from cp2_shop_intelligence_foundation_records where business_id = $1",
            [owner.businessId]
          )
        ).rows
      ).toEqual([]);
      expect(
        (
          await request(firstApp, "POST", url, owner.cookie, {
            taskKey: "customer.enquiry",
            version: 2,
            description: "Interpret enquiries",
            risk: "LOW",
            inputSchema: { type: "object" },
            outputSchema: { type: "object" }
          })
        ).status
      ).toBe(403);
      const restored = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      try {
        expect(
          (restored.snapshot().shopIntelligenceTaskDrafts ?? []).filter(
            (task) => task.businessId === owner.businessId
          )
        ).toHaveLength(0);
        expect(
          restored.snapshot().auditEvents.filter((event) => event.aggregateId === owner.businessId)
        ).toHaveLength(0);
      } finally {
        await restored.close();
      }
    } finally {
      await firstApp.close();
      await firstStore.close();
      await staleStore.close();
      await pool.end();
    }
  }, 60_000);
  it("does not acknowledge duplicate versions from stale stores", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const firstStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const firstApp = buildApi({
      cp2: { store: firstStore },
      mutationPersistenceFlush: () => firstStore.flush()
    });
    const owner = await createOwner(firstApp, "Duplicate task shop");
    await firstStore.flush();
    const secondStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const secondApp = buildApi({
      cp2: { store: secondStore },
      mutationPersistenceFlush: () => secondStore.flush()
    });
    const url = `/businesses/${owner.businessId}/shop-intelligence/tasks`;
    const body = {
      taskKey: "customer.enquiry",
      version: 1,
      description: "Interpret enquiries",
      risk: "LOW",
      inputSchema: { type: "object" },
      outputSchema: { type: "object" }
    };
    try {
      const first = await request<{ id: string }>(firstApp, "POST", url, owner.cookie, body);
      expect(first.status).toBe(201);
      expect((await request(secondApp, "POST", url, owner.cookie, body)).status).toBe(409);
      const recovered = await ok<{ tasks: Array<{ id: string }> }>(
        secondApp,
        "GET",
        url,
        owner.cookie
      );
      expect(recovered.tasks.map((task) => task.id)).toEqual([first.body.id]);
      expect((await request(secondApp, "POST", url, owner.cookie, body)).status).toBe(409);
      expect(
        (await request(secondApp, "POST", url, owner.cookie, { ...body, version: 2 })).status
      ).toBe(201);
      const restored = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      try {
        expect(
          (restored.snapshot().shopIntelligenceTaskDrafts ?? []).filter(
            (task) => task.businessId === owner.businessId
          )
        ).toHaveLength(2);
        expect(
          restored
            .snapshot()
            .auditEvents.filter(
              (event) =>
                event.type === "shop_intelligence.task_draft_created" &&
                event.aggregateId === owner.businessId
            )
        ).toHaveLength(2);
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
  it("preserves task drafts created by different stores from stale snapshots", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const firstStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const firstApp = buildApi({
      cp2: { store: firstStore },
      mutationPersistenceFlush: () => firstStore.flush()
    });
    const ownerA = await createOwner(firstApp, "First task shop");
    const ownerB = await createOwner(firstApp, "Second task shop");
    await firstStore.flush();
    const secondStore = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
    const secondApp = buildApi({
      cp2: { store: secondStore },
      mutationPersistenceFlush: () => secondStore.flush()
    });
    const body = {
      taskKey: "customer.enquiry",
      version: 1,
      description: "Interpret enquiries",
      risk: "LOW",
      inputSchema: { type: "object" },
      outputSchema: { type: "object" }
    };
    try {
      const urlA = `/businesses/${ownerA.businessId}/shop-intelligence/tasks`;
      const urlB = `/businesses/${ownerB.businessId}/shop-intelligence/tasks`;
      expect((await request(firstApp, "POST", urlA, ownerA.cookie, body)).status).toBe(201);
      expect((await request(secondApp, "POST", urlB, ownerB.cookie, body)).status).toBe(201);
      const restored = await createPostgresCp2Store({ databaseUrl: databaseUrl ?? "" });
      try {
        const snapshot = restored.snapshot().shopIntelligenceTaskDrafts ?? [];
        expect(snapshot.filter((task) => task.businessId === ownerA.businessId)).toHaveLength(1);
        expect(snapshot.filter((task) => task.businessId === ownerB.businessId)).toHaveLength(1);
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
