import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Pool as PgPool } from "pg";
import { describe, expect, it } from "vitest";
import { deleteLiveFixtureAccounts } from "../scripts/live-fixture-cleanup.mjs";

/** Captures the SQL the cleanup sends instead of running it. */
function recordingClient() {
  const statements: string[] = [];
  return {
    statements,
    async query(sql: string) {
      statements.push(sql);
      // First call reads the cp2_* schema: two results (create temp table; select columns).
      return statements.length === 1 ? [{}, { rows: [] }] : { rows: [] };
    }
  };
}

async function smsBlock() {
  const client = recordingClient();
  await deleteLiveFixtureAccounts(client, {
    accountIds: ["11111111-1111-4111-8111-111111111111"],
    businessIds: ["22222222-2222-4222-8222-222222222222"]
  });
  const script = client.statements.at(-1)!;
  const block = /do \$sms\$[\s\S]*?end \$sms\$;/u.exec(script)?.[0];
  return { script, block };
}

describe("live fixture cleanup: SMS companion tables", () => {
  it("deletes the fixtures' SMS rows, children before connections, guarded by the migration", async () => {
    const { script, block } = await smsBlock();
    expect(block).toBeDefined();
    expect(block).toContain("to_regclass('sms_gateway_connections') is not null");
    const order = [
      "sms_dispatch_outbox",
      "sms_agent_grants",
      "sms_gateway_audit_events",
      "sms_gateway_pairing_sessions",
      "sms_gateway_connections"
    ].map((table) => block!.indexOf(`delete from ${table} `));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Before the accounts and businesses themselves are deleted.
    expect(script.indexOf("do $sms$")).toBeLessThan(script.indexOf("delete from businesses"));
    expect(script.indexOf("do $sms$")).toBeLessThan(script.indexOf("delete from accounts"));
  });

  const databaseUrl = process.env.SMS_GATEWAY_SUITE_DATABASE_URL;
  it.skipIf(!databaseUrl)("runs on PostgreSQL and removes only the fixtures' rows", async () => {
    const requireApi = createRequire(new URL("../services/api/package.json", import.meta.url));
    const { Pool } = requireApi("pg") as { Pool: typeof PgPool };
    const pool = new Pool({ connectionString: databaseUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(
        await readFile(
          new URL("../infra/db/migrations/147_sms_gateway_companion.sql", import.meta.url),
          "utf8"
        )
      );
      await client.query("begin");
      await client.query("truncate sms_gateway_connections, sms_gateway_audit_events cascade");
      const insert = (id: string, account: string, business: string) =>
        client.query(
          `insert into sms_gateway_connections (id, account_id, business_id, mode, state,
             credential_envelope, credential_rotated_at, webhook_token_hash, record)
           values ($1, $2, $3, 'cloud', 'connected', 'v1:x', now(), repeat('a', 63) || $4, '{}')`,
          [id, account, business, id.slice(0, 1)]
        );
      await insert(
        "33333333-3333-4333-8333-333333333333",
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222"
      );
      await insert(
        "44444444-4444-4444-8444-444444444444",
        "99999999-9999-4999-8999-999999999999",
        "88888888-8888-4888-8888-888888888888"
      );
      await client.query(
        `insert into sms_gateway_audit_events (id, account_id, business_id, connection_id, actor, action, occurred_at)
         values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', null, null, 'owner', 'x', now()),
                (gen_random_uuid(), '99999999-9999-4999-8999-999999999999', null, null, 'owner', 'x', now())`
      );
      // A fixture send whose delivery report was filed under the other (non-fixture) connection.
      await client.query(
        `insert into sms_dispatch_outbox (id, connection_id, account_id, business_id,
           conversation_id, message_id, origin, idempotency_key, recipient, segments, state,
           next_attempt_at, expires_at, record, created_at)
         values ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333',
           '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
           'conv-1', 'msg-1', 'user', 'key-1', '+254712345678', 1, 'sent', now(),
           now() + interval '1 day', '{}', now())`
      );
      await client.query(
        `insert into sms_delivery_events (id, connection_id, outbox_id, kind, occurred_at)
         values ('44444444-4444-4444-8444-444444444444:evt-1',
           '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555',
           'sms:delivered', now())`
      );
      await client.query(
        "create temporary table grogoni_edge_smoke_ids (kind text, id text) on commit drop"
      );
      await client.query(
        `insert into grogoni_edge_smoke_ids values
           ('account', '11111111-1111-4111-8111-111111111111'),
           ('business', '22222222-2222-4222-8222-222222222222')`
      );
      const { block } = await smsBlock();
      await client.query(block!);
      const left = await client.query<{ account_id: string }>(
        "select account_id from sms_gateway_connections union all select account_id from sms_gateway_audit_events"
      );
      const events = await client.query<{ n: string }>(
        "select count(*) as n from sms_delivery_events where outbox_id = '55555555-5555-4555-8555-555555555555'"
      );
      expect(Number(events.rows[0]!.n)).toBe(0);
      expect(left.rows.map((row) => row.account_id).sort()).toEqual([
        "99999999-9999-4999-8999-999999999999",
        "99999999-9999-4999-8999-999999999999"
      ]);
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release();
      await pool.end();
    }
  });
});
