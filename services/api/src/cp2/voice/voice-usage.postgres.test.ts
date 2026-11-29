import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresVoiceUsage, readVoiceDailyLimits } from "./voice-usage.js";

const connectionString = process.env.CP2_POSTGRES_TEST_DATABASE_URL;
const schema = `voice_test_${randomUUID().replaceAll("-", "")}`;
let admin: Pool;
let pool: Pool;

describe.skipIf(!connectionString)("Postgres voice usage", () => {
  beforeAll(async () => {
    admin = new Pool({ connectionString });
    await admin.query(`create schema ${schema}`);
    pool = new Pool({ connectionString, options: `-c search_path=${schema}`, max: 4 });
    await pool.query("create table accounts (id uuid primary key)");
    await pool.query(await readFile("infra/db/migrations/144_voice_usage.sql", "utf8"));
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`drop schema if exists ${schema} cascade`);
    await admin?.end();
  });

  it("enforces a quota across concurrent calls and settles only successful usage", async () => {
    const account = randomUUID();
    await pool.query("insert into accounts (id) values ($1)", [account]);
    const usage = createPostgresVoiceUsage(pool, { seconds: 5, characters: 10 });
    const results = await Promise.all([
      usage.reserve(account, { seconds: 3, characters: 0 }),
      usage.reserve(account, { seconds: 3, characters: 0 })
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const reservation = results.find((item) => item !== null)!;
    await usage.finish(reservation, true);
    await usage.finish(reservation, true);
    expect(await usage.reserve(account, { seconds: 3, characters: 0 })).toBeNull();
    const released = await usage.reserve(account, { seconds: 2, characters: 10 });
    expect(released).not.toBeNull();
    await usage.finish(released!, false);
    const row = (
      await pool.query(
        "select seconds, characters, reserved_seconds, reserved_characters from voice_usage where account_id=$1",
        [account]
      )
    ).rows[0];
    expect(row).toEqual({ seconds: 3, characters: 0, reserved_seconds: 0, reserved_characters: 0 });
  });

  it("charges an expired reservation conservatively and enforces accounts separately", async () => {
    const first = randomUUID();
    const second = randomUUID();
    await pool.query("insert into accounts (id) values ($1), ($2)", [first, second]);
    const usage = createPostgresVoiceUsage(pool, { seconds: 4, characters: 0 });
    const reservation = await usage.reserve(first, { seconds: 3, characters: 0 });
    await pool.query(
      "update voice_usage_reservations set expires_at=now()-interval '1 second' where id=$1",
      [reservation!.id]
    );
    expect(await usage.reserve(first, { seconds: 2, characters: 0 })).toBeNull();
    expect(await usage.reserve(second, { seconds: 2, characters: 0 })).not.toBeNull();
    await usage.finish(reservation!, true);
    const row = (
      await pool.query("select seconds, reserved_seconds from voice_usage where account_id=$1", [
        first
      ])
    ).rows[0];
    expect(row).toEqual({ seconds: 3, reserved_seconds: 0 });
  });

  it("rolls back both usage tables", async () => {
    await pool.query(await readFile("infra/db/rollbacks/144_voice_usage.down.sql", "utf8"));
    const result = await pool.query(
      "select to_regclass('voice_usage') as usage, to_regclass('voice_usage_reservations') as reservations"
    );
    expect(result.rows[0]).toEqual({ usage: null, reservations: null });
  });
});

describe("voice daily limits", () => {
  it("validates quota configuration", () => {
    expect(readVoiceDailyLimits({ VOICE_DAILY_SECONDS: "3", VOICE_DAILY_CHARACTERS: "0" })).toEqual(
      { seconds: 3, characters: 0 }
    );
    expect(() => readVoiceDailyLimits({ VOICE_DAILY_SECONDS: "-1" })).toThrow();
  });
});
