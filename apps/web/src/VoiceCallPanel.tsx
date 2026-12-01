import { useEffect, useState, type ReactNode } from "react";
import type { useConversationVoice } from "./hooks/useConversationVoice";
import type { ConversationVoiceState } from "./messaging/conversation-voice";
import { formatRecordingTime } from "./messaging/voice-note";
import {
  readPausePreference,
  savePausePreference,
  type PausePreference
} from "./messaging/voice-turn-taking";

const callStatus: Readonly<Record<ConversationVoiceState, string>> = {
  off: "Call ended",
  opening: "Connecting…",
  listening: "Listening",
  user_speaking: "Hearing you…",
  reconnecting: "Connection lost · reconnecting…",
  muted: "Muted · the agent can still speak",
  transcribing: "Got it…",
  queued: "Waiting for the previous reply…",
  waiting: "Working on it…",
  speaking: "Speaking",
  paused: "Call paused",
  failed: "Call ended"
};

/**
 * The chat during a voice call. The thread above stays as the live text transcript (and shows any
 * card the agent needs confirmed); this panel takes the composer's place until the call ends.
 */
export function VoiceCallPanel({
  voice,
  agentName,
  children
}: {
  voice: ReturnType<typeof useConversationVoice>;
  agentName: string;
  /** The composer, shown under the reason once a call has ended with one. */
  children?: ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [pause, setPause] = useState<PausePreference>(() => readPausePreference());
  useEffect(() => {
    if (!voice.startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [voice.startedAt]);
  const elapsed = voice.startedAt ? now - voice.startedAt.getTime() : 0;
  if (!voice.enabled)
    return (
      <>
        <p className="voice-call-ended" role="status">
          {voice.error}{" "}
          <button type="button" className="secondary" onClick={voice.dismissError}>
            Dismiss
          </button>
        </p>
        {children}
      </>
    );
  return (
    <section
      className={`voice-call-panel voice-call-${voice.state}`}
      aria-label={`Voice call with ${agentName}`}
    >
      <div className="voice-call-orb" aria-hidden="true">
        <span>{agentName.trim().slice(0, 1).toUpperCase() || "A"}</span>
      </div>
      <strong className="voice-call-name">{agentName}</strong>
      <p className="voice-call-status">
        <span role="status">{voice.error ?? callStatus[voice.state]}</span>
        {voice.startedAt ? (
          <>
            {" · "}
            <span role="timer" aria-live="off" aria-label="Call length">
              {formatRecordingTime(elapsed)}
            </span>
          </>
        ) : null}
      </p>
      {voice.heard ? <p className="voice-call-heard">You said: “{voice.heard}”</p> : null}
      <div className="voice-call-actions">
        {voice.state === "listening" || voice.state === "user_speaking" ? (
          <button type="button" className="secondary" onClick={voice.finishUtterance}>
            Done speaking
          </button>
        ) : null}
        {voice.state === "speaking" ? (
          <button type="button" className="secondary" onClick={voice.bargeIn}>
            Interrupt
          </button>
        ) : null}
        <button
          type="button"
          className="secondary"
          aria-pressed={voice.muted}
          onClick={voice.toggleMute}
        >
          {voice.muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" className="voice-call-end" onClick={() => void voice.toggle()}>
          <span className="call-icon" aria-hidden="true" />
          End call
        </button>
      </div>
      <div className="voice-call-actions">
        <button type="button" className="voice-call-type" onClick={() => void voice.toggle()}>
          Type instead
        </button>
      </div>
      <label className="voice-call-pause">
        Wait before replying
        <select
          value={pause}
          onChange={(event) => {
            const next = event.target.value as PausePreference;
            savePausePreference(next);
            setPause(next);
          }}
        >
          <option value="short">Short pause</option>
          <option value="normal">Normal pause</option>
          <option value="long">Long pause</option>
        </select>
      </label>
      <small className="voice-call-note">
        What you say is sent as text and stays in this chat after the call.
      </small>
    </section>
  );
}
