import type { QueryResult, QueryResultRow } from "pg";
import type {
  SmsAgentGrantRecord,
  SmsAuditRecord,
  SmsDispatchOutboxRecord,
  SmsGatewayConnectionRecord,
  SmsGatewayDeviceRecord,
  SmsPairingSessionRecord
} from "./records.js";
import { addCounts, type SmsErasureScope, type SmsGatewayRepository } from "./repository.js";

/**
 * Postgres implementation (migration 147). Uses the existing Neon/Supabase database; each call is
 * a single statement or a short explicit transaction, so it is safe on Edge and on Node.
 */
export interface SmsGatewayDatabase {
  query<R extends QueryResultRow>(sql: string, values: unknown[]): Promise<QueryResult<R>>;
  /** Runs `work` in one transaction on one connection. */
  transaction<T>(work: (client: { query: SmsGatewayDatabase["query"] }) => Promise<T>): Promise<T>;
}

type Row = { record: Record<string, unknown> } & Record<string, unknown>;

export function createPostgresSmsGatewayRepository(db: SmsGatewayDatabase): SmsGatewayRepository {
  const connectionFrom = (row: Row): SmsGatewayConnectionRecord =>
    ({
      ...row.record,
      credentialEnvelope: row.credential_envelope
    }) as unknown as SmsGatewayConnectionRecord;
  const dispatchFrom = (row: Row): SmsDispatchOutboxRecord =>
    ({
      ...row.record,
      payloadEnvelope: row.payload_envelope ?? null
    }) as unknown as SmsDispatchOutboxRecord;
  const strip = <T extends object, K extends keyof T>(value: T, key: K) => {
    const copy = { ...value };
    delete copy[key];
    return copy;
  };

  async function writeConnection(record: SmsGatewayConnectionRecord, insert: boolean) {
    const values = [
      record.id,
      record.accountId,
      record.businessId,
      record.mode,
      record.state,
      record.credentialEnvelope,
      record.credentialVersion,
      record.credentialRotatedAt,
      record.webhookTokenHash,
      JSON.stringify(strip(record, "credentialEnvelope")),
      record.createdAt,
      record.updatedAt,
      record.revokedAt
    ];
    if (insert) {
      try {
        await db.query(
          `insert into sms_gateway_connections (id, account_id, business_id, mode, state,
             credential_envelope, credential_version, credential_rotated_at, webhook_token_hash,
             record, created_at, updated_at, revoked_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)`,
          values
        );
      } catch (error) {
        if ((error as { code?: string }).code === "23505")
          throw new Error("sms_gateway_connection_exists");
        throw error;
      }
      return;
    }
    await db.query(
      `update sms_gateway_connections set account_id=$2, business_id=$3, mode=$4, state=$5,
         credential_envelope=$6, credential_version=$7, credential_rotated_at=$8,
         webhook_token_hash=$9, record=$10::jsonb, created_at=$11, updated_at=$12, revoked_at=$13
       where id=$1`,
      values
    );
  }

  async function writeDispatch(
    client: { query: SmsGatewayDatabase["query"] },
    record: SmsDispatchOutboxRecord,
    insert: boolean
  ) {
    const values = [
      record.id,
      record.connectionId,
      record.accountId,
      record.businessId,
      record.conversationId,
      record.messageId,
      record.origin,
      record.agentGrantId,
      record.idempotencyKey,
      record.recipient,
      record.payloadEnvelope,
      record.segments,
      record.deviceId,
      record.simNumber,
      record.state,
      record.attempts,
      record.nextAttemptAt,
      record.claimedBy,
      record.claimedUntil,
      record.deadLetteredAt,
      record.expiresAt,
      JSON.stringify(strip(record, "payloadEnvelope")),
      record.createdAt,
      record.updatedAt
    ];
    if (insert) {
      return client.query<Row>(
        `insert into sms_dispatch_outbox (id, connection_id, account_id, business_id,
           conversation_id, message_id, origin, agent_grant_id, idempotency_key, recipient,
           payload_envelope, segments, device_id, sim_number, state, attempts, next_attempt_at,
           claimed_by, claimed_until, dead_lettered_at, expires_at, record, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
           $22::jsonb,$23,$24)
         on conflict do nothing
         returning record, payload_envelope`,
        values
      );
    }
    // Every bound parameter must appear in the statement, so the update has its own list.
    return client.query<Row>(
      `update sms_dispatch_outbox set payload_envelope=$3, segments=$4, device_id=$5,
         sim_number=$6, state=$7, attempts=$8, next_attempt_at=$9, claimed_by=$10,
         claimed_until=$11, dead_lettered_at=$12, expires_at=$13, record=$14::jsonb, updated_at=$15
       where id=$1 and account_id=$2
       returning record, payload_envelope`,
      [values[0], values[2], ...values.slice(10, 22), values[23]]
    );
  }

  return {
    insertConnection: (record) => writeConnection(record, true),
    updateConnection: (record) => writeConnection(record, false),
    async getConnection(id) {
      const result = await db.query<Row>(
        "select record, credential_envelope from sms_gateway_connections where id = $1",
        [id]
      );
      return result.rows[0] === undefined ? null : connectionFrom(result.rows[0]);
    },
    async findActiveConnection(accountId) {
      const result = await db.query<Row>(
        `select record, credential_envelope from sms_gateway_connections
         where account_id = $1 and revoked_at is null`,
        [accountId]
      );
      return result.rows[0] === undefined ? null : connectionFrom(result.rows[0]);
    },
    async findConnectionByWebhookTokenHash(hash) {
      const result = await db.query<Row>(
        `select record, credential_envelope from sms_gateway_connections
         where webhook_token_hash = $1 and revoked_at is null`,
        [hash]
      );
      return result.rows[0] === undefined ? null : connectionFrom(result.rows[0]);
    },
    async listActiveConnections() {
      const result = await db.query<Row>(
        "select record, credential_envelope from sms_gateway_connections where revoked_at is null",
        []
      );
      return result.rows.map(connectionFrom);
    },
    async addErasureTally(key, counts) {
      // The addition happens in one statement, so two concurrent first writers both count:
      // neither can overwrite the other's tally.
      const result = await db.query<{ counts: Record<string, number> }>(
        `insert into sms_erasure_tallies as tally (request_id, counts, updated_at)
         values ($1, $2::jsonb, now())
         on conflict (request_id) do update set
           counts = (
             select coalesce(jsonb_object_agg(k, coalesce((tally.counts ->> k)::numeric, 0)
                      + coalesce((excluded.counts ->> k)::numeric, 0)), '{}'::jsonb)
             from (select jsonb_object_keys(tally.counts) union
                   select jsonb_object_keys(excluded.counts)) as keys (k)
           ),
           updated_at = now()
         returning counts`,
        [key, JSON.stringify(addCounts({}, counts))]
      );
      return Object.fromEntries(
        Object.entries(result.rows[0]!.counts).map(([name, value]) => [name, Number(value)])
      );
    },
    async inTransaction(work) {
      return db.transaction((client) => work(createPostgresSmsGatewayRepository(boundTo(client))));
    },
    async listConnectionsInScope(scope) {
      const { where, values } = erasureFilter(scope);
      const result = await db.query<Row>(
        `select record, credential_envelope from sms_gateway_connections where ${where}`,
        values
      );
      return result.rows.map(connectionFrom);
    },
    async eraseScope(scope) {
      const { where, values } = erasureFilter(scope);
      const ids = `$${values.length + 1}::uuid[]`;
      return db.transaction(async (client) => {
        const inScope = await client.query<{ id: string }>(
          `select id from sms_gateway_connections where ${where} for update`,
          values
        );
        const connectionIds = inScope.rows.map((row) => row.id);
        // Children before parents, so each count is exact rather than hidden by a cascade. A row
        // goes when it belongs to an erased connection or was recorded for the account or shop
        // under some other connection.
        const erase = async (table: string) =>
          (
            await client.query(
              `delete from ${table} where ${where} or connection_id = any(${ids})`,
              [...values, connectionIds]
            )
          ).rowCount ?? 0;
        const outbox = await client.query<{ id: string }>(
          `delete from sms_dispatch_outbox where ${where} or connection_id = any(${ids})
           returning id::text as id`,
          [...values, connectionIds]
        );
        // Reports for erased sends, including ones that arrived under a connection kept here.
        await client.query("delete from sms_delivery_events where outbox_id = any($1::text[])", [
          outbox.rows.map((row) => row.id)
        ]);
        const grants = await erase("sms_agent_grants");
        const auditEvents = await erase("sms_gateway_audit_events");
        if ("accountId" in scope)
          await client.query("delete from sms_gateway_pairing_sessions where account_id = $1", [
            scope.accountId
          ]);
        // By scope as well as by the locked ids, so a connection inserted after the select goes
        // too. Devices, remaining pairings and delivery events cascade from their connection.
        const connections = await client.query(
          `delete from sms_gateway_connections where ${where} or id = any(${ids})`,
          [...values, connectionIds]
        );
        return {
          connections: connections.rowCount ?? 0,
          dispatches: outbox.rowCount ?? 0,
          grants,
          auditEvents
        };
      });
    },
    async replaceDevices(connectionId, devices) {
      await db.transaction(async (client) => {
        await client.query("delete from sms_gateway_devices where connection_id = $1", [
          connectionId
        ]);
        for (const device of devices) {
          await client.query(
            `insert into sms_gateway_devices (id, connection_id, upstream_device_id, preferred, record, updated_at)
             values ($1,$2,$3,$4,$5::jsonb,$6)`,
            [
              device.id,
              connectionId,
              device.upstreamDeviceId,
              device.preferred,
              JSON.stringify(device),
              device.updatedAt
            ]
          );
        }
      });
    },
    async listDevices(connectionId) {
      const result = await db.query<Row>(
        "select record from sms_gateway_devices where connection_id = $1 order by upstream_device_id",
        [connectionId]
      );
      return result.rows.map((row) => row.record as unknown as SmsGatewayDeviceRecord);
    },
    async insertPairing(record) {
      await db.query(
        `insert into sms_gateway_pairing_sessions (id, connection_id, account_id, pairing_token_hash,
           status, expires_at, record, created_at) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          record.id,
          record.connectionId,
          record.accountId,
          record.pairingTokenHash,
          record.status,
          record.expiresAt,
          JSON.stringify(record),
          record.createdAt
        ]
      );
    },
    async updatePairing(record) {
      // Single use: a pairing can only leave "pending" once.
      await db.query(
        `update sms_gateway_pairing_sessions set status = $2, record = $3::jsonb
         where id = $1 and status = 'pending'`,
        [record.id, record.status, JSON.stringify(record)]
      );
    },
    async getPairing(id) {
      const result = await db.query<Row>(
        "select record, status from sms_gateway_pairing_sessions where id = $1",
        [id]
      );
      const row = result.rows[0];
      return row === undefined
        ? null
        : ({ ...row.record, status: row.status } as unknown as SmsPairingSessionRecord);
    },
    async insertDispatch(record) {
      const inserted = await writeDispatch(db, record, true);
      if (inserted.rows[0] !== undefined)
        return { record: dispatchFrom(inserted.rows[0]), created: true };
      const existing = await db.query<Row>(
        `select record, payload_envelope from sms_dispatch_outbox
         where (account_id = $1 and idempotency_key = $2) or message_id = $3 limit 1`,
        [record.accountId, record.idempotencyKey, record.messageId]
      );
      if (existing.rows[0] === undefined) throw new Error("sms_dispatch_conflict");
      return { record: dispatchFrom(existing.rows[0]), created: false };
    },
    async updateDispatch(record) {
      await writeDispatch(db, record, false);
    },
    async getDispatch(id) {
      if (!/^[0-9a-f-]{36}$/iu.test(id)) return null;
      const result = await db.query<Row>(
        "select record, payload_envelope from sms_dispatch_outbox where id = $1",
        [id]
      );
      return result.rows[0] === undefined ? null : dispatchFrom(result.rows[0]);
    },
    async getDispatchByMessageId(messageId) {
      const result = await db.query<Row>(
        "select record, payload_envelope from sms_dispatch_outbox where message_id = $1",
        [messageId]
      );
      return result.rows[0] === undefined ? null : dispatchFrom(result.rows[0]);
    },
    async claimDueDispatches({ now, limit, workerId, leaseUntil }) {
      // SKIP LOCKED lets several API instances share the queue without double-claiming a row.
      const result = await db.query<Row>(
        `with due as (
           select id from sms_dispatch_outbox
           where state in ('queued', 'dispatching', 'accepted_by_gateway', 'sent')
             and dead_lettered_at is null
             and next_attempt_at <= $1::timestamptz
             and (claimed_until is null or claimed_until <= $1::timestamptz)
           order by next_attempt_at, id
           limit $2
           for update skip locked
         )
         update sms_dispatch_outbox o
         set claimed_by = $3::text, claimed_until = $4::timestamptz,
             record = jsonb_set(jsonb_set(o.record, '{claimedBy}', to_jsonb($3::text)),
                                '{claimedUntil}', to_jsonb($5::text))
         from due where o.id = due.id
         returning o.record, o.payload_envelope`,
        // leaseUntil is bound twice: Postgres cannot type one parameter as both timestamptz and text.
        [now, limit, workerId, leaseUntil, leaseUntil]
      );
      return result.rows.map(dispatchFrom);
    },
    async countDispatches(filter) {
      const conditions = ["created_at >= $1", "state <> 'cancelled'"];
      const values: unknown[] = [filter.since];
      const add = (column: string, value: string | undefined) => {
        if (value === undefined) return;
        values.push(value);
        conditions.push(`${column} = $${values.length}`);
      };
      add("account_id", filter.accountId);
      add("business_id", filter.businessId);
      add("connection_id::text", filter.connectionId);
      add("device_id", filter.deviceId);
      add("agent_grant_id::text", filter.agentGrantId);
      add("recipient", filter.recipient);
      const result = await db.query<{ messages: string; segments: string | null }>(
        `select count(*)::text as messages, coalesce(sum(segments), 0)::text as segments
         from sms_dispatch_outbox where ${conditions.join(" and ")}`,
        values
      );
      return {
        messages: Number(result.rows[0]?.messages ?? 0),
        segments: Number(result.rows[0]?.segments ?? 0)
      };
    },
    async listDispatchesForConnection(connectionId, limit) {
      const result = await db.query<Row>(
        `select record, payload_envelope from sms_dispatch_outbox where connection_id = $1
         order by created_at desc limit $2`,
        [connectionId, limit]
      );
      return result.rows.map(dispatchFrom);
    },
    async purgePayloads(connectionId, before) {
      const result = await db.query(
        `update sms_dispatch_outbox set payload_envelope = null
         where connection_id = $1 and created_at < $2 and payload_envelope is not null
           and state in ('delivered', 'failed', 'cancelled', 'expired')`,
        [connectionId, before]
      );
      return result.rowCount ?? 0;
    },
    async recordEvent(record) {
      const result = await db.query(
        `insert into sms_delivery_events (id, connection_id, outbox_id, kind, occurred_at, received_at)
         values ($1,$2,$3,$4,$5,$6) on conflict (id) do nothing`,
        [
          record.id,
          record.connectionId,
          record.outboxId,
          record.kind,
          record.occurredAt,
          record.receivedAt
        ]
      );
      return (result.rowCount ?? 0) > 0;
    },
    async insertGrant(record: SmsAgentGrantRecord) {
      await db.query(
        `insert into sms_agent_grants (id, account_id, business_id, connection_id, agent_id,
           expires_at, revoked_at, record, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
        [
          record.id,
          record.accountId,
          record.businessId,
          record.connectionId,
          record.agentId,
          record.expiresAt,
          record.revokedAt,
          JSON.stringify(record),
          record.createdAt,
          record.updatedAt
        ]
      );
    },
    async updateGrant(record) {
      await db.query(
        `update sms_agent_grants set revoked_at = $2, record = $3::jsonb, updated_at = $4
         where id = $1 and account_id = $5`,
        [record.id, record.revokedAt, JSON.stringify(record), record.updatedAt, record.accountId]
      );
    },
    async getGrant(id) {
      if (!/^[0-9a-f-]{36}$/iu.test(id)) return null;
      const result = await db.query<Row>("select record from sms_agent_grants where id = $1", [id]);
      return (result.rows[0]?.record as unknown as SmsAgentGrantRecord | undefined) ?? null;
    },
    async listGrants(accountId) {
      const result = await db.query<Row>(
        "select record from sms_agent_grants where account_id = $1 order by created_at",
        [accountId]
      );
      return result.rows.map((row) => row.record as unknown as SmsAgentGrantRecord);
    },
    async appendAudit(record: SmsAuditRecord) {
      await db.query(
        `insert into sms_gateway_audit_events (id, account_id, business_id, connection_id, actor,
           action, detail, occurred_at) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          record.id,
          record.accountId,
          record.businessId,
          record.connectionId,
          record.actor,
          record.action,
          JSON.stringify(record.detail),
          record.occurredAt
        ]
      );
    },
    async listAudit(accountId, limit) {
      const result = await db.query<{
        id: string;
        account_id: string;
        business_id: string | null;
        connection_id: string | null;
        actor: string;
        action: string;
        detail: SmsAuditRecord["detail"];
        occurred_at: Date | string;
      }>(
        `select id, account_id, business_id, connection_id, actor, action, detail, occurred_at
         from sms_gateway_audit_events where account_id = $1 order by occurred_at desc limit $2`,
        [accountId, limit]
      );
      return result.rows.map((row) => ({
        id: row.id,
        accountId: row.account_id,
        businessId: row.business_id,
        connectionId: row.connection_id,
        actor: row.actor,
        action: row.action,
        detail: row.detail,
        occurredAt: new Date(row.occurred_at).toISOString()
      }));
    }
  };
}

/** Adapts a node-postgres Pool to SmsGatewayDatabase. */
export function smsGatewayDatabaseFromPool(pool: {
  query: SmsGatewayDatabase["query"];
  connect(): Promise<{ query: SmsGatewayDatabase["query"]; release(): void }>;
}): SmsGatewayDatabase {
  return {
    query: (sql, values) => pool.query(sql, values),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("begin", []);
        const result = await work(client);
        await client.query("commit", []);
        return result;
      } catch (error) {
        await client.query("rollback", []).catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
  };
}

/**
 * A database bound to one open transaction client: plain queries run on it, and a nested
 * transaction becomes a savepoint, so it can fail without aborting the enclosing transaction.
 */
function boundTo(client: { query: SmsGatewayDatabase["query"] }): SmsGatewayDatabase {
  let sequence = 0;
  return {
    query: (sql, values) => client.query(sql, values),
    async transaction(work) {
      const name = `sms_nested_${++sequence}`;
      await client.query(`savepoint ${name}`, []);
      try {
        const result = await work(client);
        await client.query(`release savepoint ${name}`, []);
        return result;
      } catch (error) {
        await client.query(`rollback to savepoint ${name}`, []).catch(() => undefined);
        throw error;
      }
    }
  };
}

/** The account or shop predicate for an erasure; every scoped table has both columns. */
function erasureFilter(scope: SmsErasureScope): { where: string; values: unknown[] } {
  return "accountId" in scope
    ? { where: "account_id = $1", values: [scope.accountId] }
    : { where: "business_id = any($1::text[])", values: [scope.businessIds] };
}
