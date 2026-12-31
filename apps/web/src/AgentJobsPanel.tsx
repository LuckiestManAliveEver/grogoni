import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AgentJobSummary,
  PublicDaemonTask,
  RuntimeToolName,
  TeamAgentWorkSummary
} from "@grogoni/shared-types";

import {
  agentJobTitle,
  allowAgentJob,
  askedLine,
  changeValue,
  fieldLabel,
  groupAgentJobs,
  loadAgentJobs,
  loadWorkingTasks,
  refuseAgentJob,
  stopWorkingTask,
  timeOfDay,
  undoAgentJob,
  workingTaskTitle
} from "./agent-jobs";
import {
  grantStandingTools,
  hasStandingGrants,
  saveAgentSettings,
  withInstructionPolicy
} from "./agent-policy-save";
import { getErrorMessage } from "./chat-message-plumbing";
import { fetchFreshJson } from "./api-helpers";
import { daemonTaskUpdatedEvent } from "./daemon-chat";
import { subscribeToJobMutations } from "./job-mutation-refresh";
import type { ActiveBusiness, AgentSettings } from "./grogoni-application-shared";
import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import { AgentChip } from "./AgentChip";
import { agentForJob, agentForTool } from "./soko-agents";
import { stepsForToday } from "./soko-steps";
import { AgentStepTrace } from "./AgentStepTrace";
import { HelperToolPermissions } from "./HelperToolPermissions";
import "./merchant-shell.css";

type View =
  { kind: "list" } | { kind: "receipt"; turnId: string } | { kind: "hire" } | { kind: "tools" };

export interface AgentJobsPanelProps {
  business: ActiveBusiness;
  agent: AgentSettings;
  onAgentChange: (agent: AgentSettings) => void;
  /** Opens the chat a job came from. */
  onOpenConversation: (conversationId: string) => void;
  /** Opens the Kazi screen straight on a sub-view (Leo's "Review"). */
  initialView?: View["kind"];
  language?: MerchantLanguage;
}

const pollMs = 15_000;

/**
 * Kazi (docs/agents/agent-jobs.md): what the shop's helpers are doing, as three groups a
 * shopkeeper reads at a glance - waiting for you, working, done today - with Allow/Refuse, Stop
 * and a receipt with Undo. It never shows sessions, turns or runtimes. Sub-views (receipt, add a
 * helper) replace the list inside the same module, like the Shop Hub's module detail.
 */
