import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ShopIntelligenceFoundationData,
  ShopIntelligenceFoundationRecord
} from "@grogoni/shared-types";
import { buildApi } from "../services/api/src/app";
import { createCp2Store } from "../services/api/src/cp2/store";
import {
  type ShopIntelligenceFoundationRepository,
  validateFoundationData
} from "../services/api/src/cp2/domains/shop-intelligence/foundation-records";
import { addMember, createOwner, ok, request, signUp } from "./fixtures/fulfillment-test-helpers";

const entries: ShopIntelligenceFoundationData[] = [
  {
    type: "READINESS",
    taskVersionId: "task-1",
    mode: "INITIAL",
    verifiedExamples: 0,
    readinessPercent: null
  },
  {
    type: "TRAINING_JOB",
    taskVersionId: "task-1",
    datasetVersionId: "dataset-1",
    provider: "test",
    providerRunId: null,
    status: "CREATED"
  },
  {
    type: "LEARNING_CURVE",
    taskVersionId: "task-1",
    evaluationRunId: "eval-1",
    verifiedExamples: 4,
    metric: "accuracy",
    value: 0.5
  },
  { type: "TEACHER_ASSIGNMENT", modelId: "model-1", provider: "test", source: "OWNER" },
  {
    type: "MODEL_DEPLOYMENT",
    artifactId: "artifact-1",
    runtimeBindingId: "binding-1",
    state: "CANDIDATE"
  },
  {
    type: "MODEL_HEALTH",
    deploymentId: "deployment-1",
    evaluationRunId: "eval-1",
    sampleCount: 4,
    status: "UNKNOWN"
  },
  {
    type: "MAINTENANCE",
    deploymentId: "deployment-1",
    kind: "REVIEW",
    status: "REQUESTED",
    reasonCode: "test"
  }
];

describe("shop intelligence foundation metadata", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("validates bounded, exact metadata and exposes only the owner's records", async () => {
    vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "true");
    const records: ShopIntelligenceFoundationRecord[] = [];
    const repository: ShopIntelligenceFoundationRepository = {
      async assertOwner() {},
      async append(businessId, actorId, data) {
        const record = {
          id: String(records.length),
          businessId,
          createdByUserId: actorId,
          createdAt: new Date().toISOString(),
          data
        };
        records.push(record);
        return record;
      },
      async list(businessId) {
        return records.filter((record) => record.businessId === businessId);
      }
    };
    const store = createCp2Store({ shopIntelligenceFoundationRecords: repository });
    const app = buildApi({ cp2: { store } });
    try {
      const owner = await createOwner(app);
      const other = await createOwner(app);
      const manager = await signUp(app);
      addMember(store, owner.businessId, manager.userId, "manager");
      for (const entry of entries) {
        expect(validateFoundationData(entry)).toBe(true);
        await repository.append(owner.businessId, owner.userId, entry);
      }
      expect(validateFoundationData({ ...entries[0], verifiedExamples: -1 })).toBe(false);
      expect(validateFoundationData({ ...entries[0], readinessPercent: 101 })).toBe(false);
      expect(validateFoundationData({ ...entries[0], privateExample: "data" })).toBe(false);
      expect(validateFoundationData({ ...entries[0], taskVersionId: " ".repeat(5) })).toBe(false);
      const url = `/businesses/${owner.businessId}/shop-intelligence/records`;
      const response = await ok<{ records: unknown[] }>(app, "GET", url, owner.cookie);
      expect(response.records).toHaveLength(7);
      expect((await request(app, "GET", url, other.cookie)).status).toBe(403);
      expect((await request(app, "GET", url, manager.cookie)).status).toBe(403);
      expect((await request(app, "GET", url)).status).toBe(401);
      expect(
        await ok(
          app,
          "GET",
          `/businesses/${other.businessId}/shop-intelligence/records`,
          other.cookie
        )
      ).toEqual({ records: [] });
      expect((await request(app, "POST", url, owner.cookie, entries[0])).status).toBe(404);
      vi.stubEnv("SHOP_INTELLIGENCE_ENABLED", "false");
      expect((await request(app, "GET", url, owner.cookie)).status).toBe(403);
    } finally {
      await app.close();
    }
  });
});
