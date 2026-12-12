import { AgentGlyph } from "./AgentGlyph";
import { agentLabel, type SokoAgentLanguage } from "./soko-agents";
import { agentRoles, type SokoAgent } from "./soko-icons";

/** An agent's glyph on its green tile, with its name (and role, unless `short`). */
export function AgentChip({
  agent,
  language,
  short = false
}: {
  agent: SokoAgent;
  language: SokoAgentLanguage;
  short?: boolean;
}) {
  return (
    <span className="soko-agent-chip" data-agent={agent}>
      <span className="soko-agent-avatar">
        <AgentGlyph agent={agent} size={16} />
      </span>
      <span>{short ? agentRoles[agent].name : agentLabel(agent, language)}</span>
    </span>
  );
}
