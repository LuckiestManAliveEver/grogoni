/**
 * Initial marketplace onboarding and the formal handover to the shop's own agent
 * (docs/marketplace/onboarding.md).
 *
 * The onboarding record stores only what the person chose (participant roles, consent, a few words
 * about the business) and the handover. Every step's status is derived from the real records each
 * time (is there an owned shop, a stored agent profile, a public presence), so an interrupted
 * onboarding resumes exactly where the records are, and a retried step finds its work done instead
 * of doing it twice. Shop creation stays the existing `POST /businesses` (PIN-verified session,
 * owner phone identity, one owned shop per account).
 *
 * Grogoni Shop never gains access to the new shop: no membership is created for it, and handover
 * switches off the account assistant's temporary "Set up a store" permission.
 */
import {
  marketplaceParticipantRoles,
  type BusinessSummary,
  type MarketplaceIntroStateSummary,
  type MarketplaceOnboardingRecord,
  type MarketplaceOnboardingView,
  type MarketplaceParticipantRole,
  type OnboardingStepStatus
} from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2-error.js";

/** Roles that lead to a shop of the person's own. Representatives and agents act for others. */
export const shopOwningRoles: readonly MarketplaceParticipantRole[] = [
  "photo_seller",
  "small_business",
  "reseller",
  "online_business"
];
export const onboardingDescriptionMaxLength = 500;

export interface OnboardingSession {
  accountId: string;
  userId: string;
}

export interface OnboardingDomainDeps {
  /** The caller's session; `verified` is false for sessions that cannot take consequential actions. */
  session: (sessionId: string | null, now: Date) => OnboardingSession & { verified: boolean };
  /** Throws unless the session is PIN-verified (the bar for consequential actions). */
  requireVerifiedSession: (sessionId: string | null, now: Date) => OnboardingSession;
  readRecord: (accountId: string) => MarketplaceIntroStateSummary | undefined;
  writeRecord: (record: MarketplaceIntroStateSummary) => void;
  ownedBusiness: (userId: string) => BusinessSummary | null;
  hasAgentProfile: (businessId: string) => boolean;
  agentIdentity: (
    sessionId: string | null,
    businessId: string
  ) => { agentId: string; name: string };
  /** Saves the shop's agent profile (its current defaults), adding `knowledge` when given. */
  installAgentProfile: (input: {
    sessionId: string | null;
    businessId: string;
    knowledge: string | null;
    now: Date;
  }) => void;
  presenceStatus: (businessId: string) => string;
  revokeAssistantStorePermission: (accountId: string, actorId: string, now: Date) => boolean;
  audit: (event: {
    type: string;
    accountId: string;
    actorId: string;
    now: Date;
    payload: Record<string, unknown>;
  }) => void;
}

export class OnboardingDomain {
  constructor(private readonly deps: OnboardingDomainDeps) {}

  get(input: { sessionId: string | null; now?: Date }): MarketplaceOnboardingView {
    const now = input.now ?? new Date();
    const session = this.deps.session(input.sessionId, now);
    return this.view(input.sessionId, session, this.record(session, now).onboarding!);
  }

  /** Participant roles, consent and a description: resumable, and safe to send again. */
  update(input: {
    sessionId: string | null;
    participantRoles?: unknown;
    acceptTerms?: unknown;
    businessDescription?: unknown;
    now?: Date;
  }): MarketplaceOnboardingView {
    const now = input.now ?? new Date();
    const session = this.deps.requireVerifiedSession(input.sessionId, now);
    const record = this.record(session, now);
    const onboarding = record.onboarding!;
    if (input.participantRoles !== undefined)
      onboarding.participantRoles = normalizeParticipantRoles(input.participantRoles);
    if (input.acceptTerms === true) onboarding.consentAcceptedAt ??= now.toISOString();
    else if (input.acceptTerms !== undefined)
      throw new Cp2Error(400, "onboarding_terms_invalid", "Accept the terms to continue.");
    if (input.businessDescription !== undefined)
      onboarding.businessDescription = normalizeDescription(input.businessDescription);
    onboarding.updatedAt = now.toISOString();
    // A customer (or representative, or agent) needs nothing more: joining completes here.
    const view = this.view(input.sessionId, { ...session, verified: true }, onboarding);
    if (!view.needsShop && view.steps.consent === "done" && onboarding.participantRoles.length)
      onboarding.completedAt ??= now.toISOString();
    this.save(record, now);
    return this.view(input.sessionId, { ...session, verified: true }, onboarding);
  }

