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
  OwnModelKeySummary
} from "@grogoni/shared-types";
import type { BusinessPermission } from "@grogoni/business-core";

import { Cp2Error } from "../../cp2-error.js";
import { decryptOAuthToken, encryptOAuthToken } from "../../secret-box.js";

export interface OwnModelKeyRecord {
  /** The business id: one key per shop. */
  id: string;
  businessId: string;
  provider: "openrouter";
  /** "v1:<iv>:<tag>:<ciphertext>" (secret-box.ts). Never the key in clear text. */
  secret: string;
  hint: string;
  enabled: boolean;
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
    now?: Date;
  }): OwnModelKeySummary {
    const now = input.now ?? new Date();
    const userId = this.requireOwner(input.sessionId, input.businessId, now);
    const existing = this.keys.get(input.businessId);
    const apiKey = input.key.apiKey?.trim();
    if (apiKey !== undefined && !keyPattern.test(apiKey))
      throw new Cp2Error(400, "own_model_key_invalid", "Paste the whole key, with no spaces.");
    if (apiKey === undefined && existing === undefined)
      throw new Cp2Error(400, "own_model_key_missing", "Add your key first.");
    const record: OwnModelKeyRecord = {
      id: input.businessId,
      businessId: input.businessId,
      provider: "openrouter",
      secret: apiKey === undefined ? existing!.secret : encryptOAuthToken(apiKey),
      hint: apiKey === undefined ? existing!.hint : apiKey.slice(-4),
      enabled: input.key.enabled,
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

  /** The key a turn for this shop should use, or null when none is saved or it is off. */
  activeKeyFor(businessId: string): string | null {
    const record = this.keys.get(businessId);
    if (record === undefined || !record.enabled) return null;
    try {
      return decryptOAuthToken(record.secret);
    } catch {
      // A key sealed under a retired encryption key: the shop falls back to the platform.
      return null;
    }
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
    updatedAt: record?.updatedAt ?? null
  };
}
