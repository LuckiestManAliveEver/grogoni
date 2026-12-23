import type { AuthenticatedActorView } from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";
import { Cp2Error } from "../../cp2-error.js";
import { createShopTaskDraft, isShopTaskDraft, type ShopTaskDraft } from "./task-registry.js";
import type { ShopIntelligenceFoundationRepository } from "./foundation-records.js";
import { createHash, randomUUID } from "node:crypto";
import { buildTeacherContext } from "./teacher-context.js";
import { parseTeacherFocus, parseTeacherRecommendations } from "./teacher-policy.js";
import { localShopTeacherFromEnvironment, type ShopTeacherGenerator } from "./teacher-service.js";

/** Owner policy alone does not authorize individual data subjects' information or bypass other gates. */
export interface ShopIntelligencePolicy {
  id: string;
  businessId: string;
  monthlyBudgetMinor: number;
  automaticLearningAuthorized?: boolean;
  authorizationUpdatedAt?: string | null;
  authorizationUpdatedByUserId?: string | null;
  currency: "KES";
  updatedByUserId: string | null;
  updatedAt: string | null;
}

interface Dependencies {
  foundationRecords?: ShopIntelligenceFoundationRepository;
  teacherGenerator?: ShopTeacherGenerator;
  requireAuthorizedSession: (
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now?: Date
  ) => AuthenticatedActorView;
  requireOwnerMembership: (businessId: string, userId: string) => void;
  recordAuditEvent: (input: {
    type: string;
    aggregateType: string;
    aggregateId: string;
    actorId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  }) => void;
}

export class ShopIntelligenceDomain {
  readonly policies = new Map<string, ShopIntelligencePolicy>();
  readonly taskDrafts = new Map<string, ShopTaskDraft>();
  private readonly teacherInFlight = new Set<string>();
  constructor(private readonly deps: Dependencies) {}

  ensureDefault(businessId: string): void {
    if (!this.policies.has(businessId)) {
      this.policies.set(businessId, {
        id: businessId,
        businessId,
        monthlyBudgetMinor: 0,
        automaticLearningAuthorized: false,
        authorizationUpdatedAt: null,
        authorizationUpdatedByUserId: null,
        currency: "KES",
        updatedByUserId: null,
        updatedAt: null
      });
    }
  }

  private owner(sessionId: string | null, businessId: string, now: Date): string {
    const actor = this.deps.requireAuthorizedSession(sessionId, businessId, "business:write", now);
    this.deps.requireOwnerMembership(businessId, actor.user.id);
    return actor.user.id;
  }

  async assertCurrentOwner(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): Promise<void> {
    const actorId = this.owner(input.sessionId, input.businessId, input.now ?? new Date());
    await this.deps.foundationRecords?.assertOwner(input.businessId, actorId);
  }

  get(input: { sessionId: string | null; businessId: string; now?: Date }) {
    this.owner(input.sessionId, input.businessId, input.now ?? new Date());
    const policy = this.policies.get(input.businessId);
    return {
      businessId: input.businessId,
      monthlyBudgetMinor: policy?.monthlyBudgetMinor ?? 0,
      automaticLearningAuthorized: policy?.automaticLearningAuthorized === true,
      authorizationUpdatedAt: policy?.authorizationUpdatedAt ?? null,
      currency: "KES" as const,
      updatedAt: policy?.updatedAt ?? null,
      trainingAvailable: false as const
    };
  }

