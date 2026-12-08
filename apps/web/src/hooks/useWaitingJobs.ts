import { useEffect, useState } from "react";

import { loadAgentJobs } from "../agent-jobs";
import { subscribeToJobMutations } from "../job-mutation-refresh";

const pollMs = 30_000;

/**
 * How many of the helper's jobs wait for the owner (the Kazi badge and Leo's first row). Polls
 * while enabled and reloads when `revision` changes (Kazi closing after an Allow/Refuse). A failed
 * read keeps the last count rather than flashing zero.
 */
export function useWaitingJobs(businessId: string | null, enabled: boolean, revision = 0): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled || businessId === null) {
      setCount(0);
      return;
    }
    let live = true;
    let sequence = 0;
    const load = () => {
      const request = ++sequence;
      return loadAgentJobs(businessId)
        .then((jobs) => {
          if (live && request === sequence)
            setCount(jobs.filter((job) => job.state === "waiting").length);
        })
        .catch(() => undefined);
    };
    void load();
    const timer = window.setInterval(() => void load(), pollMs);
    const unsubscribe = subscribeToJobMutations(businessId, () => void load());
    return () => {
      live = false;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [businessId, enabled, revision]);

  return count;
}