export function AgentJobsPanel({
  business,
  agent,
  onAgentChange,
  onOpenConversation,
  initialView = "list",
  language = merchantLanguage()
}: AgentJobsPanelProps) {
  const copy = merchantCopy(language);
  const [view, setView] = useState<View>(
    initialView === "hire" ? { kind: "hire" } : { kind: "list" }
  );
  const [jobs, setJobs] = useState<AgentJobSummary[] | null>(null);
  const [working, setWorking] = useState<PublicDaemonTask[]>([]);
  const [workingUnavailable, setWorkingUnavailable] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [everyStep, setEveryStep] = useState(false);
  const refreshSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const [nextJobs, workingResult] = await Promise.all([
        loadAgentJobs(business.id),
        loadWorkingTasks().then(
          (tasks) => ({ tasks, failed: false }),
          () => ({ tasks: [] as PublicDaemonTask[], failed: true })
        )
      ]);
      if (sequence !== refreshSequence.current) return;
      setJobs(nextJobs);
      if (!workingResult.failed) setWorking(workingResult.tasks);
      setWorkingUnavailable(workingResult.failed);
      setLoadState("ready");
    } catch {
      if (sequence !== refreshSequence.current) return;
      setLoadState((state) => (state === "ready" ? state : "error"));
    }
  }, [business.id]);

  useEffect(() => {
    setJobs(null);
    setWorking([]);
    setLoadState("loading");
    void refresh();
    const timer = window.setInterval(() => void refresh(), pollMs);
    const onTaskUpdate = () => void refresh();
    window.addEventListener(daemonTaskUpdatedEvent, onTaskUpdate);
    const unsubscribe = subscribeToJobMutations(business.id, onTaskUpdate);
    return () => {
      refreshSequence.current++;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener(daemonTaskUpdatedEvent, onTaskUpdate);
    };
  }, [business.id, refresh]);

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

  if (view.kind === "tools") {
    return (
      <HelperToolPermissions
        business={business}
        agent={agent}
        onAgentChange={onAgentChange}
        copy={copy}
        language={language}
        onBack={() => setView({ kind: "list" })}
      />
    );
  }

  if (view.kind === "hire") {
    return (
      <HireHelper
        business={business}
        agent={agent}
        language={language}
        onAgentChange={onAgentChange}
        onBack={() => setView({ kind: "list" })}
      />
    );
  }

  if (view.kind === "receipt") {
    const job = jobs?.find((item) => item.turnId === view.turnId);
    if (job !== undefined) {
      return (
        <JobReceipt
          job={job}
          language={language}
          busy={busy === `undo:${job.turnId}`}
          notice={notice}
          onBack={() => {
            setNotice("");
            setView({ kind: "list" });
          }}
          onUndo={() =>
            void act(
              `undo:${job.turnId}`,
              async () => {
                const undone = await undoAgentJob(business.id, job.turnId);
                setJobs((current) =>
                  (current ?? []).map((item) => (item.turnId === undone.turnId ? undone : item))
                );
              },
              copy.receipt.undoneNote
            )
          }
          onOpenConversation={
            job.conversationId === null
              ? null
              : () => onOpenConversation(job.conversationId as string)
          }
        />
      );
    }
  }

  const grouped = groupAgentJobs(jobs ?? []);
  const nothing =
    jobs !== null &&
    grouped.waiting.length === 0 &&
    working.length === 0 &&
    grouped.doneToday.length === 0 &&
    grouped.blockedToday.length === 0 &&
    grouped.earlier.length === 0 &&
    !workingUnavailable;

  return (
    <section className="merchant-jobs" aria-label={copy.kazi.title} lang={language}>
      {loadState === "loading" && jobs === null ? (
        <p className="merchant-note" role="status">
          {copy.kazi.loading}
        </p>
      ) : null}
      {loadState === "error" && jobs === null ? (
        <div className="merchant-note" role="status">
          <p>{copy.kazi.loadFailed}</p>
          <button type="button" className="secondary" onClick={() => void refresh()}>
            {copy.kazi.retry}
          </button>
        </div>
      ) : null}
      {nothing ? <p className="merchant-note">{copy.kazi.empty}</p> : null}
      {business.role === "owner" || business.role === "manager" ? (
        <TeamWorkSummary businessId={business.id} language={language} />
      ) : null}
      <div className="soko-kazi-views">
        <button
          type="button"
          className="secondary"
          aria-pressed={everyStep}
          onClick={() => setEveryStep((value) => !value)}
        >
          {copy.kazi.everyStep}
        </button>
        <button type="button" className="secondary" onClick={() => setView({ kind: "tools" })}>
          {copy.kazi.tools}
        </button>
      </div>
      {workingUnavailable ? (
        <div className="merchant-note" role="status">
          <p>{copy.kazi.workingUnavailable}</p>
          <button type="button" className="secondary" onClick={() => void refresh()}>
            {copy.kazi.retry}
          </button>
        </div>
      ) : null}

      {everyStep ? (
        <AgentStepTrace
          steps={stepsForToday(jobs ?? [], working, copy, language)}
          copy={copy}
          language={language}
          busy={busy}
          onAllow={(step) => {
            if (step.job !== null)
              void act(
                `allow:${step.id}`,
                () => allowAgentJob(business.id, step.job!),
                copy.kazi.allowed
              );
          }}
          onRefuse={(step) => {
            if (step.job !== null)
              void act(
                `refuse:${step.id}`,
                () => refuseAgentJob(business.id, step.job!),
                copy.kazi.refused
              );
          }}
          onOpen={(step) => setView({ kind: "receipt", turnId: step.id })}
        />
      ) : (
        <>
          {grouped.waiting.length > 0 ? (
            <section className="merchant-jobs-group waiting" aria-label={copy.kazi.waiting}>
              <h4>
                {copy.kazi.waiting} ({grouped.waiting.length})
              </h4>
              {grouped.waiting.map((job) => (
                <article className="merchant-job-card waiting" key={job.turnId}>
                  <AgentChip agent={agentForTool(job.toolName)} language={language} />
                  <strong>{agentJobTitle(job, copy, language)}</strong>
                  {/* What was asked, as typed: the reply here is the runtime's own confirmation prompt. */}
                  <p>
                    {askedLine(job, copy)}: “{job.message}”
                  </p>
                  <p>{job.response}</p>
                  <small>{timeOfDay(job.createdAt)}</small>
                  <div className="merchant-job-actions">
                    <button
                      type="button"
                      className="merchant-allow"
                      disabled={busy !== null}
                      aria-busy={busy === `allow:${job.turnId}`}
                      onClick={() =>
                        void act(
                          `allow:${job.turnId}`,
                          () => allowAgentJob(business.id, job),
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
                          () => refuseAgentJob(business.id, job),
                          copy.kazi.refused
                        )
                      }
                    >
                      {copy.kazi.refuse}
                    </button>
                  </div>
                </article>
              ))}
            </section>
          ) : null}

          {working.length > 0 ? (
            <section className="merchant-jobs-group" aria-label={copy.kazi.working}>
              <h4>
                {copy.kazi.working} ({working.length})
              </h4>
              <ul className="merchant-job-list">
                {working.map((task) => {
                  const title = workingTaskTitle(task, copy);
                  return (
                    <li key={task.id} className="merchant-job-row working">
                      <span className="merchant-job-pulse" aria-hidden="true" />
                      <span className="merchant-job-row-text">{title}</span>
                      {task.payload.kind === "agent" && task.payload.conversation ? (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            if (task.payload.kind === "agent" && task.payload.conversation)
                              onOpenConversation(task.payload.conversation.id);
                          }}
                        >
                          {copy.receipt.openChat}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="merchant-stop"
                        aria-label={copy.kazi.stopLabel(title)}
                        disabled={busy !== null}
                        onClick={() =>
                          void act(
                            `stop:${task.id}`,
                            () => stopWorkingTask(task.id),
                            copy.kazi.stopped
                          )
                        }
                      >
                        {copy.kazi.stop}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {grouped.doneToday.length > 0 ? (
            <JobRows
              label={`${copy.kazi.done} (${grouped.doneToday.length})`}
              jobs={grouped.doneToday}
              language={language}
              onOpen={(turnId) => setView({ kind: "receipt", turnId })}
            />
          ) : null}
          {grouped.blockedToday.length > 0 ? (
            <JobRows
              label={`${copy.kazi.blocked} (${grouped.blockedToday.length})`}
              jobs={grouped.blockedToday}
              language={language}
              onOpen={(turnId) => setView({ kind: "receipt", turnId })}
            />
          ) : null}
          {grouped.earlier.length > 0 ? (
            <JobRows
              label={`${copy.kazi.earlier} (${grouped.earlier.length})`}
              jobs={grouped.earlier}
              language={language}
              onOpen={(turnId) => setView({ kind: "receipt", turnId })}
            />
          ) : null}
        </>
      )}

      <p className="merchant-note" role="status" aria-live="polite">
        {notice}
      </p>
      <button
        type="button"
        className="merchant-add-helper"
        onClick={() => setView({ kind: "hire" })}
      >
        <span aria-hidden="true">+</span> {copy.kazi.addHelper}
      </button>
    </section>
  );
}

function TeamWorkSummary({
  businessId,
  language
}: {
  businessId: string;
  language: MerchantLanguage;
}) {
  const copy = merchantCopy(language);
  const [team, setTeam] = useState<TeamAgentWorkSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let sequence = 0;
    setTeam(null);
    setFailed(false);
    async function refresh() {
      const request = ++sequence;
      try {
        const result = await fetchFreshJson<{ team: TeamAgentWorkSummary }>(
          `/businesses/${encodeURIComponent(businessId)}/runtime/jobs?scope=team`
        );
        if (alive && request === sequence && result.team) {
          setTeam(result.team);
          setFailed(false);
        }
      } catch {
        if (alive && request === sequence) setFailed(true);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), pollMs);
    const unsubscribe = subscribeToJobMutations(businessId, () => void refresh());
    return () => {
      alive = false;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [businessId]);
  return (
    <section aria-label={copy.kazi.teamTitle}>
      <h4>{copy.kazi.teamTitle}</h4>
      {failed ? (
        <p role="status">{copy.kazi.teamUnavailable}</p>
      ) : team ? (
        <>
          <p>{copy.kazi.teamCounts(team.done, team.blocked)}</p>
          {team.recent?.length ? (
            <ul>
              {team.recent.map((item, index) => (
                <li key={`${item.occurredAt}-${index}`}>
                  {item.label?.[language] ?? copy.kazi.teamTask} ·{" "}
                  {item.state === "done" ? copy.receipt.done : copy.kazi.blocked} ·{" "}
                  {new Date(item.occurredAt).toLocaleString()}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p>{copy.kazi.loading}</p>
      )}
    </section>
  );
}

function JobRows({
  label,
  jobs,
  language,
  onOpen
}: {
  label: string;
  jobs: AgentJobSummary[];
  language: MerchantLanguage;
  onOpen: (turnId: string) => void;
}) {
  const copy = merchantCopy(language);
  return (
    <section className="merchant-jobs-group" aria-label={label}>
      <h4>{label}</h4>
      <ul className="merchant-job-list">
        {jobs.map((job) => (
          <li key={job.turnId}>
            <button
              type="button"
              className={`merchant-job-row ${job.state}`}
              onClick={() => onOpen(job.turnId)}
            >
              <span className="merchant-job-mark" aria-hidden="true">
                {job.state === "done" ? (job.receipt?.undoneAt ? "↺" : "✓") : "!"}
              </span>
              <AgentChip agent={agentForTool(job.toolName)} language={language} short />
              <span className="merchant-job-row-text">{agentJobTitle(job, copy, language)}</span>
              <small>{timeOfDay(job.executedAt ?? job.createdAt)}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A finished job: what changed (before → after), the request and reply, and Undo. */
export function JobReceipt({
  job,
  language,
  busy,
  notice,
  onBack,
  onUndo,
  onOpenConversation
}: {
  job: AgentJobSummary;
  language: MerchantLanguage;
  busy: boolean;
  notice: string;
  onBack: () => void;
  onUndo: () => void;
  onOpenConversation: (() => void) | null;
}) {
  const copy = merchantCopy(language);
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus(), []);
  const receipt = job.receipt;
  const undone = receipt?.undoneAt != null;
  return (
    <section
      className="merchant-receipt"
      aria-label={agentJobTitle(job, copy, language)}
      lang={language}
    >
      <button type="button" className="shop-hub-back" ref={backRef} onClick={onBack}>
        <span aria-hidden="true">←</span> {copy.receipt.back}
      </button>
      <p className={`merchant-receipt-state ${undone ? "undone" : job.state}`}>
        {undone
          ? copy.receipt.undone
          : job.state === "done"
            ? copy.receipt.done
            : copy.kazi.blocked}
        {" · "}
        {timeOfDay(receipt?.undoneAt ?? job.executedAt ?? job.createdAt)}
      </p>
      <h3>{agentJobTitle(job, copy, language)}</h3>

      <section aria-label={copy.receipt.whatChanged}>
        <h4>{copy.receipt.whatChanged}</h4>
        {receipt === null || receipt.changes.length === 0 ? (
          <p className="merchant-note">{copy.receipt.noChanges}</p>
        ) : (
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
                    <span>
                      {change.before === null ? copy.receipt.created : copy.receipt.removed}
                    </span>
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
        )}
      </section>

      <p className="merchant-receipt-asked">
        <span>{askedLine(job, copy)}:</span> {job.message}
      </p>
      {onOpenConversation !== null ? (
        <button type="button" className="secondary merchant-wide" onClick={onOpenConversation}>
          {copy.receipt.openChat}
        </button>
      ) : null}

      {undone ? (
        <p className="merchant-note">{copy.receipt.undoneNote}</p>
      ) : receipt?.undo ? (
        <button
          type="button"
          className="merchant-undo"
          disabled={busy}
          aria-busy={busy}
          onClick={onUndo}
        >
          {busy ? copy.receipt.undoing : copy.receipt.undo}
        </button>
      ) : job.state === "done" ? (
        <p className="merchant-note">{copy.receipt.notUndoable}</p>
      ) : null}
      <p className="merchant-note" role="status" aria-live="polite">
        {notice}
      </p>
    </section>
  );
}

type HireJobId = "answer" | "stock" | "customers" | "invoices";

/** The standing grants each job turns on (docs/agents/delegated-authority.md enforces them). */
export const hireJobTools: Record<HireJobId, RuntimeToolName[]> = {
  answer: ["invoice.draft"],
  stock: ["product.update", "receipt.scan"],
  customers: ["customer.create", "customer.update"],
  invoices: ["invoice.draft"]
};

const hireJobDays = 30;

/**
 * Adding a helper: a job a shopkeeper recognises, three lines of what it will and won't do, and
 * one limit. Underneath it is the agent profile the settings page edits: "Answer customers" puts
 * the shop's agent live with an optional discount limit; the record-keeping jobs add 30-day
 * standing grants. Anything that moves money or messages people still asks every time.
 */
export function HireHelper({
  business,
  agent,
  language,
  onAgentChange,
  onBack
}: {
  business: ActiveBusiness;
  agent: AgentSettings;
  language: MerchantLanguage;
  onAgentChange: (agent: AgentSettings) => void;
  onBack: () => void;
}) {
  const copy = merchantCopy(language);
  const [selected, setSelected] = useState<HireJobId>("answer");
  const [discount, setDiscount] = useState(String(agent.instructionPolicy.maximumDiscountPercent));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus(), []);

  const job = copy.hire.jobs[selected];
  const isOn = (id: HireJobId) =>
    id === "answer"
      ? agent.status === "active"
      : hasStandingGrants(agent.instructionPolicy, hireJobTools[id]);

  async function start() {
    setSaving(true);
    setMessage("");
    try {
      let next = agent;
      if (selected === "answer") {
        const percent = Math.min(Math.max(Number(discount) || 0, 0), 100);
        next = grantStandingTools(
          withInstructionPolicy(
            { ...next, status: "active" },
            { negotiationAllowed: percent > 0, maximumDiscountPercent: percent }
          ),
          hireJobTools.answer,
          hireJobDays
        );
      } else {
        next = grantStandingTools(next, hireJobTools[selected], hireJobDays);
      }
      onAgentChange(await saveAgentSettings(business, next));
      setMessage(copy.hire.started(job.title));
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="merchant-hire" aria-label={copy.kazi.addHelper} lang={language}>
      <button type="button" className="shop-hub-back" ref={backRef} onClick={onBack}>
        <span aria-hidden="true">←</span> {copy.receipt.back}
      </button>
      <h3>{copy.hire.title}</h3>
      <p className="merchant-note">{copy.hire.intro}</p>
      <div className="merchant-hire-grid" role="group" aria-label={copy.hire.title}>
        {(Object.keys(copy.hire.jobs) as HireJobId[]).map((id) => (
          <button
            key={id}
            type="button"
            className="merchant-hire-option"
            aria-pressed={selected === id}
            onClick={() => setSelected(id)}
          >
            <strong>{copy.hire.jobs[id].title}</strong>
            <AgentChip agent={agentForJob[id]} language={language} />
            {isOn(id) ? <small className="merchant-on">{copy.hire.alreadyOn}</small> : null}
          </button>
        ))}
      </div>
      <article className="merchant-hire-detail">
        <h4>{job.title}</h4>
        <ul>
          {job.does.map((line) => (
            <li key={line} className="does">
              {line}
            </li>
          ))}
          <li className="asks">{job.asks}</li>
        </ul>
        {selected === "answer" ? (
          <label className="merchant-field">
            <span>{copy.hire.discountLabel}</span>
            <input
              inputMode="numeric"
              type="number"
              min={0}
              max={100}
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
            />
          </label>
        ) : null}
        <p className="merchant-note">{copy.hire.asksFirst}</p>
      </article>
      <button
        type="button"
        className="merchant-primary"
        disabled={saving}
        aria-busy={saving}
        onClick={() => void start()}
      >
        {saving ? copy.hire.saving : copy.hire.start}
      </button>
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