  /** Installs the new shop's own agent. Idempotent: a provisioned shop is left as it is. */
  provision(input: { sessionId: string | null; now?: Date }): MarketplaceOnboardingView {
    const now = input.now ?? new Date();
    const session = this.deps.requireVerifiedSession(input.sessionId, now);
    const record = this.record(session, now);
    const business = this.requireOwnedShop(session);
    if (!this.deps.hasAgentProfile(business.id)) {
      this.deps.installAgentProfile({
        sessionId: input.sessionId,
        businessId: business.id,
        knowledge: null,
        now
      });
      this.deps.audit({
        type: "onboarding.agent_provisioned",
        accountId: session.accountId,
        actorId: session.userId,
        now,
        payload: { businessId: business.id }
      });
    }
    return this.view(input.sessionId, { ...session, verified: true }, record.onboarding!);
  }

  /**
   * The formal handover: the shop's own agent becomes the owner's business assistant, the
   * onboarding description moves into its context, the temporary store-setup permission ends, and
   * onboarding is complete. Repeating it changes nothing.
   */
  handover(input: { sessionId: string | null; now?: Date }): MarketplaceOnboardingView {
    const now = input.now ?? new Date();
    const session = this.deps.requireVerifiedSession(input.sessionId, now);
    const record = this.record(session, now);
    const onboarding = record.onboarding!;
    const business = this.requireOwnedShop(session);
    if (onboarding.handover?.businessId === business.id)
      return this.view(input.sessionId, { ...session, verified: true }, onboarding);
    if (onboarding.consentAcceptedAt === null)
      throw new Cp2Error(409, "onboarding_terms_required", "Accept the marketplace terms first.");
    if (!this.deps.hasAgentProfile(business.id))
      throw new Cp2Error(
        409,
        "onboarding_agent_not_provisioned",
        "Set up your shop's agent first."
      );
    if (onboarding.businessDescription)
      this.deps.installAgentProfile({
        sessionId: input.sessionId,
        businessId: business.id,
        knowledge: `From marketplace onboarding, in the owner's words: ${onboarding.businessDescription}`,
        now
      });
    const revoked = this.deps.revokeAssistantStorePermission(
      session.accountId,
      session.userId,
      now
    );
    const agent = this.deps.agentIdentity(input.sessionId, business.id);
    onboarding.handover = {
      businessId: business.id,
      agentId: agent.agentId,
      completedAt: now.toISOString()
    };
    onboarding.completedAt ??= now.toISOString();
    onboarding.updatedAt = now.toISOString();
    record.completedAt ??= now.toISOString();
    this.save(record, now);
    this.deps.audit({
      type: "onboarding.handover_completed",
      accountId: session.accountId,
      actorId: session.userId,
      now,
      payload: {
        businessId: business.id,
        agentId: agent.agentId,
        descriptionTransferred: Boolean(onboarding.businessDescription),
        assistantStorePermissionRevoked: revoked
      }
    });
    return this.view(input.sessionId, { ...session, verified: true }, onboarding);
  }

  private requireOwnedShop(session: OnboardingSession): BusinessSummary {
    const business = this.deps.ownedBusiness(session.userId);
    if (business === null)
      throw new Cp2Error(409, "onboarding_shop_required", "Create your shop first.");
    return business;
  }

  private record(session: OnboardingSession, now: Date): MarketplaceIntroStateSummary {
    const stored = this.deps.readRecord(session.accountId);
    const record: MarketplaceIntroStateSummary = stored
      ? { ...stored }
      : {
          accountId: session.accountId,
          userId: session.userId,
          businessId: null,
          completedAt: null,
          updatedAt: now.toISOString()
        };
    record.onboarding = record.onboarding
      ? {
          ...record.onboarding,
          participantRoles: [...record.onboarding.participantRoles],
          handover: record.onboarding.handover ? { ...record.onboarding.handover } : null
        }
      : emptyOnboarding(now);
    return record;
  }

