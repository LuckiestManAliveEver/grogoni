import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { Cp2Error } from "../cp2-error.js";
import { voiceAudioDurationSeconds } from "./audio-duration.js";
import type { VoiceTranscriber } from "./voice-speech.js";

export interface VoiceUsageAmount {
  seconds: number;
  characters: number;
}

export interface VoiceUsageReservation {
  id: string;
  accountId: string;
  day: string;
}

export interface VoiceUsage {
  reserve(accountId: string, amount: VoiceUsageAmount): Promise<VoiceUsageReservation | null>;
  finish(reservation: VoiceUsageReservation, success: boolean): Promise<void>;
}

export async function runWithVoiceUsage<T>(
  usage: VoiceUsage | undefined,
  accountId: string,
  amount: VoiceUsageAmount,
  call: () => Promise<T>
): Promise<T> {
  if (!usage) return call();
  let reservation: VoiceUsageReservation | null;
  try {
    reservation = await usage.reserve(accountId, amount);
  } catch {
    throw new Cp2Error(
      503,
      "voice_usage_unavailable",
      "Voice usage is temporarily unavailable.",
      true
    );
  }
  if (!reservation)
    throw new Cp2Error(429, "voice_quota_exceeded", "Daily voice quota exceeded.", true);
  let result: T;
  try {
    result = await call();
  } catch (error) {
    // The provider error is the one the caller needs. An unsettled reservation expires and is
    // charged on the account's next reservation, so a settlement failure here only over-counts.
    await usage.finish(reservation, false).catch(() => {});
    throw error;
  }
  try {
    await usage.finish(reservation, true);
  } catch {
    throw new Cp2Error(
      503,
      "voice_usage_unavailable",
      "Voice usage is temporarily unavailable.",
      true
    );
  }
  return result;
}

/** Meter voice notes at the provider boundary, after Edge has released its request transaction. */
export function meterVoiceTranscriber(
  transcriber: VoiceTranscriber,
  usage: VoiceUsage
): VoiceTranscriber {
  return async (input) => {
    const seconds = voiceAudioDurationSeconds(input.bytes, input.format);
    if (!input.accountId || seconds === null)
      throw new Error("Voice note usage cannot be attributed or measured.");
    const started = Date.now();
    try {
      const result = await runWithVoiceUsage(
        usage,
        input.accountId,
        { seconds: Math.ceil(seconds), characters: 0 },
        () => transcriber(input)
      );
      console.log(
        JSON.stringify({
          event: "voice.note_transcribed",
          model: result.model,
          audioBytes: input.bytes.length,
          seconds,
          ms: Date.now() - started
        })
      );
      return result;
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: "voice.note_transcribe_failed",
          code: error instanceof Cp2Error ? error.code : "voice_failed",
          ms: Date.now() - started
        })
      );
      throw error;
    }
  };
}

const maxCounter = 2_147_483_647;

export function readVoiceDailyLimits(environment: NodeJS.ProcessEnv): VoiceUsageAmount {
  const limit = (name: string) => {
    const raw = environment[name]?.trim();
    if (!raw) return maxCounter;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > maxCounter)
      throw new Error(`${name} must be an integer between 0 and ${maxCounter}.`);
    return value;
  };
  return { seconds: limit("VOICE_DAILY_SECONDS"), characters: limit("VOICE_DAILY_CHARACTERS") };
}

async function transaction<T>(
  pool: Pick<Pool, "connect">,
  action: (client: PoolClient) => Promise<T>
) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const value = await action(client);
    await client.query("commit");
    return value;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Short transactions reserve quota before a provider call and settle it afterward. */
export function createPostgresVoiceUsage(
  pool: Pick<Pool, "connect">,
  limits: VoiceUsageAmount
): VoiceUsage {
  return {
    async reserve(accountId, amount) {
      if (![amount.seconds, amount.characters].every((v) => Number.isSafeInteger(v) && v >= 0))
        throw new Error("Voice usage amounts must be nonnegative integers.");
      return transaction(pool, async (client) => {
        const day = (
          await client.query<{ day: string }>(
            "select (now() at time zone 'utc')::date::text as day"
          )
        ).rows[0]!.day;
        await client.query(
          "insert into voice_usage (account_id, usage_day) values ($1, $2) on conflict do nothing",
          [accountId, day]
        );
        await client.query(
          "select 1 from voice_usage where account_id=$1 and usage_day=$2 for update",
          [accountId, day]
        );
        // Expired reservations are reclaimed while the per-account/day row is locked.
        const expired = await client.query<{ seconds: number; characters: number }>(
          "delete from voice_usage_reservations where account_id=$1 and usage_day=$2 and expires_at <= now() returning seconds, characters",
          [accountId, day]
        );
        const stale = expired.rows.reduce(
          (sum, item) => ({
            seconds: sum.seconds + item.seconds,
            characters: sum.characters + item.characters
          }),
          { seconds: 0, characters: 0 }
        );
        if (stale.seconds || stale.characters)
          await client.query(
            "update voice_usage set reserved_seconds=reserved_seconds-$3, reserved_characters=reserved_characters-$4, seconds=seconds+$3, characters=characters+$4 where account_id=$1 and usage_day=$2",
            [accountId, day, stale.seconds, stale.characters]
          );
        const reserved = await client.query(
          "update voice_usage set reserved_seconds=reserved_seconds+$3, reserved_characters=reserved_characters+$4 where account_id=$1 and usage_day=$2 and seconds::bigint+reserved_seconds+$3 <= $5 and characters::bigint+reserved_characters+$4 <= $6 returning account_id",
          [accountId, day, amount.seconds, amount.characters, limits.seconds, limits.characters]
        );
        if (reserved.rowCount === 0) return null;
        const id = randomUUID();
        await client.query(
          "insert into voice_usage_reservations (id, account_id, usage_day, seconds, characters, expires_at) values ($1,$2,$3,$4,$5,now()+interval '10 minutes')",
          [id, accountId, day, amount.seconds, amount.characters]
        );
        return { id, accountId, day };
      });
    },
    async finish(reservation, success) {
      await transaction(pool, async (client) => {
        await client.query(
          "select 1 from voice_usage where account_id=$1 and usage_day=$2 for update",
          [reservation.accountId, reservation.day]
        );
        const removed = await client.query<{ seconds: number; characters: number }>(
          "delete from voice_usage_reservations where id=$1 and account_id=$2 and usage_day=$3 returning seconds, characters",
          [reservation.id, reservation.accountId, reservation.day]
        );
        const amount = removed.rows[0];
        if (!amount) return;
        await client.query(
          "update voice_usage set reserved_seconds=reserved_seconds-$3, reserved_characters=reserved_characters-$4, seconds=seconds+$5, characters=characters+$6 where account_id=$1 and usage_day=$2",
          [
            reservation.accountId,
            reservation.day,
            amount.seconds,
            amount.characters,
            success ? amount.seconds : 0,
            success ? amount.characters : 0
          ]
        );
      });
    }
  };
}
