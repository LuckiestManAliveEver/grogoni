import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { Cp2Error } from "../../cp2-error.js";
import type {
  ShopIntelligenceFoundationData,
  ShopIntelligenceFoundationRecord
} from "@grogoni/shared-types";

export interface ShopIntelligenceFoundationRepository {
  assertOwner(businessId: string, actorId: string): Promise<void>;
  append(
    businessId: string,
    actorId: string,
    data: ShopIntelligenceFoundationData
  ): Promise<ShopIntelligenceFoundationRecord>;
  list(businessId: string, actorId: string): Promise<ShopIntelligenceFoundationRecord[]>;
}

// Only bounded identifiers and numbers are accepted. This store is not for examples or weights.
const shapes: Record<
  ShopIntelligenceFoundationData["type"],
  Record<string, "id" | "nullableId" | "count" | "percent" | "number" | readonly string[]>
> = {
  READINESS: {
    taskVersionId: "id",
    mode: ["INITIAL", "RETRAINING"],
    verifiedExamples: "count",
    readinessPercent: "percent"
  },
  TRAINING_JOB: {
    taskVersionId: "id",
    datasetVersionId: "id",
    provider: "id",
    providerRunId: "nullableId",
    status: ["CREATED", "QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"]
  },
  LEARNING_CURVE: {
    taskVersionId: "id",
    evaluationRunId: "id",
    verifiedExamples: "count",
    metric: "id",
    value: "number"
  },
  TEACHER_ASSIGNMENT: { modelId: "id", provider: "id", source: ["DEFAULT", "OWNER"] },
  MODEL_DEPLOYMENT: {
    artifactId: "id",
    runtimeBindingId: "id",
    state: ["CANDIDATE", "SHADOW", "CANARY", "ACTIVE", "ROLLED_BACK", "RETIRED"]
  },
  MODEL_HEALTH: {
    deploymentId: "id",
    evaluationRunId: "id",
    sampleCount: "count",
    status: ["HEALTHY", "DEGRADED", "UNKNOWN"]
  },
  MAINTENANCE: {
    deploymentId: "id",
    kind: ["REVIEW", "RETRAIN", "ROLLBACK"],
    status: ["REQUESTED", "COMPLETED", "FAILED"],
    reasonCode: "id"
  }
};

export function validateFoundationData(value: unknown): value is ShopIntelligenceFoundationData {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  if (typeof data.type !== "string" || !Object.hasOwn(shapes, data.type)) return false;
  const shape = shapes[data.type as ShopIntelligenceFoundationData["type"]];
  if (Object.keys(data).length !== Object.keys(shape).length + 1) return false;
  const id = (item: unknown) =>
    typeof item === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/u.test(item);
  return Object.entries(shape).every(([key, rule]) => {
    const item = data[key];
    if (Array.isArray(rule)) return typeof item === "string" && rule.includes(item);
    if (rule === "id") return id(item);
    if (rule === "nullableId") return item === null || id(item);
    if (rule === "count")
      return typeof item === "number" && Number.isSafeInteger(item) && item >= 0;
    if (rule === "percent")
      return (
        item === null ||
        (typeof item === "number" && Number.isFinite(item) && item >= 0 && item <= 100)
      );
    return typeof item === "number" && Number.isFinite(item);
  });
}

function newRecord(
  businessId: string,
  actorId: string,
  data: ShopIntelligenceFoundationData
): ShopIntelligenceFoundationRecord {
  if (!businessId || !actorId || !validateFoundationData(data))
    throw new Error("Invalid shop intelligence foundation metadata");
  return {
    id: randomUUID(),
    businessId,
    createdByUserId: actorId,
    createdAt: new Date().toISOString(),
    data: structuredClone(data)
  };
}

/** Internal persistence only. Callers must authorize and verify referenced resources. */
export function createPostgresShopIntelligenceFoundationRepository(
  pool: Pool
): ShopIntelligenceFoundationRepository {
  return {
    async assertOwner(businessId, actorId) {
      const result = await pool.query<{ authorized: boolean }>(
        "select exists (select 1 from cp2_memberships where business_id = $1 and user_id = $2 and record->>'role' = 'owner') as authorized",
        [businessId, actorId]
      );
      if (result.rows[0]?.authorized !== true)
        throw new Cp2Error(
          403,
          "SHOP_INTELLIGENCE_OWNER_REQUIRED",
          "Shop owner access is required."
        );
    },
    async append(businessId, actorId, data) {
      const record = newRecord(businessId, actorId, data);
      const result = await pool.query(
        `insert into cp2_shop_intelligence_foundation_records (id, business_id, created_by_user_id, record_type, data, created_at)
         select $1, $2, $3, $4, $5::jsonb, $6
         where exists (select 1 from cp2_memberships where business_id = $2 and user_id = $3 and record->>'role' = 'owner')
         returning id`,
        [record.id, businessId, actorId, data.type, JSON.stringify(data), record.createdAt]
      );
      if (result.rowCount !== 1) throw new Error("Shop intelligence owner membership required");
      return record;
    },
    async list(businessId, actorId) {
      const result = await pool.query<{
        authorized: boolean;
        id: string | null;
        business_id: string | null;
        created_by_user_id: string | null;
        created_at: Date | null;
        data: unknown;
      }>(
        `with owner_access as (
           select exists (select 1 from cp2_memberships where business_id = $1 and user_id = $2 and record->>'role' = 'owner') as authorized
         )
         select owner_access.authorized, records.id, records.business_id, records.created_by_user_id, records.created_at, records.data
         from owner_access
         left join lateral (select id, business_id, created_by_user_id, created_at, data from cp2_shop_intelligence_foundation_records where business_id = $1 order by created_at desc, id desc limit 100) records on owner_access.authorized`,
        [businessId, actorId]
      );
      if (result.rows[0]?.authorized !== true)
        throw new Cp2Error(
          403,
          "SHOP_INTELLIGENCE_OWNER_REQUIRED",
          "Shop owner access is required."
        );
      return result.rows
        .filter((row) => row.id !== null)
        .map((row) => {
          if (!validateFoundationData(row.data))
            throw new Error("Invalid persisted shop intelligence foundation metadata");
          if (!row.id || !row.business_id || !row.created_by_user_id || !row.created_at)
            throw new Error("Invalid persisted shop intelligence foundation record");
          return {
            id: row.id,
            businessId: row.business_id,
            createdByUserId: row.created_by_user_id,
            createdAt: row.created_at.toISOString(),
            data: row.data
          };
        });
    }
  };
}
