import type { ComponentProps, ReactNode } from "react";
import { ShopPresenceButtons } from "./ShopPresenceButtons";

type Presence = ComponentProps<typeof ShopPresenceButtons>;

/**
 * The title row of an agent message: the agent's name (it opens the assistant's details or the
 * shop agent's profile), then the voice-call icon on the newest message, then shop presence.
 */
export function AgentTitleRow({
  assistantName,
  agentName,
  hasBusiness,
  onOpenAssistant,
  onOpenAgentProfile,
  callButton,
  presence,
  onPresenceChange
}: {
  /** Set for My Assistant, the account's own agent, which is not the shop's profile. */
  assistantName: string | null;
  agentName: string;
  hasBusiness: boolean;
  onOpenAssistant: () => void;
  onOpenAgentProfile: () => void;
  callButton: ReactNode;
  /** The shop's presence, shown to its seller; null hides the buttons. */
  presence: Presence["activeStatus"] | null;
  onPresenceChange: Presence["onStatusChange"];
}) {
  return (
    <>
      {assistantName !== null ? (
        // Agent chats have no thread header, so the name is where the details open.
        <button
          className="message-author-link"
          type="button"
          aria-label="Open My Assistant details"
          onClick={onOpenAssistant}
        >
          {assistantName}
        </button>
      ) : (
        <button
          className="message-author-link"
          type="button"
          onClick={onOpenAgentProfile}
          disabled={!hasBusiness}
          aria-label={hasBusiness ? `Open ${agentName} profile` : undefined}
        >
          {agentName}
        </button>
      )}
      {callButton}
      {presence !== null ? (
        <ShopPresenceButtons activeStatus={presence} onStatusChange={onPresenceChange} />
      ) : null}
    </>
  );
}
