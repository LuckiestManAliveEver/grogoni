import type { AuthenticatedActorView } from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";
import { Cp2Error } from "../../cp2-error.js";
import { createShopTaskDraft, isShopTaskDraft, type ShopTaskDraft } from "./task-registry.js";
import type { ShopIntelligenceFoundationRepository } from "./foundation-records.js";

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
