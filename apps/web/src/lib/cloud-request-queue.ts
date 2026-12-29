/** Snapshot-backed domain requests take an actor/store lock on the Edge API. Sending a shop's
 * entire startup burst together makes requests time out waiting for each other. Keep one in
 * flight per tab. What waits is served in this order, first come first served within each: user
 * mutations, reads of a screen the person opened (`opened` in getJson), reads that must be fresh
 * (fetchFreshJson, which polling uses too), other background reads.
 * Authentication, daemon leases and preview streams use independent paths and bypass this queue,
 * as do the requests of a message the user just sent (`urgent` in apiFetch/postJson).
 */
export const requestPriority = { background: 0, fresh: 1, opened: 2, action: 3 } as const;
export type RequestPriority = (typeof requestPriority)[keyof typeof requestPriority];

export function createCloudRequestQueue() {
  const waiting: Array<{ priority: RequestPriority; start: () => void }> = [];
  let active = false;
  function drain() {
    if (active) return;
    const next = waiting.shift();
    if (!next) return;
    active = true;
    next.start();
  }
  return function run<T>(
    action: () => Promise<T>,
    priority: RequestPriority = requestPriority.background,
    signal?: AbortSignal
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const abort = () => {
        const index = waiting.indexOf(entry);
        if (index !== -1) {
          waiting.splice(index, 1);
          reject(signal?.reason);
        }
      };
      const entry = {
        priority,
        start() {
          signal?.removeEventListener("abort", abort);
          void Promise.resolve()
            .then(action)
            .then(resolve, reject)
            .finally(() => {
              active = false;
              drain();
            });
        }
      };
      signal?.addEventListener("abort", abort, { once: true });
      const firstLower = waiting.findIndex((item) => item.priority < priority);
      if (firstLower === -1) waiting.push(entry);
      else waiting.splice(firstLower, 0, entry);
      drain();
    });
  };
}

export function isSnapshotRequest(url: string): boolean {
  return !/\/(?:auth\/|health(?:[/?]|$)|v1\/daemon\/|v1\/agent-turns\/|v1\/chat\/images\/read(?:[/?]|$)|v1\/ai\/turn-stream\/)/u.test(
    url
  );
}
export const queueCloudRequest = createCloudRequestQueue();
