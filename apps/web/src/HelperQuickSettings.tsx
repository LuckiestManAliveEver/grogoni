import { useState } from "react";
import type { RuntimeToolName } from "@grogoni/shared-types";

import {
  grantStandingTools,
  hasStandingGrants,
  revokeStandingTools,
  saveAgentSettings,
  withInstructionPolicy
} from "./agent-policy-save";
import { getErrorMessage } from "./chat-message-plumbing";
import type { ActiveBusiness, AgentSettings } from "./grogoni-application-shared";
import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import { AgentChip } from "./AgentChip";
import { agentVoice } from "./soko-agents";
import type { SokoAgent } from "./soko-icons";

const sokoAgents: SokoAgent[] = ["dots", "duets", "instinct"];
import "./merchant-shell.css";

const productEditTools: RuntimeToolName[] = ["product.update"];
const defaultDiscountPercent = 5;
const grantDays = 30;

/**
 * Mimi's "My helper" switches: the three behaviours a shopkeeper asks about, written as sentences
 * and saved on tap through the same agent-profile PUT as the full editor. Each maps to one real
 * setting: product edits without asking is a standing grant for product.update, answering
 * customers is the agent being live, and discounts are the negotiation policy. The detailed
 * editor stays under "For developers".
 */
export function HelperQuickSettings({
  business,
  agent,
  onAgentChange,
  language = merchantLanguage()
}: {
  business: ActiveBusiness;
  agent: AgentSettings;
  onAgentChange: (agent: AgentSettings) => void;
  language?: MerchantLanguage;
}) {
  const copy = merchantCopy(language).mimi;
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const canEdit = business.role === "owner" || business.role === "manager";

  async function save(key: string, next: AgentSettings) {
    setSaving(key);
    setMessage(copy.saving);
    try {
      onAgentChange(await saveAgentSettings(business, next));
      setMessage(copy.saved);
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSaving(null);
    }
  }

  const askBeforeProducts = !hasStandingGrants(agent.instructionPolicy, productEditTools);
  const switches = [
    {
      key: "products",
      label: copy.askBeforePrices,
      checked: askBeforeProducts,
      next: () =>
        askBeforeProducts
          ? grantStandingTools(agent, productEditTools, grantDays)
          : revokeStandingTools(agent, productEditTools)
    },
    {
      key: "answer",
      label: copy.answerWhenBusy,
      checked: agent.status === "active",
      next: (): AgentSettings => ({
        ...agent,
        status: agent.status === "active" ? "draft" : "active"
      })
    },
    {
      key: "discount",
      label: copy.discountWithoutAsking,
      checked: agent.instructionPolicy.negotiationAllowed,
      next: () =>
        withInstructionPolicy(agent, {
          negotiationAllowed: !agent.instructionPolicy.negotiationAllowed,
          maximumDiscountPercent:
            agent.instructionPolicy.maximumDiscountPercent > 0
              ? agent.instructionPolicy.maximumDiscountPercent
              : defaultDiscountPercent
        })
    }
  ];

  return (
    <div className="mimi-quick" lang={language}>
      {/* The shop's helpers by name (docs/frontend/soko-design-system.md); the switches below
          still set what all of them may do. */}
      <ul className="mimi-agents">
        {sokoAgents.map((agent) => (
          <li key={agent}>
            <AgentChip agent={agent} language={language} />
            <small>{agentVoice[agent][language]}</small>
          </li>
        ))}
      </ul>
      <div className="mimi-switches">
        {switches.map((item) => (
          <label className="mimi-switch" key={item.key}>
            <span>{item.label}</span>
            <input
              type="checkbox"
              role="switch"
              checked={item.checked}
              disabled={!canEdit || saving !== null}
              aria-busy={saving === item.key}
              onChange={() => void save(item.key, item.next())}
            />
          </label>
        ))}
      </div>
      <p className="merchant-note" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