  set(input: {
    sessionId: string | null;
    businessId: string;
    monthlyBudgetMinor: unknown;
    automaticLearningAuthorized?: unknown;
    now?: Date;
  }) {
    const now = input.now ?? new Date();
    const userId = this.owner(input.sessionId, input.businessId, now);
    const amount = input.monthlyBudgetMinor;
    if (
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      amount > 100_000_000
    ) {
      throw new Cp2Error(
        400,
        "SHOP_INTELLIGENCE_INVALID_BUDGET",
        "The monthly budget must be a non-negative whole number of minor currency units."
      );
    }
    if (
      input.automaticLearningAuthorized !== undefined &&
      typeof input.automaticLearningAuthorized !== "boolean"
    ) {
      throw new Cp2Error(
        400,
        "SHOP_INTELLIGENCE_INVALID_AUTHORIZATION",
        "Automatic learning authorization must be true or false."
      );
    }
    const previous = this.policies.get(input.businessId);
    const oldAuthorization = previous?.automaticLearningAuthorized === true;
    const authorization = input.automaticLearningAuthorized ?? oldAuthorization;
    const authorizationChanged = authorization !== oldAuthorization;
    const record: ShopIntelligencePolicy = {
      id: input.businessId,
      businessId: input.businessId,
      monthlyBudgetMinor: amount,
      automaticLearningAuthorized: authorization as boolean,
      authorizationUpdatedAt: authorizationChanged
        ? now.toISOString()
        : (previous?.authorizationUpdatedAt ?? null),
      authorizationUpdatedByUserId: authorizationChanged
        ? userId
        : (previous?.authorizationUpdatedByUserId ?? null),
      currency: "KES",
      updatedByUserId: userId,
      updatedAt: now.toISOString()
    };
    this.policies.set(record.id, record);
    this.deps.recordAuditEvent({
      type: "shop_intelligence.budget_updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: userId,
      occurredAt: now.toISOString(),
      payload: {
        monthlyBudgetMinor: amount,
        currency: "KES",
        automaticLearningAuthorized: authorization
      }
    });
    if (authorizationChanged) {
      this.deps.recordAuditEvent({
        type: "shop_intelligence.authorization_updated",
        aggregateType: "business",
        aggregateId: input.businessId,
        actorId: userId,
        occurredAt: now.toISOString(),
        payload: { automaticLearningAuthorized: authorization }
      });
    }
    return this.get(input);
  }

  listTaskDrafts(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): ShopTaskDraft[] {
    this.owner(input.sessionId, input.businessId, input.now ?? new Date());
    return [...this.taskDrafts.values()]
      .filter((task) => task.businessId === input.businessId)
      .map((task) => structuredClone(task));
  }

  async listFoundationRecords(input: { sessionId: string | null; businessId: string; now?: Date }) {
    const actorId = this.owner(input.sessionId, input.businessId, input.now ?? new Date());
    if (!this.deps.foundationRecords)
      throw new Cp2Error(
        503,
        "SHOP_INTELLIGENCE_STORAGE_UNAVAILABLE",
        "Shop intelligence record storage is unavailable."
      );
    return this.deps.foundationRecords.list(input.businessId, actorId);
  }

