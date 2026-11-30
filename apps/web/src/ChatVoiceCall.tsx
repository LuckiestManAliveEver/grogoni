import type { ReactNode } from "react";
import type { ChatMessage } from "./app-shell";
import * as DeferredPanels from "./chat-deferred-panels";
import type { useConversationVoice } from "./hooks/useConversationVoice";
import { agentPreviewIdPrefix } from "./inference/agent-turn-preview";

type Voice = ReturnType<typeof useConversationVoice>;

/**
 * The call icon beside the agent's name. It starts a hands-free voice call that turns the chat
 * into the call view, and ends the call when one is running.
 */
export function VoiceCallButton({
  voice,
  available,
  agentName
}: {
  voice: Pick<Voice, "enabled" | "toggle">;
  available: boolean;
  agentName: string;
}) {
  return (
    <button
      type="button"
      className="icon-button voice-call-button"
      aria-label={
        voice.enabled ? `End voice call with ${agentName}` : `Start voice call with ${agentName}`
      }
      aria-pressed={voice.enabled}
      disabled={!available && !voice.enabled}
      title={!available && !voice.enabled ? "Clear your message to start a call" : undefined}
      onClick={() => void voice.toggle()}
    >
      <span className="call-icon" aria-hidden="true" />
    </button>
  );
}

/**
 * Agent chats have no thread header: the agent's name heads each of its messages, and the call
 * icon sits beside the newest one (never a streaming preview, which is replaced as it ends;
 * server notes are never agent-authored).
 * Null when the agent has not spoken in this chat yet: VoiceCallTitle then heads the thread.
 */
export function newestAgentMessageId(messages: ChatMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (
      message.author === "grogoniclaw" &&
      !message.deletedAt &&
      !message.id.startsWith(agentPreviewIdPrefix)
    )
      return message.id;
  }
  return null;
}

/**
 * A title row for a chat the agent has not spoken in yet (no message carries its name): the
 * agent's name and the call icon, at the top of the thread.
 */
export function VoiceCallTitle({
  agentName,
  children
}: {
  agentName: string;
  children: ReactNode;
}) {
  return (
    <div className="message-author voice-call-title">
      <strong>{agentName}</strong>
      {children}
    </div>
  );
}

/**
 * The composer's place: during a call, the call panel; otherwise the composer, with why the last
 * call ended above it until dismissed.
 */
export function VoiceCallSlot({
  voice,
  agentName,
  children
}: {
  voice: Voice;
  agentName: string;
  children: ReactNode;
}) {
  if (voice.enabled) return <DeferredPanels.VoiceCallPanel voice={voice} agentName={agentName} />;
  // Why the last call ended (its module is loaded: a call ran); the composer is back below it.
  if (voice.error)
    return <DeferredPanels.VoiceCallEnded voice={voice}>{children}</DeferredPanels.VoiceCallEnded>;
  return children;
}

/**
 * Where the call icon goes in a thread: beside the agent's name on its newest message, or, when
 * the agent has not spoken yet, in a title row at the top. `messages` is null where calls are not
 * offered (people chats, help topics, signed out): then there is no icon anywhere.
 */
export function voiceCallPlacement(
  messages: ChatMessage[] | null,
  button: { voice: Pick<Voice, "enabled" | "toggle">; available: boolean; agentName: string }
): { beside: (messageId: string) => ReactNode; title: ReactNode } {
  if (messages === null) return { beside: () => null, title: null };
  const anchorId = newestAgentMessageId(messages);
  const icon = <VoiceCallButton {...button} />;
  return {
    beside: (messageId) => (messageId === anchorId ? icon : null),
    title:
      anchorId === null ? (
        <VoiceCallTitle agentName={button.agentName}>{icon}</VoiceCallTitle>
      ) : null
  };
}
