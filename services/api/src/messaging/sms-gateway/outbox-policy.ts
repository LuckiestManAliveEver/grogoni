/** Durable dispatch queue policy (Phase 6). Pure functions; the dispatcher applies them. */
export const smsOutboxPolicy = {
  maxAttempts: 6,
  baseBackoffMs: 5_000,
  maxBackoffMs: 10 * 60_000,
  /** Worker lease; a crashed worker's row is recovered (and reconciled) after this. */
  leaseMs: 60_000,
  /** A message the phone has not taken within this window expires instead of arriving late. */
  ttlSeconds: 6 * 60 * 60,
  /** Upstream TTL is set slightly shorter so the phone never sends after Grogoni expired it. */
  upstreamTtlSeconds: 6 * 60 * 60 - 120,
  claimBatch: 25,
  maxTextLength: 1_600
} as const;

/** Exponential backoff with deterministic jitter (derived from the id, testable). */
export function smsRetryDelayMs(attempt: number, id: string): number {
  const exponential = Math.min(
    smsOutboxPolicy.maxBackoffMs,
    smsOutboxPolicy.baseBackoffMs * 2 ** Math.max(0, attempt - 1)
  );
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  const jitter = (hash % 1000) / 1000;
  return Math.round(exponential * (0.8 + 0.4 * jitter));
}

export function shouldDeadLetter(attempts: number): boolean {
  return attempts >= smsOutboxPolicy.maxAttempts;
}
