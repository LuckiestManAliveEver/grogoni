import type {
  SmsAgentGrantRecord,
  SmsAuditRecord,
  SmsDeliveryEventRecord,
  SmsDispatchOutboxRecord,
  SmsGatewayConnectionRecord,
  SmsGatewayDeviceRecord,
  SmsPairingSessionRecord
} from "./records.js";
import { terminalSmsStates } from "./delivery-state.js";
import type { SmsDeliveryState } from "@grogoni/shared-types";

/** Rows the worker may pick up: sends to make and accepted/sent rows to reconcile. */
export const claimableSmsStates: ReadonlySet<SmsDeliveryState> = new Set([
  "queued",
  "dispatching",
  "accepted_by_gateway",
  "sent"
]);

export interface SmsDispatchCountFilter {
  accountId?: string;
  businessId?: string;
  connectionId?: string;
  deviceId?: string;
  agentGrantId?: string;
  recipient?: string;
  since: string;
}

/**
 * Persistence boundary. The Postgres implementation (postgres-repository.ts) gives
 * `claimDueDispatches` real concurrency control with `FOR UPDATE SKIP LOCKED`; this in-memory one
 * is used in tests and in memory runtime mode.
 */
export interface SmsGatewayRepository {
  insertConnection(record: SmsGatewayConnectionRecord): Promise<void>;
  updateConnection(record: SmsGatewayConnectionRecord): Promise<void>;
  getConnection(id: string): Promise<SmsGatewayConnectionRecord | null>;
  findActiveConnection(accountId: string): Promise<SmsGatewayConnectionRecord | null>;
  findConnectionByWebhookTokenHash(hash: string): Promise<SmsGatewayConnectionRecord | null>;
  listActiveConnections(): Promise<SmsGatewayConnectionRecord[]>;

  replaceDevices(connectionId: string, devices: SmsGatewayDeviceRecord[]): Promise<void>;
  listDevices(connectionId: string): Promise<SmsGatewayDeviceRecord[]>;

  insertPairing(record: SmsPairingSessionRecord): Promise<void>;
  updatePairing(record: SmsPairingSessionRecord): Promise<void>;
  getPairing(id: string): Promise<SmsPairingSessionRecord | null>;

  /** Inserts, or returns the existing row with the same (accountId, idempotencyKey). */
  insertDispatch(record: SmsDispatchOutboxRecord): Promise<{
    record: SmsDispatchOutboxRecord;
    created: boolean;
  }>;
  updateDispatch(record: SmsDispatchOutboxRecord): Promise<void>;
  getDispatch(id: string): Promise<SmsDispatchOutboxRecord | null>;
  getDispatchByMessageId(messageId: string): Promise<SmsDispatchOutboxRecord | null>;
  /** Atomically leases due, unclaimed (or lease-expired) non-terminal rows to one worker. */
  claimDueDispatches(input: {
    now: string;
    limit: number;
    workerId: string;
    leaseUntil: string;
  }): Promise<SmsDispatchOutboxRecord[]>;
  countDispatches(filter: SmsDispatchCountFilter): Promise<{ messages: number; segments: number }>;
  listDispatchesForConnection(
    connectionId: string,
    limit: number
  ): Promise<SmsDispatchOutboxRecord[]>;
  /** Clears stored text older than the cutoff; returns rows touched. */
  purgePayloads(connectionId: string, before: string): Promise<number>;

  /** False when the event id was already recorded (duplicate delivery). */
  recordEvent(record: SmsDeliveryEventRecord): Promise<boolean>;

  insertGrant(record: SmsAgentGrantRecord): Promise<void>;
  updateGrant(record: SmsAgentGrantRecord): Promise<void>;
  getGrant(id: string): Promise<SmsAgentGrantRecord | null>;
  listGrants(accountId: string): Promise<SmsAgentGrantRecord[]>;

  appendAudit(record: SmsAuditRecord): Promise<void>;
  listAudit(accountId: string, limit: number): Promise<SmsAuditRecord[]>;
}

