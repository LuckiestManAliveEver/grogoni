import { useEffect, useState } from "react";
import type { AgentJobSummary } from "@grogoni/shared-types";

import { loadAgentJobs } from "../agent-jobs";
import { subscribeToJobMutations } from "../job-mutation-refresh";

const pollMs = 30_000;

/**
 * The shop's helper jobs for the shell: the Kazi badge, Leo's first row and the seller canvas's
 * job turns (docs/agents/agent-jobs.md). Polls while enabled, reloads when `revision` changes
 * (Kazi closing after an Allow/Refuse) and after this tab changes a runtime in the shop. A failed
 * read keeps the last list rather than flashing empty.
 */
export function useAgentJobs(
  businessId: string | null,
  enabled: boolean,
  revision = 0
): AgentJobSummary[] {
  const [jobs, setJobs] = useState<AgentJobSummary[]>([]);

  useEffect(() => {
    if (!enabled || businessId === null) {
      setJobs([]);
      return;
    }
    let live = true;
    let sequence = 0;
    const load = () => {
      const request = ++sequence;
      return loadAgentJobs(businessId)
        .then((loaded) => {
          if (live && request === sequence) setJobs(loaded);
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

  return jobs;
}

/** How many jobs wait for the owner's Allow or Refuse. */
export function waitingJobCount(jobs: readonly AgentJobSummary[]): number {
  return jobs.filter((job) => job.state === "waiting").length;
}
