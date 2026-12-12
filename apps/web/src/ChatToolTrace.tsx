import type { ConversationMessageContent } from "@grogoni/shared-types";

import { AgentGlyph } from "./AgentGlyph";
import { capabilityTraceLabel } from "./capability-trace-labels";
import { agentForTool } from "./soko-agents";
import { toolCommand } from "./soko-steps";

/** The chat's trace chip under a generated card: the helper's glyph and the tool's /command. */
export function ChatToolTrace({ content }: { content: ConversationMessageContent | undefined }) {
  const tool = capabilityTraceLabel(content);
  if (tool === null) return null;
  return (
    <span className="capability-trace" aria-hidden="true">
      <AgentGlyph agent={agentForTool(tool)} size={14} />
      {toolCommand(tool)}
    </span>
  );
}
