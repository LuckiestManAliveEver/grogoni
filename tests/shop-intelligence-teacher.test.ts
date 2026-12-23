import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import {
  localShopTeacherFromEnvironment,
  type ShopTeacherGenerator
} from "../services/api/src/cp2/domains/shop-intelligence/teacher-service";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

describe("shop intelligence local teacher", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("uses only loopback for the local model and bounds the request", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_MODEL", "qwen2.5:0.5b");
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_PORT", "11435");
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: { content: '{"recommendations":[]}' } }), {
          status: 200
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const generator = localShopTeacherFromEnvironment();
    expect(await generator.generate({ focus: "MAINTENANCE", context: { tasks: [] } })).toBe(
      '{"recommendations":[]}'
    );
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:11435/api/chat");
    expect(options).toMatchObject({ method: "POST", redirect: "error", credentials: "omit" });
    expect(JSON.parse(String(options.body))).toMatchObject({
      model: "qwen2.5:0.5b",
      stream: false,
      format: "json",
      options: { num_predict: 256 }
    });
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_PORT", "localhost:11435");
    expect(() => localShopTeacherFromEnvironment()).toThrow();
  });

  it("rejects concurrent requests and rechecks the owner after inference", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_ENABLED", "true");
    let release!: (value: string) => void;
    let reportStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      reportStarted = resolve;
    });
    const generator: ShopTeacherGenerator = {
      provider: "LOCAL_TEST",
      modelId: "test-local",
      async generate() {
        reportStarted();
        return new Promise<string>((resolve) => {
          release = resolve;
        });
      }
    };
    const store = createCp2Store({ shopIntelligenceTeacherGenerator: generator });
    const app = buildApi({ cp2: { store } });
    try {
      const owner = await createOwner(app);
      const url = `/businesses/${owner.businessId}/shop-intelligence/teacher/recommendations`;
      const body = { focus: "MAINTENANCE", shareTaskMetadata: true };
      const first = request(app, "POST", url, owner.cookie, body);
      await started;
      expect((await request(app, "POST", url, owner.cookie, body)).status).toBe(429);
      store.logout(owner.cookie.split("=")[1] ?? null);
      release('{"recommendations":[]}');
      expect((await first).status).toBe(401);
      expect(
        store
          .snapshot()
          .auditEvents.some(
            (event) => event.type === "shop_intelligence.teacher_recommendations_created"
          )
      ).toBe(false);
    } finally {
      await app.close();
    }
  });
  it("isolates task metadata, requires owner opt-in, and audits validated advisory responses", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_ENABLED", "true");
    const seen: unknown[] = [];
    const generator: ShopTeacherGenerator = {
      provider: "LOCAL_TEST",
      modelId: "test-local",
      async generate({ context, focus }) {
        seen.push({ context, focus });
        return JSON.stringify({
          recommendations: [
            {
              taskKey: context.tasks[0]?.taskKey ?? null,
              suggestion: "Review this draft.",
              rationale: "This is a hypothesis."
            }
          ]
        });
      }
    };
    const store = createCp2Store({ shopIntelligenceTeacherGenerator: generator });
    const app = buildApi({ cp2: { store } });
    try {
      const first = await createOwner(app);
      const second = await createOwner(app);
      const manager = await signUp(app);
      addMember(store, first.businessId, manager.userId, "manager");
      const create = (businessId: string, cookie: string, taskKey: string) =>
        request(app, "POST", `/businesses/${businessId}/shop-intelligence/tasks`, cookie, {
          taskKey,
          version: 1,
          description: "PRIVATE DESCRIPTION SHOULD NOT LEAVE",
          risk: "LOW",
          inputSchema: { private: "SECRET" },
          outputSchema: {}
        });
      expect((await create(first.businessId, first.cookie, "customer.enquiry")).status).toBe(201);
      expect((await create(second.businessId, second.cookie, "inventory.stock")).status).toBe(201);
      const urlA = `/businesses/${first.businessId}/shop-intelligence/teacher/recommendations`;
      const urlB = `/businesses/${second.businessId}/shop-intelligence/teacher/recommendations`;
      const body = { focus: "LEARNING_OPPORTUNITIES", shareTaskMetadata: true };
      expect((await request(app, "POST", urlA, second.cookie, body)).status).toBe(403);
      expect((await request(app, "POST", urlA, manager.cookie, body)).status).toBe(403);
      expect(
        (await request(app, "POST", urlA, first.cookie, { ...body, shareTaskMetadata: false }))
          .status
      ).toBe(400);
      expect(
        (await request(app, "POST", urlA, first.cookie, { ...body, customerData: "SECRET" })).status
      ).toBe(400);
      expect(seen).toHaveLength(0);
      const before = store.snapshot();
      const firstResult = await ok<{
        advisoryOnly: boolean;
        requiresReview: boolean;
        recommendations: Array<{ taskKey: string }>;
      }>(app, "POST", urlA, first.cookie, body);
      const secondResult = await ok<{ recommendations: Array<{ taskKey: string }> }>(
        app,
        "POST",
        urlB,
        second.cookie,
        body
      );
      expect(firstResult).toMatchObject({
        advisoryOnly: true,
        requiresReview: true,
        recommendations: [{ taskKey: "customer.enquiry" }]
      });
      expect(secondResult.recommendations[0]?.taskKey).toBe("inventory.stock");
      expect(JSON.stringify(seen)).not.toContain("PRIVATE DESCRIPTION");
      expect(JSON.stringify(seen)).not.toContain("SECRET");
      expect(seen).toEqual([
        {
          focus: "LEARNING_OPPORTUNITIES",
          context: { tasks: [{ taskKey: "customer.enquiry", version: 1, risk: "LOW" }] }
        },
        {
          focus: "LEARNING_OPPORTUNITIES",
          context: { tasks: [{ taskKey: "inventory.stock", version: 1, risk: "LOW" }] }
        }
      ]);
      const after = store.snapshot();
      expect(after.agentProfiles).toEqual(before.agentProfiles);
      expect(after.nativeRuntimeBindings).toEqual(before.nativeRuntimeBindings);
      const audit = after.auditEvents.filter(
        (event) => event.type === "shop_intelligence.teacher_recommendations_created"
      );
      expect(audit).toHaveLength(2);
      expect(audit[0]?.payload).toMatchObject({
        focus: "LEARNING_OPPORTUNITIES",
        modelId: "test-local",
        recommendationCount: 1,
        sha256: expect.stringMatching(/^[a-f0-9]{64}$/u)
      });
      expect(JSON.stringify(audit)).not.toContain("Review this draft");
      vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_ENABLED", "false");
      expect((await request(app, "POST", urlA, first.cookie, body)).status).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("rejects malformed output and task references outside the shop", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    vi.stubEnv("SHOP_INTELLIGENCE_TEACHER_ENABLED", "true");
    const generator: ShopTeacherGenerator = {
      provider: "LOCAL_TEST",
      modelId: "test-local",
      async generate() {
        return JSON.stringify({
          recommendations: [{ taskKey: "other.shop", suggestion: "Do this", rationale: "Reason" }]
        });
      }
    };
    const store = createCp2Store({ shopIntelligenceTeacherGenerator: generator });
    const app = buildApi({ cp2: { store } });
    try {
      const owner = await createOwner(app);
      const response = await request(
        app,
        "POST",
        `/businesses/${owner.businessId}/shop-intelligence/teacher/recommendations`,
        owner.cookie,
        { focus: "MODEL_WEAKNESSES", shareTaskMetadata: true }
      );
      expect(response.status).toBe(502);
      expect(
        store
          .snapshot()
          .auditEvents.some(
            (event) => event.type === "shop_intelligence.teacher_recommendations_created"
          )
      ).toBe(false);
    } finally {
      await app.close();
    }
  });
});
