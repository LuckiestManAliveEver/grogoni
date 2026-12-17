import type { AuthenticatedActorView } from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";
import { Cp2Error } from "../../cp2-error.js";

/** This policy is a spending limit, not authorization to train. Training is not yet available. */
export interface ShopIntelligencePolicy {
  id: string;
  businessId: string;
  monthlyBudgetMinor: number;
  currency: "KES";
  updatedByUserId: string | null;
  updatedAt: string | null;
}

interface Dependencies {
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
  constructor(private readonly deps: Dependencies) {}

  ensureDefault(businessId: string): void {
    if (!this.policies.has(businessId)) {
      this.policies.set(businessId, {
        id: businessId,
        businessId,
        monthlyBudgetMinor: 0,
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

  get(input: { sessionId: string | null; businessId: string; now?: Date }) {
    this.owner(input.sessionId, input.businessId, input.now ?? new Date());
    const policy = this.policies.get(input.businessId);
    return {
      businessId: input.businessId,
      monthlyBudgetMinor: policy?.monthlyBudgetMinor ?? 0,
      currency: "KES" as const,
      updatedAt: policy?.updatedAt ?? null,
      trainingAvailable: false as const
    };
  }

  set(input: {
    sessionId: string | null;
    businessId: string;
    monthlyBudgetMinor: unknown;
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
    const record: ShopIntelligencePolicy = {
      id: input.businessId,
      businessId: input.businessId,
      monthlyBudgetMinor: amount,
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
      payload: { monthlyBudgetMinor: amount, currency: "KES" }
    });
    return this.get(input);
  }

  hydrate(records: readonly ShopIntelligencePolicy[] | undefined): void {
    for (const record of records ?? []) {
      if (
        record.id === record.businessId &&
        record.currency === "KES" &&
        Number.isSafeInteger(record.monthlyBudgetMinor) &&
        record.monthlyBudgetMinor >= 0 &&
        record.monthlyBudgetMinor <= 100_000_000
      )
        this.policies.set(record.id, { ...record });
    }
  }
}
