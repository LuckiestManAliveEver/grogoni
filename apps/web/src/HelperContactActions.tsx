import { useEffect, useRef, useState } from "react";

import {
  browserSpeechEnvironment,
  postVoice,
  speakReply,
  type SpeechPlayback
} from "./messaging/voice-speech";
import { requestHelperCall } from "./messaging/call-request";
import { useVoiceCallsOffered } from "./messaging/voice-rollout";
import { merchantCopy } from "./merchant-copy";

/**
 * The helper's contact card actions (mockup 6): Ujumbe opens the helper's chat, Piga simu opens it
 * and starts a voice call, Sikia sauti plays how the helper sounds (its introduction, spoken by
 * the same voice the chat uses). Call is shown only where the app offers calls.
 */
export function HelperContactActions({
  sample,
  onMessage,
  onCall
}: {
  sample: string;
  onMessage: () => void;
  onCall: (() => void) | null;
}) {
  const copy = merchantCopy().helperCard;
  const callsOffered = useVoiceCallsOffered();
  const [playing, setPlaying] = useState(false);
  const playback = useRef<SpeechPlayback | null>(null);
  useEffect(() => () => playback.current?.stop(), []);

  function hear() {
    if (playback.current) {
      playback.current.stop();
      return;
    }
    // Inside the tap, so the browser lets the audio play.
    const started = speakReply(browserSpeechEnvironment(postVoice), sample);
    playback.current = started;
    setPlaying(true);
    void started.done.finally(() => {
      if (playback.current === started) playback.current = null;
      setPlaying(false);
    });
  }

  return (
    <nav className="soko-helper-actions" aria-label={copy.role}>
      <button type="button" onClick={onMessage}>
        {copy.message}
      </button>
      {onCall === null || !callsOffered ? null : (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            requestHelperCall();
            onCall();
          }}
        >
          {copy.call}
        </button>
      )}
      <button type="button" className="secondary" aria-pressed={playing} onClick={hear}>
        {playing ? copy.stop : copy.hear}
      </button>
    </nav>
  );
}
