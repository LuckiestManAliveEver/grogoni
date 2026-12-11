import { useEffect, useRef, useState } from "react";
import type { RuntimeToolName } from "@grogoni/shared-types";

import { grantStandingTools, revokeStandingTools, saveAgentSettings } from "./agent-policy-save";
import { AgentChip } from "./AgentChip";
import { getErrorMessage } from "./chat-message-plumbing";
import type { ActiveBusiness, AgentSettings } from "./grogoni-application-shared";
import type { MerchantCopy, MerchantLanguage } from "./merchant-copy";
import { agentVoice } from "./soko-agents";
import type { SokoAgent } from "./soko-icons";
import { helperTools } from "./soko-steps";

const helpers: readonly SokoAgent[] = ["dots", "duets", "instinct"];

/** How long a "Yes" lasts: the grant's end date, like the settings page's default. */
export const helperToolGrantDays = 30;

/**
 * Per-helper tool permissions (the mockup's "Agent tool permissions"): for each of Dots, Duets
 * and Instinct, the tools it uses with Yes (a standing grant) or Ask (no grant), and the tools the
 * server always confirms shown locked. Saving is the same profile PUT as the settings page, so
 * the planner, not this screen, is what enforces it.
 */
export function HelperToolPermissions({
  business,
  agent,
  onAgentChange,
  copy,
  language,
  onBack
}: {
  business: ActiveBusiness;
  agent: AgentSettings;
  onAgentChange: (agent: AgentSettings) => void;
  copy: MerchantCopy;
  language: MerchantLanguage;
  onBack: () => void;
}) {
  const canChange = business.role === "owner" || business.role === "manager";
  const [saving, setSaving] = useState<RuntimeToolName | null>(null);
  const [message, setMessage] = useState("");
  const backRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => backRef.current?.focus(), []);

  async function choose(tool: RuntimeToolName, permission: "yes" | "ask") {
    setSaving(tool);
    setMessage("");
    try {
      const next =
        permission === "yes"
          ? grantStandingTools(agent, [tool], helperToolGrantDays)
          : revokeStandingTools(agent, [tool]);
      onAgentChange(await saveAgentSettings(business, next));
      setMessage(copy.kazi.toolsSaved);
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="soko-helper-tools" aria-label={copy.kazi.tools} lang={language}>
      <button type="button" className="shop-hub-back" ref={backRef} onClick={onBack}>
        <span aria-hidden="true">←</span> {copy.receipt.back}
      </button>
      <h3>{copy.kazi.tools}</h3>
      <p className="merchant-note">{copy.kazi.toolsIntro}</p>
      {canChange ? null : <p className="merchant-note">{copy.kazi.toolsOwnerOnly}</p>}
      {helpers.map((helper) => {
        const tools = helperTools(helper, agent.instructionPolicy);
        return (
          <article key={helper} className="soko-helper-tools-card">
            <header>
              <AgentChip agent={helper} language={language} />
              <small>{agentVoice[helper][language]}</small>
            </header>
            {tools.every((tool) => tool.permission === "locked") ? (
              <p className="merchant-note">{copy.kazi.toolsNone}</p>
            ) : null}
            <ul>
              {tools.map((tool) => (
                <li key={tool.tool} className={`soko-helper-tool ${tool.permission}`}>
                  <span className="soko-helper-tool-name">
                    <strong>{tool.label[language]}</strong>
                    <code>/{tool.tool}</code>
                    {tool.permission === "yes" ? (
                      <small>{copy.kazi.toolYesNote(helperToolGrantDays)}</small>
                    ) : null}
                  </span>
                  {tool.permission === "locked" ? (
                    <span className="soko-helper-tool-locked">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor" />
                        <path
                          d="M8 11V8a4 4 0 018 0v3"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      </svg>
                      {copy.kazi.toolLocked}
                    </span>
                  ) : (
                    <fieldset
                      className="soko-permission-switch"
                      disabled={!canChange || saving !== null}
                      aria-busy={saving === tool.tool}
                    >
                      <legend className="visually-hidden">{tool.label[language]}</legend>
                      {(["yes", "ask"] as const).map((option) => (
                        <label key={option}>
                          <input
                            type="radio"
                            name={`tool-${helper}-${tool.tool}`}
                            checked={tool.permission === option}
                            onChange={() => void choose(tool.tool, option)}
                          />
                          <span>{option === "yes" ? copy.kazi.toolYes : copy.kazi.toolAsk}</span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
      <p className="soko-step-note">{copy.kazi.toolLockedWhy}</p>
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
