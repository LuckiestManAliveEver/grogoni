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

/**
 * Whose SMS companion data to erase when an account or shop is purged. `accountId` covers every
 * row the account owns; `businessIds` covers connections bound to those shops and any outbox,
 * grant or audit row recorded for them, whichever account owns it.
 */
export type SmsErasureScope = { accountId: string } | { businessIds: string[] };

/** Rows removed per table. Devices, pairings and delivery events go with their connection. */
export interface SmsErasureCounts {
  connections: number;
  dispatches: number;
  grants: number;
  auditEvents: number;
}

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
  /** Every connection inside an erasure scope, revoked ones included, for upstream cleanup. */
  listConnectionsInScope(scope: SmsErasureScope): Promise<SmsGatewayConnectionRecord[]>;
  /**
   * Permanently deletes every companion row in the scope, revoked connections included, in one
   * transaction, plus the delivery events of erased outbox rows. Idempotent: a second call finds
   * nothing and returns zeros.
   */
  eraseScope(scope: SmsErasureScope): Promise<SmsErasureCounts>;
  /**
   * Runs `work` against a repository bound to one transaction (a savepoint inside an outer
   * transaction, as on Edge), so a failing statement rolls back only this work instead of
   * aborting the caller's transaction. In memory it simply runs `work`.
   */
  inTransaction<T>(work: (repository: SmsGatewayRepository) => Promise<T>): Promise<T>;
  /**
   * Adds `counts` to the running erasure tally kept under `key` (a deletion request id) and
   * returns the new total. Called in the erasure's transaction, so the tally is durable exactly
   * when the deletes are.
   */
  addErasureTally(key: string, counts: Record<string, number>): Promise<Record<string, number>>;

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

  const tallies = new Map<string, Record<string, number>>();
  const repository: SmsGatewayRepository = {
    async inTransaction(work) {
      return work(repository);
    },
    async addErasureTally(key, counts) {
      const total = addCounts(tallies.get(key) ?? {}, counts);
      tallies.set(key, total);
      return { ...total };
    },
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
    async listConnectionsInScope(scope) {
      return [...connections.values()].filter((c) => connectionInScope(c, scope)).map(copy);
    },
    async eraseScope(scope) {
      const counts: SmsErasureCounts = { connections: 0, dispatches: 0, grants: 0, auditEvents: 0 };
      const accountId = "accountId" in scope ? scope.accountId : null;
      const businesses = "businessIds" in scope ? new Set(scope.businessIds) : null;
      const owned = (row: { accountId: string; businessId: string | null }) =>
        accountId !== null
          ? row.accountId === accountId
          : row.businessId !== null && businesses!.has(row.businessId);
      const erased = new Set(
        [...connections.values()].filter((c) => connectionInScope(c, scope)).map((c) => c.id)
      );
      for (const id of erased) {
        connections.delete(id);
        devices.delete(id);
        counts.connections += 1;
      }
      for (const [id, row] of pairings)
        if (erased.has(row.connectionId) || row.accountId === accountId) pairings.delete(id);
      const erasedDispatches = new Set<string>();
      for (const [id, row] of dispatches)
        if (erased.has(row.connectionId) || owned(row)) {
          dispatches.delete(id);
          erasedDispatches.add(id);
          counts.dispatches += 1;
        }
      for (const [id, row] of events)
        if (
          erased.has(row.connectionId) ||
          (row.outboxId !== null && erasedDispatches.has(row.outboxId))
        )
          events.delete(id);
      for (const [id, row] of grants)
        if (erased.has(row.connectionId) || owned(row)) {
          grants.delete(id);
          counts.grants += 1;
        }
      for (let index = audit.length - 1; index >= 0; index -= 1) {
        const row = audit[index]!;
        if ((row.connectionId !== null && erased.has(row.connectionId)) || owned(row)) {
          audit.splice(index, 1);
          counts.auditEvents += 1;
        }
      }
      return counts;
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
  return repository;
}

function connectionInScope(
  connection: Pick<SmsGatewayConnectionRecord, "accountId" | "businessId">,
  scope: SmsErasureScope
): boolean {
  return "accountId" in scope
    ? connection.accountId === scope.accountId
    : connection.businessId !== null && scope.businessIds.includes(connection.businessId);
}

/** Adds two count records key by key; a key on either side is kept. */
export function addCounts(
  left: Record<string, number>,
  right: Record<string, number>
): Record<string, number> {
  const total: Record<string, number> = {};
  for (const [key, value] of [...Object.entries(left), ...Object.entries(right)])
    if (Number.isFinite(value)) total[key] = (total[key] ?? 0) + value;
  return total;
}