  async requestTeacherRecommendations(input: {
    sessionId: string | null;
    businessId: string;
    focus: unknown;
    shareTaskMetadata: unknown;
  }) {
    const actorId = this.owner(input.sessionId, input.businessId, new Date());
    await this.deps.foundationRecords?.assertOwner(input.businessId, actorId);
    if (input.shareTaskMetadata !== true)
      throw new Cp2Error(
        400,
        "SHOP_TEACHER_CONSENT_REQUIRED",
        "Confirm sharing task metadata with the local teacher for this request."
      );
    const focus = parseTeacherFocus(input.focus);
    const context = buildTeacherContext(input.businessId, [...this.taskDrafts.values()]);
    const generator = this.deps.teacherGenerator ?? localShopTeacherFromEnvironment();
    if (this.teacherInFlight.has(input.businessId) || this.teacherInFlight.size >= 2)
      throw new Cp2Error(429, "SHOP_TEACHER_BUSY", "The local teacher is busy. Try again shortly.");
    this.teacherInFlight.add(input.businessId);
    let raw: string;
    try {
      raw = await generator.generate({ focus, context });
    } catch {
      throw new Cp2Error(503, "SHOP_TEACHER_UNAVAILABLE", "The local teacher is unavailable.");
    } finally {
      this.teacherInFlight.delete(input.businessId);
    }
    if (typeof raw !== "string")
      throw new Cp2Error(
        502,
        "SHOP_TEACHER_INVALID_OUTPUT",
        "The teacher returned an invalid recommendation."
      );
    const recommendations = parseTeacherRecommendations(raw, context);
    // Recheck the session and current database membership after the asynchronous model call.
    const currentActor = this.owner(input.sessionId, input.businessId, new Date());
    if (currentActor !== actorId)
      throw new Cp2Error(403, "SHOP_TEACHER_OWNER_CHANGED", "Shop owner access changed.");
    await this.deps.foundationRecords?.assertOwner(input.businessId, actorId);
    const id = randomUUID();
    const generatedAt = new Date().toISOString();
    const digest = createHash("sha256")
      .update(JSON.stringify({ focus, recommendations }))
      .digest("hex");
    this.deps.recordAuditEvent({
      type: "shop_intelligence.teacher_recommendations_created",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId,
      occurredAt: generatedAt,
      payload: {
        recommendationId: id,
        focus,
        modelId: generator.modelId,
        provider: generator.provider,
        recommendationCount: recommendations.length,
        sha256: digest
      }
    });
    return {
      id,
      generatedAt,
      focus,
      model: { id: generator.modelId, provider: generator.provider },
      evidence: "DRAFT_METADATA_ONLY" as const,
      advisoryOnly: true as const,
      requiresReview: true as const,
      recommendations
    };
  }

  createTaskDraft(input: {
    sessionId: string | null;
    businessId: string;
    taskKey: unknown;
    version: unknown;
    description: unknown;
    risk: unknown;
    inputSchema: unknown;
    outputSchema: unknown;
    now?: Date;
  }): ShopTaskDraft {
    const now = input.now ?? new Date();
    const actorId = this.owner(input.sessionId, input.businessId, now);
    const draft = createShopTaskDraft({ ...input, actorId, now });
    if (
      [...this.taskDrafts.values()].some(
        (task) =>
          task.businessId === draft.businessId &&
          task.taskKey === draft.taskKey &&
          task.version === draft.version
      )
    ) {
      throw new Cp2Error(409, "SHOP_TASK_VERSION_EXISTS", "This task version already exists.");
    }
    this.taskDrafts.set(draft.id, draft);
    this.deps.recordAuditEvent({
      type: "shop_intelligence.task_draft_created",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId,
      occurredAt: draft.createdAt,
      payload: { taskId: draft.id, taskKey: draft.taskKey, version: draft.version }
    });
    return structuredClone(draft);
  }

  hydrateTaskDrafts(
    records: readonly ShopTaskDraft[] | undefined,
    businessIds: ReadonlySet<string>
  ): void {
    for (const record of records ?? []) {
      if (isShopTaskDraft(record) && businessIds.has(record.businessId))
        this.taskDrafts.set(record.id, structuredClone(record));
    }
  }

  hydrate(records: readonly ShopIntelligencePolicy[] | undefined): void {
    for (const record of records ?? []) {
      if (
        record.id === record.businessId &&
        record.currency === "KES" &&
        (record.automaticLearningAuthorized === undefined ||
          typeof record.automaticLearningAuthorized === "boolean") &&
        (record.automaticLearningAuthorized !== true ||
          (typeof record.authorizationUpdatedByUserId === "string" &&
            record.authorizationUpdatedByUserId.trim().length > 0 &&
            typeof record.authorizationUpdatedAt === "string" &&
            Number.isFinite(Date.parse(record.authorizationUpdatedAt)))) &&
        Number.isSafeInteger(record.monthlyBudgetMinor) &&
        record.monthlyBudgetMinor >= 0 &&
        record.monthlyBudgetMinor <= 100_000_000
      )
        this.policies.set(record.id, { ...record });
    }
  }
}
