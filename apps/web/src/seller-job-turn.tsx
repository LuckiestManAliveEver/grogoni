import { useEffect, useRef, useState } from "react";
import type { AgentJobSummary, ConversationView } from "@grogoni/shared-types";

import { AgentChip } from "./AgentChip";
import { postJson } from "./api-helpers";
import {
  agentJobTitle,
  allowAgentJob,
  changeValue,
  fieldLabel,
  refuseAgentJob,
  timeOfDay,
  undoAgentJob
} from "./agent-jobs";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { sellerTodayDay } from "./seller-today-turn";
import { agentForTool } from "./soko-agents";
import { getErrorMessage } from "./chat-message-plumbing";

/*
 * The seller canvas's job turns (docs/frontend/frontend.md, "Seller canvas", PR 3). Kazi's work
 * comes to the conversation: a helper's job from another chat (a storefront customer, WhatsApp,
 * an agent session) that waits for the owner, or changed the shop today, is posted once into the
 * home conversation, and the owner answers it there: Allow or Refuse, then Undo from its receipt.
 * The message holds only the turn's id; the card is drawn from the live job list.
 */

/** Idempotent per job: a retry, a second tab or a second device never posts it twice. */
export function sellerJobClientMessageId(turnId: string): string {
  return `seller-job-${turnId}`;
}

/**
 * The jobs the open home conversation should show and does not yet: today's (owner's local day),
 * from another chat, and either waiting or done with a receipt. A job from this conversation
 * already has its confirmation card or reply in the thread.
 */
export function jobsNeedingTurns(
  jobs: readonly AgentJobSummary[],
  view: ConversationView | null,
  shopId: string | null,
  now: Date = new Date()
): AgentJobSummary[] {
  if (view === null || shopId === null || view.conversation.kind !== "personal") return [];
  if (view.conversation.activeShopId !== shopId && view.conversation.activeShopId !== null)
    return [];
  const shown = new Set(
    view.messages.flatMap((message) =>
      message.content.type === "seller-job" ? [message.content.turnId] : []
    )
  );
  const today = sellerTodayDay(now);
  return jobs.filter(
    (job) =>
      !shown.has(job.turnId) &&
      job.conversationId !== view.conversation.id &&
      sellerTodayDay(new Date(job.createdAt)) === today &&
      (job.state === "waiting" || (job.state === "done" && job.receipt !== null))
  );
}

/**
 * Posts a turn for each job the canvas should show, oldest first, then reloads the thread once.
 * One attempt per job on this page; a failed post leaves the job in Kazi, as before.
 */
export function useSellerJobTurns(input: {
  enabled: boolean;
  shopId: string | null;
  view: ConversationView | null;
  jobs: readonly AgentJobSummary[];
  onPosted: (conversationId: string) => void;
}) {
  const attempted = useRef(new Set<string>());
  const onPosted = useRef(input.onPosted);
  onPosted.current = input.onPosted;
  const pending = input.enabled
    ? jobsNeedingTurns(input.jobs, input.view, input.shopId).filter(
        (job) => !attempted.current.has(job.turnId)
      )
    : [];
  const conversationId = input.view?.conversation.id ?? null;
  const pendingKey = pending.map((job) => job.turnId).join(",");

  useEffect(() => {
    if (pending.length === 0 || conversationId === null || input.shopId === null) return;
    const shopId = input.shopId;
    for (const job of pending) attempted.current.add(job.turnId);
    const oldestFirst = [...pending].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    void (async () => {
      let posted = false;
      for (const job of oldestFirst) {
        try {
          await postJson("/v1/messages", {
            conversationId,
            clientMessageId: sellerJobClientMessageId(job.turnId),
            author: "agent",
            content: { type: "seller-job", shopId, turnId: job.turnId },
            clientTimestamp: new Date().toISOString()
          });
          posted = true;
        } catch {
          // This job stays in Kazi; the others still come to the canvas.
        }
      }
      if (posted) onPosted.current(conversationId);
    })();
    // pendingKey stands for the pending list's contents.
  }, [pendingKey, conversationId, input.shopId]);
}

