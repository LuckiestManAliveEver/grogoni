/**
 * Own model key domain (docs/agents/own-model-key.md). The owner may save their own OpenRouter
 * key so the shop's hosted model runs on their account instead of the platform's.
 *
 * - Owner only: managers and staff can neither see the hint nor change it.
 * - Off by default. Saving a key does not turn it on; the owner does that themselves.
 * - The key is stored only as an AES-256-GCM envelope (secret-box.ts) and never returned.
 * - The key serves only the deployment's own hosted models (openrouter-runtime.ts), never a
 *   model or address the owner names, so it cannot point the shop's chats anywhere new.
 */
import type {
  AuthenticatedActorView,
  OwnModelKeyInput,
  OwnModelKeyPause,
  OwnModelKeySummary
} from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";

import { Cp2Error } from "../../cp2-error.js";
import { decryptOAuthToken, encryptOAuthToken } from "../../secret-box.js";
import type { OwnModelKeyCheck } from "../../../inference/openrouter-key-check.js";

export interface OwnModelKeyRecord {
  /** The business id: one key per shop. */
  id: string;
  businessId: string;
  provider: "openrouter";
  /** "v1:<iv>:<tag>:<ciphertext>" (secret-box.ts). Never the key in clear text. */
  secret: string;
  hint: string;
  enabled: boolean;
  /** The shop stopped using the key by itself (see OwnModelKeySummary.paused). */
  pausedReason?: OwnModelKeyPause | null;
  pausedAt?: string | null;
  updatedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export function isOwnModelKeyRecord(value: unknown): value is OwnModelKeyRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<OwnModelKeyRecord>;
  return (
    typeof record.id === "string" &&
    record.id === record.businessId &&
    record.provider === "openrouter" &&
    typeof record.secret === "string" &&
    record.secret.startsWith("v1:") &&
    typeof record.hint === "string" &&
    typeof record.enabled === "boolean"
  );
}

/** Printable, no spaces, a sensible length. Providers check the rest. */
const keyPattern = /^[\x21-\x7e]{20,300}$/u;

export interface OwnModelKeyDomainDeps {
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
  /** Tells the shop's owners the key was paused (one notice, refreshed on a repeat). */
  notifyOwner: (input: { businessId: string; title: string; body: string; now: Date }) => void;
}

export class OwnModelKeyDomain {
  readonly keys = new Map<string, OwnModelKeyRecord>();

  constructor(private readonly deps: OwnModelKeyDomainDeps) {}

  clear(): void {
    this.keys.clear();
  }

  snapshot(): OwnModelKeyRecord[] {
    return [...this.keys.values()];
  }

  hydrate(records: readonly unknown[] | undefined): void {
    for (const record of records ?? [])
      if (isOwnModelKeyRecord(record)) this.keys.set(record.id, record);
  }

  deleteBusiness(businessId: string): void {
    this.keys.delete(businessId);
  }

  get(input: { sessionId: string | null; businessId: string; now?: Date }): OwnModelKeySummary {
    this.requireOwner(input.sessionId, input.businessId, input.now ?? new Date());
    return summary(input.businessId, this.keys.get(input.businessId));
  }

  set(input: {
    sessionId: string | null;
    businessId: string;
    key: OwnModelKeyInput;
    /** OpenRouter's answer for the key keyToCheck named; required whenever it named one. */
    checked?: OwnModelKeyCheck;
    now?: Date;
  }): OwnModelKeySummary {
    const now = input.now ?? new Date();
    const userId = this.requireOwner(input.sessionId, input.businessId, now);
    const existing = this.keys.get(input.businessId);
    const apiKey = this.validKey(input.key, existing);
    const mustCheck = apiKey !== undefined || (input.key.enabled && existing !== undefined);
    if (mustCheck && input.checked?.status !== "accepted")
      throw input.checked?.status === "rejected"
        ? new Cp2Error(400, "own_model_key_rejected", "OpenRouter did not accept this key.")
        : new Cp2Error(
            503,
            "own_model_key_unchecked",
            "We could not reach OpenRouter to check the key. Try again.",
            true
          );
    const record: OwnModelKeyRecord = {
      id: input.businessId,
      businessId: input.businessId,
      provider: "openrouter",
      secret: apiKey === undefined ? existing!.secret : encryptOAuthToken(apiKey),
      hint: apiKey === undefined ? existing!.hint : apiKey.slice(-4),
      enabled: input.key.enabled,
      // A key OpenRouter has just accepted is no longer paused.
      pausedReason: mustCheck ? null : (existing?.pausedReason ?? null),
      pausedAt: mustCheck ? null : (existing?.pausedAt ?? null),
      updatedByUserId: userId,
      createdAt: existing?.createdAt ?? now.toISOString(),
      updatedAt: now.toISOString()
    };
    this.keys.set(input.businessId, record);
    this.deps.recordAuditEvent({
      type: "own_model_key.updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: userId,
      occurredAt: now.toISOString(),
      // Never the key, and never its hint: the audit log is wider than the owner.
      payload: {
        provider: record.provider,
        enabled: record.enabled,
        replaced: apiKey !== undefined
      }
    });
    return summary(input.businessId, record);
  }

