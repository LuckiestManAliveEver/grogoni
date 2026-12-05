import type { SmsAgentGrantRecord, SmsMessageCategory } from "./records.js";

/**
 * Backend enforcement of delegated agent SMS authority (Phase 12). A model never decides whether
 * it may send: this function does, from persisted grants. Anything outside scope returns a
 * denial that the agent must turn into an owner confirmation request.
 */
export interface AgentSmsRequest {
  agentId: string;
  businessId: string;
  connectionId: string;
  recipient: string;
  conversationId: string | null;
  category: SmsMessageCategory;
  segments: number;
  simNumber: number | null;
}

export interface AgentSmsUsage {
  lastHour: { messages: number; segments: number };
  lastDay: { messages: number; segments: number };
}

export type AgentSmsDecision =
  | { allowed: true; grant: SmsAgentGrantRecord }
  | {
      allowed: false;
      reason:
        | "agent_dispatch_disabled"
        | "agent_dispatch_stopped"
        | "no_grant"
        | "grant_expired"
        | "category_not_allowed"
        | "recipient_not_allowed"
        | "sim_not_allowed"
        | "segment_limit"
        | "hourly_limit"
        | "daily_limit"
        | "spend_limit";
      requiresConfirmation: boolean;
    };

export function authorizeAgentSms(input: {
  featureEnabled: boolean;
  emergencyStopped: boolean;
  grants: SmsAgentGrantRecord[];
  request: AgentSmsRequest;
  usageForGrant: (grant: SmsAgentGrantRecord) => AgentSmsUsage;
  now: Date;
}): AgentSmsDecision {
  if (!input.featureEnabled) {
    return { allowed: false, reason: "agent_dispatch_disabled", requiresConfirmation: false };
  }
  if (input.emergencyStopped) {
    return { allowed: false, reason: "agent_dispatch_stopped", requiresConfirmation: false };
  }
  const candidates = input.grants.filter(
    (grant) =>
      grant.revokedAt === null &&
      grant.agentId === input.request.agentId &&
      grant.businessId === input.request.businessId &&
      grant.connectionId === input.request.connectionId
  );
  if (candidates.length === 0) {
    return { allowed: false, reason: "no_grant", requiresConfirmation: true };
  }
  const live = candidates.filter((grant) => Date.parse(grant.expiresAt) > input.now.getTime());
  if (live.length === 0)
    return { allowed: false, reason: "grant_expired", requiresConfirmation: true };

  let lastDenial: Exclude<AgentSmsDecision, { allowed: true }> | null = null;
  for (const grant of live) {
    const denial = checkGrant(grant, input.request, input.usageForGrant(grant));
    if (denial === null) return { allowed: true, grant };
    lastDenial = denial;
  }
  return lastDenial ?? { allowed: false, reason: "no_grant", requiresConfirmation: true };
}

function checkGrant(
  grant: SmsAgentGrantRecord,
  request: AgentSmsRequest,
  usage: AgentSmsUsage
): Exclude<AgentSmsDecision, { allowed: true }> | null {
  const deny = (reason: Exclude<AgentSmsDecision, { allowed: true }>["reason"]) => ({
    allowed: false as const,
    reason,
    requiresConfirmation: true
  });
  if (!grant.categories.includes(request.category)) return deny("category_not_allowed");
  const contactAllowed = grant.contacts.includes(request.recipient);
  const conversationAllowed =
    request.conversationId !== null && grant.conversationIds.includes(request.conversationId);
  if (!contactAllowed && !conversationAllowed) return deny("recipient_not_allowed");
  if (
    grant.simNumbers.length > 0 &&
    (request.simNumber === null || !grant.simNumbers.includes(request.simNumber))
  ) {
    return deny("sim_not_allowed");
  }
  if (request.segments > grant.maxSegmentsPerMessage) return deny("segment_limit");
  if (usage.lastHour.messages + 1 > grant.maxPerHour) return deny("hourly_limit");
  if (usage.lastDay.messages + 1 > grant.maxPerDay) return deny("daily_limit");
  if (usage.lastDay.segments + request.segments > grant.maxSegmentsPerDay)
    return deny("spend_limit");
  if (
    grant.estimatedCostPerSegmentKes !== null &&
    grant.maxEstimatedSpendPerDayKes !== null &&
    (usage.lastDay.segments + request.segments) * grant.estimatedCostPerSegmentKes >
      grant.maxEstimatedSpendPerDayKes
  ) {
    return deny("spend_limit");
  }
  return null;
}

/** Hard ceilings an owner cannot exceed through a grant (anti-bulk-messaging). */
export const agentGrantCeilings = {
  maxPerHour: 30,
  maxPerDay: 200,
  maxSegmentsPerMessage: 6,
  maxSegmentsPerDay: 600,
  maxContacts: 500,
  maxConversations: 500,
  maxLifetimeDays: 90
} as const;