/** A job turn in the thread, drawn from the live job list. */
export function SellerJobTurn({
  businessId,
  turnId,
  jobs
}: {
  businessId: string;
  turnId: string;
  jobs: readonly AgentJobSummary[];
}) {
  const job = jobs.find((item) => item.turnId === turnId);
  const language = merchantLanguage();
  const copy = merchantCopy(language);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  // Older than the job list reaches (it keeps the newest 50), or another account's.
  if (job === undefined) return <p className="seller-job-record">A helper's job</p>;

  async function act(key: string, action: () => Promise<unknown>, done: string) {
    setBusy(key);
    setNotice("");
    try {
      await action();
      if (mounted.current) setNotice(done);
    } catch (error) {
      if (mounted.current) setNotice(getErrorMessage(error));
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  const title = agentJobTitle(job, copy, language);
  const receipt = job.receipt;
  const undone = receipt?.undoneAt != null;
  return (
    <section
      className={`seller-job-turn merchant-job-card ${undone ? "undone" : job.state}`}
      aria-label={title}
      lang={language}
    >
      <AgentChip agent={agentForTool(job.toolName)} language={language} />
      <strong>{title}</strong>
      <p>
        {copy.receipt.youAsked}: “{job.message}”
      </p>
      {job.state === "waiting" ? (
        <>
          <p>{job.response}</p>
          <div className="merchant-job-actions">
            <button
              type="button"
              className="merchant-allow"
              disabled={busy !== null}
              aria-busy={busy === "allow"}
              onClick={() =>
                void act("allow", () => allowAgentJob(businessId, job), copy.kazi.allowed)
              }
            >
              {copy.kazi.allow}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy !== null}
              aria-busy={busy === "refuse"}
              onClick={() =>
                void act("refuse", () => refuseAgentJob(businessId, job), copy.kazi.refused)
              }
            >
              {copy.kazi.refuse}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className={`merchant-receipt-state ${undone ? "undone" : job.state}`}>
            {undone
              ? copy.receipt.undone
              : job.state === "done"
                ? copy.receipt.done
                : copy.kazi.blocked}
            {" · "}
            {timeOfDay(receipt?.undoneAt ?? job.executedAt ?? job.createdAt)}
          </p>
          {receipt !== null && receipt.changes.length > 0 ? (
            <dl className="merchant-receipt-changes">
              {receipt.changes.map((change) => (
                <div key={`${change.entityId}:${change.field}`}>
                  <dt>
                    {change.field === "record"
                      ? change.label
                      : `${change.label} · ${fieldLabel(change, copy)}`}
                  </dt>
                  <dd>
                    {change.field === "record" ? (
                      change.before === null ? (
                        copy.receipt.created
                      ) : (
                        copy.receipt.removed
                      )
                    ) : (
                      <>
                        <s>{changeValue(change, change.before)}</s>
                        <span aria-hidden="true"> → </span>
                        <span className="visually-hidden"> to </span>
                        <strong>{changeValue(change, change.after)}</strong>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {undone ? (
            <p className="merchant-note">{copy.receipt.undoneNote}</p>
          ) : receipt?.undo ? (
            <button
              type="button"
              className="merchant-undo"
              disabled={busy !== null}
              aria-busy={busy === "undo"}
              onClick={() =>
                void act(
                  "undo",
                  () => undoAgentJob(businessId, job.turnId),
                  copy.receipt.undoneNote
                )
              }
            >
              {busy === "undo" ? copy.receipt.undoing : copy.receipt.undo}
            </button>
          ) : null}
        </>
      )}
      <p className="merchant-note" role="status" aria-live="polite">
        {notice}
      </p>
    </section>
  );
}
