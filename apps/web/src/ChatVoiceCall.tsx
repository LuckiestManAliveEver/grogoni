import type { ReactNode } from "react";
import * as DeferredPanels from "./chat-deferred-panels";
import type { useConversationVoice } from "./hooks/useConversationVoice";
import { merchantCopy } from "./merchant-copy";
import { useVoiceCallsOffered } from "./messaging/voice-rollout";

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
      aria-label={`${voice.enabled ? "End" : "Start"} voice call with ${agentName}`}
      aria-pressed={voice.enabled}
      disabled={!available && !voice.enabled}
      title={!available && !voice.enabled ? "Clear your message to call" : undefined}
      onClick={() => void voice.toggle()}
    >
      <span className="call-icon" aria-hidden="true" />
    </button>
  );
}

/**
 * The composer's place: during a call, the call panel; otherwise the composer, with why the last
 * call ended above it until dismissed.
 */
export function VoiceCallSlot({
  voice,
  agentName,
  hidden = false,
  children
}: {
  voice: Voice;
  agentName: string;
  /** Nothing is shown, and the composer is not there to send from: a new message is open. */
  hidden?: boolean;
  children: ReactNode;
}) {
  if (hidden) return null;
  // During a call, the call panel; after one that ended with a reason, the reason above the
  // composer (the panel's module is loaded: a call ran).
  return voice.enabled || voice.error ? (
    <DeferredPanels.VoiceCallPanel voice={voice} agentName={agentName}>
      {children}
    </DeferredPanels.VoiceCallPanel>
  ) : (
    children
  );
}

/**
 * The agent chat's title row: the agent's name and the call icon, pinned at the top of the thread
 * so the call is one tap away however far the chat is scrolled. Agent chats have no thread
 * header; this slim row is the only one, and only where calls are offered.
 */
export function VoiceCallTitle(button: {
  voice: Pick<Voice, "enabled" | "toggle">;
  available: boolean;
  agentName: string;
}) {
  // Staged rollout (voice-rollout.ts): no icon for an account not offered calls yet; it says so
  // instead, because an icon that is just missing reads as a broken app. A call
  // already running keeps its button so it can always be ended.
  const offered = useVoiceCallsOffered();
  return (
    <div className="voice-call-title">
      <strong>{button.agentName}</strong>
      {offered || button.voice.enabled ? (
        <VoiceCallButton {...button} />
      ) : (
        <small role="note">{merchantCopy().voiceCallsOff}</small>
      )}
    </div>
  );
}
