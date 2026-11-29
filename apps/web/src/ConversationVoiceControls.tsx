import type { useConversationVoice } from "./hooks/useConversationVoice";

const statusText = {
  off: "",
  opening: "Starting microphone…",
  listening: "Listening…",
  transcribing: "Turning your words into text…",
  queued: "Waiting for the previous reply…",
  waiting: "Waiting for a reply…",
  speaking: "Speaking…",
  failed: "Voice conversation stopped."
} as const;

export function ConversationVoiceControls({
  voice,
  available
}: {
  voice: ReturnType<typeof useConversationVoice>;
  available: boolean;
}) {
  return (
    <>
      <button
        type="button"
        className="secondary"
        aria-pressed={voice.enabled}
        disabled={!available && !voice.enabled}
        onClick={voice.toggle}
      >
        {voice.enabled ? "End voice conversation" : "Start voice conversation"}
      </button>
      {voice.state === "speaking" ? (
        <button type="button" className="secondary" onClick={voice.bargeIn}>
          Interrupt
        </button>
      ) : null}
      {voice.enabled || voice.error ? (
        <small role="status">{voice.error ?? statusText[voice.state]}</small>
      ) : null}
    </>
  );
}
