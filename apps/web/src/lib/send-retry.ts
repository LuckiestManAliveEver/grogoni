import { isRetryableApiRequestError } from "./api";

/** Waits before each automatic retry of a send the server was too busy to take. */
export const busySendRetryDelaysMs = [1_500, 4_000, 8_000];

/**
 * Runs a send, and if the server was busy or out of reach, runs it again after a short wait.
 * Only for a send that carries an idempotency key, so a retry can never deliver it twice.
 * Any other error, or the last failed retry, is thrown to the caller.
 */
export async function retryBusySend<T>(
  send: () => Promise<T>,
  onRetrying: (attempt: number) => void,
  delaysMs: readonly number[] = busySendRetryDelaysMs
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      const delay = delaysMs[attempt];
      if (delay === undefined || !isRetryableApiRequestError(error)) throw error;
      onRetrying(attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
