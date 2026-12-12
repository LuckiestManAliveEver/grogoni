import { useCallback, useEffect, useState } from "react";
import type { AgentJobSummary } from "@grogoni/shared-types";

import { agentJobTitle, allowAgentJob, loadAgentJobs, refuseAgentJob } from "./agent-jobs";
import { AgentChip } from "./AgentChip";
import { getErrorMessage } from "./chat-message-plumbing";
import { subscribeToJobMutations } from "./job-mutation-refresh";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { agentForTool } from "./soko-agents";
import { toolCommand } from "./soko-steps";

const pollMs = 15_000;

/** A helper's waiting job that belongs to this chat. */
export function waitingJobsForConversation(
  jobs: readonly AgentJobSummary[],
  conversationId: string
): AgentJobSummary[] {
  return jobs.filter(
    (job) =>
      job.state === "waiting" &&
      job.conversationId === conversationId &&
      job.confirmationToken !== null
  );
}

/**
 * The shop room's agent cards with their own Allow / Refuse (mockup screen 2): any helper job
 * that is waiting for the owner and came from this chat, with who asks, what it would do and its
 * /command. Allow and Refuse are the same calls Kazi makes, so the planner still decides.
 */
export function RoomApprovals({
  businessId,
  conversationId
}: {
  businessId: string | null;
  conversationId: string | null;
}) {
  const language = merchantLanguage();
  const copy = merchantCopy(language);
  const [jobs, setJobs] = useState<AgentJobSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (businessId === null || conversationId === null) return;
    try {
      setJobs(waitingJobsForConversation(await loadAgentJobs(businessId), conversationId));
    } catch {
      // A failed refresh keeps the cards already shown; Kazi has the full list.
    }
  }, [businessId, conversationId]);

  useEffect(() => {
    setJobs([]);
    if (businessId === null || conversationId === null) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), pollMs);
    const unsubscribe = subscribeToJobMutations(businessId, () => void refresh());
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [businessId, conversationId, refresh]);

  if (businessId === null || (jobs.length === 0 && notice === "")) return null;

  async function act(key: string, action: () => Promise<void>, done: string) {
    setBusy(key);
    setNotice("");
    try {
      await action();
      setNotice(done);
      await refresh();
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="soko-room-approvals" aria-label={copy.kazi.waiting} lang={language}>
      {jobs.map((job) => (
        <article key={job.turnId} className="merchant-job-card waiting">
          <AgentChip agent={agentForTool(job.toolName)} language={language} />
          <strong>{agentJobTitle(job, copy, language)}</strong>
          <code>{toolCommand(job.toolName)}</code>
          <p>{job.response}</p>
          <div className="merchant-job-actions">
            <button
              type="button"
              className="merchant-allow"
              disabled={busy !== null}
              aria-busy={busy === `allow:${job.turnId}`}
              onClick={() =>
                void act(
                  `allow:${job.turnId}`,
                  () => allowAgentJob(businessId, job),
                  copy.kazi.allowed
                )
              }
            >
              {copy.kazi.allow}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy !== null}
              aria-busy={busy === `refuse:${job.turnId}`}
              onClick={() =>
                void act(
                  `refuse:${job.turnId}`,
                  () => refuseAgentJob(businessId, job),
                  copy.kazi.refused
                )
              }
            >
              {copy.kazi.refuse}
            </button>
          </div>
        </article>
      ))}
      <p className="merchant-note" role="status" aria-live="polite">
        {notice}
      </p>
    </section>
  );
}
