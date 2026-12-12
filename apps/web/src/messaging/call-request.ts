/**
 * "Piga simu" on the helper's contact card (mockup 6): the card asks for a call, then returns to
 * the chat, whose voice hook starts it once the chat can call. A request older than a few seconds
 * is dropped, so a call never starts by surprise later.
 */
const requestTtlMs = 10_000;
let requestedAt: number | null = null;

export function requestHelperCall(now: number = Date.now()): void {
  requestedAt = now;
}

export function takeHelperCallRequest(now: number = Date.now()): boolean {
  const pending = requestedAt !== null && now - requestedAt <= requestTtlMs;
  requestedAt = null;
  return pending;
}
