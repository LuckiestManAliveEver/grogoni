import type { AgentInstructions, RuntimeToolName } from "@grogoni/shared-types";

import { putJson } from "./api-helpers";
import { buildAgentProfileUpdate } from "./agent-profile-payload";
import type {
  ActiveBusiness,
  AgentSettings,
  BusinessAgentProfileSummary
} from "./grogoni-application-shared";
import { createStorefrontUrl, normalizeGrogoniId } from "./grogoniid-and-storefront";
import { agentSettingsFromBusinessProfile } from "./owner-app-bootstrap";
import { newStandingDelegation } from "./StandingDelegationsPanel";

/**
 * Saves a change to the shop agent through the same PUT the settings page uses (Edit → Save), so a
 * one-tap switch or "Start the job" is exactly a saved profile edit, enforced by the server.
 */
export async function saveAgentSettings(
  business: ActiveBusiness,
  next: AgentSettings
): Promise<AgentSettings> {
  const publicAgentId = normalizeGrogoniId(business.grogoniId);
  const saved = await putJson<BusinessAgentProfileSummary>(
    `/businesses/${business.id}/agent-profile`,
    buildAgentProfileUpdate(next)
  );
  return {
    ...agentSettingsFromBusinessProfile(saved, business),
    globalAgentId: publicAgentId,
    storefrontUrl: createStorefrontUrl(publicAgentId)
  };
}

export function withInstructionPolicy(
  agent: AgentSettings,
  patch: Partial<AgentInstructions>
): AgentSettings {
  return { ...agent, instructionPolicy: { ...agent.instructionPolicy, ...patch } };
}

function liveGrants(policy: AgentInstructions, now: Date) {
  return (policy.standingDelegations ?? []).filter(
    (grant) => new Date(grant.expiresAt).getTime() > now.getTime()
  );
}

/** Whether every tool has a standing grant still in force. */
export function hasStandingGrants(
  policy: AgentInstructions,
  tools: readonly RuntimeToolName[],
  now: Date = new Date()
): boolean {
  const live = liveGrants(policy, now);
  return tools.every((tool) => live.some((grant) => grant.toolName === tool));
}

/** Replaces any grants for these tools with fresh ones lasting `days`. */
export function grantStandingTools(
  agent: AgentSettings,
  tools: readonly RuntimeToolName[],
  days: number,
  now: Date = new Date()
): AgentSettings {
  const kept = liveGrants(agent.instructionPolicy, now).filter(
    (grant) => !tools.includes(grant.toolName)
  );
  const added = tools.map((tool) =>
    newStandingDelegation({ tool, maxAmount: "", maxQuantity: "", days, now })
  );
  return withInstructionPolicy(agent, { standingDelegations: [...kept, ...added] });
}

/**
 * One tool's permission: yes is a standing grant, ask is neither a grant nor a block, and no puts
 * the tool in restrictedActions (and drops any grant), which the server refuses on every call.
 */
export function setToolPermission(
  agent: AgentSettings,
  tool: RuntimeToolName,
  permission: "yes" | "ask" | "no",
  days: number,
  now: Date = new Date()
): AgentSettings {
  const withGrant =
    permission === "yes"
      ? grantStandingTools(agent, [tool], days, now)
      : revokeStandingTools(agent, [tool]);
  const restricted = withGrant.instructionPolicy.restrictedActions.filter((item) => item !== tool);
  return withInstructionPolicy(withGrant, {
    restrictedActions: permission === "no" ? [...restricted, tool] : restricted
  });
}

export function revokeStandingTools(
  agent: AgentSettings,
  tools: readonly RuntimeToolName[]
): AgentSettings {
  return withInstructionPolicy(agent, {
    standingDelegations: (agent.instructionPolicy.standingDelegations ?? []).filter(
      (grant) => !tools.includes(grant.toolName)
    )
  });
}