  remove(input: { sessionId: string | null; businessId: string; now?: Date }): OwnModelKeySummary {
    const now = input.now ?? new Date();
    const userId = this.requireOwner(input.sessionId, input.businessId, now);
    if (this.keys.delete(input.businessId))
      this.deps.recordAuditEvent({
        type: "own_model_key.removed",
        aggregateType: "business",
        aggregateId: input.businessId,
        actorId: userId,
        occurredAt: now.toISOString(),
        payload: { provider: "openrouter" }
      });
    return summary(input.businessId, undefined);
  }

  /**
   * The key to check with OpenRouter before set() saves: a new key, or the saved one when the
   * owner turns it on. Null when nothing needs checking (turning it off).
   */
  keyToCheck(input: {
    sessionId: string | null;
    businessId: string;
    key: OwnModelKeyInput;
    now?: Date;
  }): string | null {
    this.requireOwner(input.sessionId, input.businessId, input.now ?? new Date());
    const existing = this.keys.get(input.businessId);
    const apiKey = this.validKey(input.key, existing);
    if (apiKey !== undefined) return apiKey;
    return input.key.enabled && existing !== undefined ? decryptOAuthToken(existing.secret) : null;
  }

  /** The saved key, for asking OpenRouter what it has spent. Owner only. */
  keyForSpend(input: { sessionId: string | null; businessId: string; now?: Date }): string {
    this.requireOwner(input.sessionId, input.businessId, input.now ?? new Date());
    const record = this.keys.get(input.businessId);
    if (record === undefined)
      throw new Cp2Error(404, "own_model_key_missing", "Add your key first.");
    return decryptOAuthToken(record.secret);
  }

  /**
   * OpenRouter refused the key or it ran out of credit during a chat: the shop goes back to the
   * platform's model and the owner is told. Saving the key again (checked) clears it.
   */
  pause(businessId: string, reason: OwnModelKeyPause, now: Date): void {
    const record = this.keys.get(businessId);
    if (record === undefined || !record.enabled || record.pausedReason) return;
    this.keys.set(businessId, {
      ...record,
      pausedReason: reason,
      pausedAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
    this.deps.recordAuditEvent({
      type: "own_model_key.paused",
      aggregateType: "business",
      aggregateId: businessId,
      actorId: businessId,
      occurredAt: now.toISOString(),
      payload: { provider: record.provider, reason }
    });
    this.deps.notifyOwner({
      businessId,
      title:
        reason === "rejected"
          ? "Ufunguo wako haukukubaliwa · Your model key was refused"
          : "Ufunguo wako umeishiwa · Your model key is out of credit",
      body:
        (reason === "rejected"
          ? "OpenRouter refused your key. "
          : "Your OpenRouter key ran out of credit or hit its spending limit. ") +
        "Your shop's chats are running on Grogoni's model for now. Save your key again in Models when it is fixed.",
      now
    });
  }

  /** The key a turn for this shop should use, or null when none is saved, it is off or paused. */
  activeKeyFor(businessId: string): string | null {
    const record = this.keys.get(businessId);
    if (record === undefined || !record.enabled || record.pausedReason) return null;
    try {
      return decryptOAuthToken(record.secret);
    } catch {
      // A key sealed under a retired encryption key: the shop falls back to the platform.
      return null;
    }
  }

  private validKey(
    key: OwnModelKeyInput,
    existing: OwnModelKeyRecord | undefined
  ): string | undefined {
    const apiKey = key.apiKey?.trim();
    if (apiKey !== undefined && !keyPattern.test(apiKey))
      throw new Cp2Error(400, "own_model_key_invalid", "Paste the whole key, with no spaces.");
    if (apiKey === undefined && existing === undefined)
      throw new Cp2Error(400, "own_model_key_missing", "Add your key first.");
    return apiKey;
  }

  private requireOwner(sessionId: string | null, businessId: string, now: Date): string {
    const actor = this.deps.requireAuthorizedSession(sessionId, businessId, "business:write", now);
    this.deps.requireOwnerMembership(businessId, actor.user.id);
    return actor.user.id;
  }
}

function summary(businessId: string, record: OwnModelKeyRecord | undefined): OwnModelKeySummary {
  return {
    businessId,
    provider: "openrouter",
    configured: record !== undefined,
    enabled: record?.enabled ?? false,
    hint: record?.hint ?? null,
    updatedAt: record?.updatedAt ?? null,
    paused: record?.enabled ? (record.pausedReason ?? null) : null
  };
}