export function createInMemorySmsGatewayRepository(): SmsGatewayRepository {
  const connections = new Map<string, SmsGatewayConnectionRecord>();
  const devices = new Map<string, SmsGatewayDeviceRecord[]>();
  const pairings = new Map<string, SmsPairingSessionRecord>();
  const dispatches = new Map<string, SmsDispatchOutboxRecord>();
  const events = new Map<string, SmsDeliveryEventRecord>();
  const grants = new Map<string, SmsAgentGrantRecord>();
  const audit: SmsAuditRecord[] = [];
  const copy = <T>(value: T): T => structuredClone(value);

  return {
    async insertConnection(record) {
      if ([...connections.values()].some((c) => c.accountId === record.accountId && !c.revokedAt)) {
        throw new Error("sms_gateway_connection_exists");
      }
      connections.set(record.id, copy(record));
    },
    async updateConnection(record) {
      connections.set(record.id, copy(record));
    },
    async getConnection(id) {
      const found = connections.get(id);
      return found === undefined ? null : copy(found);
    },
    async findActiveConnection(accountId) {
      const found = [...connections.values()].find(
        (c) => c.accountId === accountId && c.revokedAt === null
      );
      return found === undefined ? null : copy(found);
    },
    async findConnectionByWebhookTokenHash(hash) {
      const found = [...connections.values()].find(
        (c) => c.webhookTokenHash === hash && c.revokedAt === null
      );
      return found === undefined ? null : copy(found);
    },
    async listActiveConnections() {
      return [...connections.values()].filter((c) => c.revokedAt === null).map(copy);
    },
    async replaceDevices(connectionId, records) {
      devices.set(connectionId, copy(records));
    },
    async listDevices(connectionId) {
      return copy(devices.get(connectionId) ?? []);
    },
    async insertPairing(record) {
      pairings.set(record.id, copy(record));
    },
    async updatePairing(record) {
      pairings.set(record.id, copy(record));
    },
    async getPairing(id) {
      const found = pairings.get(id);
      return found === undefined ? null : copy(found);
    },
    async insertDispatch(record) {
      const existing = [...dispatches.values()].find(
        (d) =>
          (d.accountId === record.accountId && d.idempotencyKey === record.idempotencyKey) ||
          d.messageId === record.messageId
      );
      if (existing !== undefined) return { record: copy(existing), created: false };
      dispatches.set(record.id, copy(record));
      return { record: copy(record), created: true };
    },
    async updateDispatch(record) {
      dispatches.set(record.id, copy(record));
    },
    async getDispatch(id) {
      const found = dispatches.get(id);
      return found === undefined ? null : copy(found);
    },
    async getDispatchByMessageId(messageId) {
      const found = [...dispatches.values()].find((d) => d.messageId === messageId);
      return found === undefined ? null : copy(found);
    },
    async claimDueDispatches({ now, limit, workerId, leaseUntil }) {
      const due = [...dispatches.values()]
        .filter(
          (d) =>
            claimableSmsStates.has(d.state) &&
            d.deadLetteredAt === null &&
            d.nextAttemptAt <= now &&
            (d.claimedUntil === null || d.claimedUntil <= now)
        )
        .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt) || a.id.localeCompare(b.id))
        .slice(0, limit);
      for (const row of due) {
        row.claimedBy = workerId;
        row.claimedUntil = leaseUntil;
      }
      return due.map(copy);
    },
    async countDispatches(filter) {
      let messages = 0;
      let segments = 0;
      for (const d of dispatches.values()) {
        if (d.createdAt < filter.since) continue;
        if (d.state === "cancelled") continue;
        if (filter.accountId !== undefined && d.accountId !== filter.accountId) continue;
        if (filter.businessId !== undefined && d.businessId !== filter.businessId) continue;
        if (filter.connectionId !== undefined && d.connectionId !== filter.connectionId) continue;
        if (filter.deviceId !== undefined && d.deviceId !== filter.deviceId) continue;
        if (filter.agentGrantId !== undefined && d.agentGrantId !== filter.agentGrantId) continue;
        if (filter.recipient !== undefined && d.recipient !== filter.recipient) continue;
        messages += 1;
        segments += d.segments;
      }
      return { messages, segments };
    },
    async listDispatchesForConnection(connectionId, limit) {
      return [...dispatches.values()]
        .filter((d) => d.connectionId === connectionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map(copy);
    },
    async purgePayloads(connectionId, before) {
      let count = 0;
      for (const d of dispatches.values()) {
        if (
          d.connectionId === connectionId &&
          d.payloadEnvelope !== null &&
          d.createdAt < before &&
          terminalSmsStates.has(d.state)
        ) {
          d.payloadEnvelope = null;
          count += 1;
        }
      }
      return count;
    },
    async recordEvent(record) {
      if (events.has(record.id)) return false;
      events.set(record.id, copy(record));
      return true;
    },
    async insertGrant(record) {
      grants.set(record.id, copy(record));
    },
    async updateGrant(record) {
      grants.set(record.id, copy(record));
    },
    async getGrant(id) {
      const found = grants.get(id);
      return found === undefined ? null : copy(found);
    },
    async listGrants(accountId) {
      return [...grants.values()].filter((g) => g.accountId === accountId).map(copy);
    },
    async appendAudit(record) {
      audit.push(copy(record));
    },
    async listAudit(accountId, limit) {
      return audit
        .filter((entry) => entry.accountId === accountId)
        .slice(-limit)
        .reverse()
        .map(copy);
    }
  };
}
