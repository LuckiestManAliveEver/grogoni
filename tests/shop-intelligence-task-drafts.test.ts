import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

describe("shop intelligence task drafts", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("denies draft access when the feature is disabled", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "false");
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    try {
      const owner = await createOwner(app);
      const url = `/businesses/${owner.businessId}/shop-intelligence/tasks`;
      expect((await request(app, "GET", url, owner.cookie)).status).toBe(403);
      expect((await request(app, "POST", url, owner.cookie, {})).status).toBe(403);
      expect(store.snapshot().shopIntelligenceTaskDrafts).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("keeps immutable drafts scoped to the owner and never activates submitted definitions", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const store = createCp2Store();
    const app = buildApi({ cp2: { store } });
    const first = await createOwner(app);
    const second = await createOwner(app);
    const manager = await signUp(app);
    addMember(store, first.businessId, manager.userId, "manager");
    const url = `/businesses/${first.businessId}/shop-intelligence/tasks`;
    const body = {
      taskKey: "customer.enquiry",
      version: 1,
      description: "Interpret enquiries",
      risk: "LOW",
      inputSchema: { type: "object" },
      outputSchema: { type: "object" },
      status: "ACTIVE"
    };
    expect((await request(app, "POST", url, second.cookie, body)).status).toBe(403);
    expect((await request(app, "POST", url, manager.cookie, body)).status).toBe(403);
    expect((await request(app, "POST", url, first.cookie, { ...body, version: 0 })).status).toBe(
      400
    );
    expect(
      (await request(app, "POST", url, first.cookie, { ...body, inputSchema: [] })).status
    ).toBe(400);
    const created = await request<{ id: string; status: string }>(
      app,
      "POST",
      url,
      first.cookie,
      body
    );
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("DRAFT");
    expect((await request(app, "POST", url, first.cookie, body)).status).toBe(409);
    const next = await request<{ status: string }>(app, "POST", url, first.cookie, {
      ...body,
      version: 2
    });
    expect(next.status).toBe(201);
    const list = await ok<{ tasks: Array<{ id: string; version: number }> }>(
      app,
      "GET",
      url,
      first.cookie
    );
    expect(list.tasks.map((task) => task.version)).toEqual([1, 2]);
    expect((await request(app, "GET", url, second.cookie)).status).toBe(403);
    expect(
      await ok(
        app,
        "GET",
        `/businesses/${second.businessId}/shop-intelligence/tasks`,
        second.cookie
      )
    ).toEqual({ tasks: [] });
    const restored = createCp2Store();
    restored.hydrateSnapshot(store.snapshot());
    expect(restored.snapshot().shopIntelligenceTaskDrafts).toHaveLength(2);
    const malformed = structuredClone(store.snapshot());
    malformed.shopIntelligenceTaskDrafts = [
      ...malformed.shopIntelligenceTaskDrafts!,
      { ...malformed.shopIntelligenceTaskDrafts![0]!, id: "bad-version", version: 0 },
      { ...malformed.shopIntelligenceTaskDrafts![0]!, id: "bad-actor", createdByUserId: "" },
      { ...malformed.shopIntelligenceTaskDrafts![0]!, id: "bad-date", createdAt: "invalid" },
      { ...malformed.shopIntelligenceTaskDrafts![0]!, id: "orphan", businessId: "missing" }
    ];
    const restoredMalformed = createCp2Store();
    restoredMalformed.hydrateSnapshot(malformed);
    expect(restoredMalformed.snapshot().shopIntelligenceTaskDrafts).toHaveLength(2);
    expect(
      store
        .snapshot()
        .auditEvents.filter((event) => event.type === "shop_intelligence.task_draft_created")
    ).toHaveLength(2);
    await app.close();
  });
});