  private save(record: MarketplaceIntroStateSummary, now: Date) {
    record.updatedAt = now.toISOString();
    this.deps.writeRecord(record);
  }

  private view(
    sessionId: string | null,
    session: OnboardingSession & { verified: boolean },
    onboarding: MarketplaceOnboardingRecord
  ): MarketplaceOnboardingView {
    const needsShop = onboarding.participantRoles.some((role) => shopOwningRoles.includes(role));
    const business = this.deps.ownedBusiness(session.userId);
    const agentReady = business !== null && this.deps.hasAgentProfile(business.id);
    const shopNeeded = needsShop || business !== null;
    const step = (needed: boolean, done: boolean): OnboardingStepStatus =>
      !needed ? "not_needed" : done ? "done" : "pending";
    const handedOver = business !== null && onboarding.handover?.businessId === business.id;
    const steps = {
      account: step(true, session.verified),
      consent: step(true, onboarding.consentAcceptedAt !== null),
      shop: step(shopNeeded, business !== null),
      agent: step(shopNeeded, agentReady),
      marketplace: step(
        shopNeeded,
        business !== null && this.deps.presenceStatus(business.id) !== "private"
      ),
      handover: step(shopNeeded, handedOver)
    };
    const nextStep = !onboarding.participantRoles.length
      ? "choose_roles"
      : steps.consent === "pending"
        ? "accept_terms"
        : steps.shop === "pending"
          ? "create_shop"
          : steps.agent === "pending"
            ? "provision_agent"
            : steps.handover === "pending"
              ? "handover"
              : null;
    const completed = nextStep === null && onboarding.completedAt !== null;
    let introduction: MarketplaceOnboardingView["introduction"] = null;
    if (handedOver && business) {
      const agent = this.deps.agentIdentity(sessionId, business.id);
      introduction = {
        agentId: agent.agentId,
        agentName: agent.name,
        businessId: business.id,
        message:
          `${business.name} is ready. From now on ${agent.name} is your shop's own assistant: ` +
          "it learns your products, prices and customers and works only for your shop. Grogoni " +
          "Shop stays the marketplace's guide and has no access to your shop."
      };
    }
    return {
      participantRoles: [...onboarding.participantRoles],
      needsShop: shopNeeded,
      steps,
      nextStep,
      businessId: business?.id ?? null,
      businessDescription: onboarding.businessDescription,
      status: completed ? "completed" : "in_progress",
      completedAt: completed ? onboarding.completedAt : null,
      introduction
    };
  }
}

export function emptyOnboarding(now: Date): MarketplaceOnboardingRecord {
  return {
    version: 1,
    participantRoles: [],
    consentAcceptedAt: null,
    businessDescription: null,
    handover: null,
    completedAt: null,
    updatedAt: now.toISOString()
  };
}

export function normalizeParticipantRoles(value: unknown): MarketplaceParticipantRole[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > marketplaceParticipantRoles.length
  )
    throw new Cp2Error(400, "onboarding_roles_invalid", "Choose how you will use Grogoni.");
  const roles = new Set<MarketplaceParticipantRole>();
  for (const role of value) {
    if (!(marketplaceParticipantRoles as readonly unknown[]).includes(role))
      throw new Cp2Error(400, "onboarding_roles_invalid", "Choose how you will use Grogoni.");
    roles.add(role as MarketplaceParticipantRole);
  }
  return marketplaceParticipantRoles.filter((role) => roles.has(role));
}

function normalizeDescription(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string")
    throw new Cp2Error(400, "onboarding_description_invalid", "Describe your business in words.");
  const text = value.replace(/\s+/gu, " ").trim();
  if (text.length > onboardingDescriptionMaxLength)
    throw new Cp2Error(
      400,
      "onboarding_description_too_long",
      `Keep it under ${onboardingDescriptionMaxLength} characters.`
    );
  return text || null;
}
