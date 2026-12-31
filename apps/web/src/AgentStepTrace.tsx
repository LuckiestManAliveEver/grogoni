import { timeOfDay } from "./agent-jobs";
import { AgentChip } from "./AgentChip";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";
import type { SokoStep, SokoStepState } from "./soko-steps";

const statePaths: Record<SokoStepState, string> = {
  done: "M5 12.5l4.5 4.5L19 7.5",
  working: "M12 6v6l4 2",
  waiting: "M12 7v6M12 16.5v.5",
  blocked: "M7 7l10 10M17 7L7 17"
};

function StepStateIcon({ state }: { state: SokoStepState }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={statePaths[state]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Every step a helper took today, as the mockup's "Tools in use" list: what the step was in plain
 * words, the /command that runs the same tool, who did it and whether it is done, working, waiting
 * for the owner or stopped. Waiting steps keep Allow and Refuse; done steps open their receipt.
 */
export function AgentStepTrace({
  steps,
  copy,
  language,
  busy,
  onAllow,
  onRefuse,
  onOpen
}: {
  steps: readonly SokoStep[];
  copy: MerchantCopy;
  language: MerchantLanguage;
  busy: string | null;
  onAllow: (step: SokoStep) => void;
  onRefuse: (step: SokoStep) => void;
  onOpen: (step: SokoStep) => void;
}) {
  const waiting = steps.some((step) => step.state === "waiting");
  return (
    <section className="soko-step-trace" aria-label={copy.kazi.stepsTitle}>
      <h4>{copy.kazi.stepsTitle}</h4>
      {steps.length === 0 ? (
        <p className="merchant-note">{copy.kazi.stepsEmpty}</p>
      ) : (
        <ol className="soko-steps">
          {steps.map((step) => (
            <li key={step.id} className={`soko-step ${step.state}`}>
              <span className="soko-step-state">
                <StepStateIcon state={step.state} />
              </span>
              <div className="soko-step-body">
                <strong>{step.label}</strong>
                {step.command === null ? null : <code>{step.command}</code>}
                <small>
                  <span className="soko-step-state-label">{copy.kazi.stepState[step.state]}</span>
                  {" · "}
                  {timeOfDay(step.at)}
                </small>
                {/* An outside agent's words or order, in full, before Allow. */}
                {step.state === "waiting" && step.job?.outsideAgent ? (
                  <p className="merchant-note merchant-job-request">{step.job.response}</p>
                ) : null}
                {step.state === "waiting" ? (
                  <div className="merchant-job-actions">
                    <button
                      type="button"
                      className="merchant-allow"
                      disabled={busy !== null}
                      aria-busy={busy === `allow:${step.id}`}
                      onClick={() => onAllow(step)}
                    >
                      {copy.kazi.allow}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy !== null}
                      aria-busy={busy === `refuse:${step.id}`}
                      onClick={() => onRefuse(step)}
                    >
                      {copy.kazi.refuse}
                    </button>
                  </div>
                ) : null}
              </div>
              <span className="soko-step-side">
                <AgentChip agent={step.agent} language={language} short />
                {step.job !== null && step.state !== "waiting" ? (
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`${copy.kazi.open}: ${step.label}`}
                    onClick={() => onOpen(step)}
                  >
                    {copy.kazi.open}
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {waiting ? <p className="soko-step-note">{copy.kazi.nothingChangedYet}</p> : null}
    </section>
  );
}
