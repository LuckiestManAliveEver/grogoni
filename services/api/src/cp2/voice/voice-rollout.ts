import { createHash } from "node:crypto";

/**
 * Who is offered hands-free voice calls, for a staged rollout (internal accounts, a small cohort,
 * then everyone) and a kill switch that needs no deploy. Voice typing, read-aloud and voice notes
 * are not affected.
 *
 * VOICE_CALL_ROLLOUT: unset or "on" (everyone, the behaviour before rollout control existed),
 * "off" (no one), or "N%" (a stable N percent of accounts: the same account is always in or out,
 * so raising N only ever adds people). VOICE_CALL_ACCOUNTS: comma-separated account ids that are
 * always offered calls (test accounts), whatever the rollout says, unless it is "off".
 *
 * This decides whether the app shows the call icon (POST /v1/voice/status). It is a rollout
 * control, not a permission: a call only sends ordinary text messages, which every signed-in
 * member may send anyway, under the same authorization and confirmation rules.
 */
export interface VoiceCallRollout {
  mode: "on" | "off" | "percent";
  percent: number;
  accounts: ReadonlySet<string>;
}

const accountPattern = /^[A-Za-z0-9_-]{1,80}$/u;

export function readVoiceCallRollout(
  environment: NodeJS.ProcessEnv = process.env
): VoiceCallRollout {
  const raw = environment.VOICE_CALL_ROLLOUT?.trim().toLowerCase() ?? "";
  const accounts = new Set(
    (environment.VOICE_CALL_ACCOUNTS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
  );
  for (const account of accounts)
    if (!accountPattern.test(account))
      throw new Error("VOICE_CALL_ACCOUNTS must be comma-separated account ids.");
  if (raw === "" || raw === "on") return { mode: "on", percent: 100, accounts };
  if (raw === "off") return { mode: "off", percent: 0, accounts };
  const match = /^(\d{1,3})%$/u.exec(raw);
  const percent = match ? Number(match[1]) : Number.NaN;
  if (!Number.isInteger(percent) || percent < 0 || percent > 100)
    throw new Error('VOICE_CALL_ROLLOUT must be "on", "off" or a percentage such as "10%".');
  return { mode: "percent", percent, accounts };
}

/** The account's stable bucket, 0-99 (a hash of its id, so cohorts never reshuffle). */
export function voiceCallBucket(accountId: string): number {
  return createHash("sha256").update(`voice-call:${accountId}`).digest().readUInt32BE(0) % 100;
}

export function voiceCallsEnabledFor(rollout: VoiceCallRollout, accountId: string): boolean {
  if (rollout.mode === "off") return false;
  if (rollout.mode === "on" || rollout.accounts.has(accountId)) return true;
  return voiceCallBucket(accountId) < rollout.percent;
}
