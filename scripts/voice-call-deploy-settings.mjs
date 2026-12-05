// The voice call rollout is a required, explicit choice at every Edge API deployment
// (docs/implementation/voice-conversation-production-readiness.md, release runbook). Left unset,
// the API offers calls to everyone; a deployment must never decide that by omission, so
// `pnpm deploy:api:supabase` stops before building or uploading anything until
// VOICE_CALL_ROLLOUT is set, and then sends it (and VOICE_CALL_ACCOUNTS, when given) to the
// function as secrets. The accepted values match services/api/src/cp2/voice/voice-rollout.ts.

const accountPattern = /^[A-Za-z0-9_-]{1,80}$/u;

const missing =
  "VOICE_CALL_ROLLOUT is required for an Edge API deployment: choose who is offered voice calls. " +
  'Use "off" (no one; VOICE_CALL_ACCOUNTS test accounts only), a percentage such as "5%", or ' +
  '"on" (everyone). Set it in the ignored root .env or the command line, e.g. ' +
  "VOICE_CALL_ROLLOUT=off VOICE_CALL_ACCOUNTS=<test account ids> pnpm deploy:api:supabase";

/** The rollout as the API reads it, normalized ("on", "off" or "N%"). Throws when unset or invalid. */
export function readRequiredVoiceCallRollout(env) {
  const raw = env.VOICE_CALL_ROLLOUT?.trim().toLowerCase() ?? "";
  if (!raw) throw new Error(missing);
  if (raw === "on" || raw === "off") return raw;
  const match = /^(\d{1,3})%$/u.exec(raw);
  const percent = match ? Number(match[1]) : Number.NaN;
  if (!Number.isInteger(percent) || percent < 0 || percent > 100)
    throw new Error('VOICE_CALL_ROLLOUT must be "on", "off" or a percentage such as "10%".');
  return `${percent}%`;
}

/** Comma-separated account ids, normalized; null when not given (the existing secret is kept). */
export function readVoiceCallAccounts(env) {
  const raw = env.VOICE_CALL_ACCOUNTS;
  if (raw === undefined || raw.trim() === "") return null;
  const accounts = [
    ...new Set(
      raw
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ];
  for (const account of accounts)
    if (!accountPattern.test(account))
      throw new Error("VOICE_CALL_ACCOUNTS must be comma-separated account ids.");
  return accounts.join(",");
}

/** The secrets a deployment sets for voice calls; throws (with what to do) before any upload. */
export function voiceCallDeploySecrets(env) {
  const rollout = readRequiredVoiceCallRollout(env);
  const accounts = readVoiceCallAccounts(env);
  return [
    { name: "VOICE_CALL_ROLLOUT", value: rollout },
    ...(accounts === null ? [] : [{ name: "VOICE_CALL_ACCOUNTS", value: accounts }])
  ];
}

/** One line for the deployment log: the choice, never the account ids. */
export function describeVoiceCallRollout(secrets) {
  const rollout = secrets.find((secret) => secret.name === "VOICE_CALL_ROLLOUT")?.value;
  const accounts = secrets.find((secret) => secret.name === "VOICE_CALL_ACCOUNTS")?.value;
  return {
    voiceCallRollout: rollout,
    voiceCallTestAccounts: accounts === undefined ? "unchanged" : accounts.split(",").length
  };
}
