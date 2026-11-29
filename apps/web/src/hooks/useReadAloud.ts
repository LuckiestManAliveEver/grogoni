import { useCallback, useEffect, useRef, useState } from "react";
import {
  browserSpeechEnvironment,
  createSpeechSession,
  postVoice,
  speakReply,
  type SpeechEnvironment,
  type SpeechPlayback
} from "../messaging/voice-speech";
import { StreamedSpeech } from "../messaging/streamed-speech";
import { agentPreviewIdPrefix } from "../inference/agent-turn-preview";
import type { ChatMessage } from "../app-shell";

/**
 * Read-aloud for agent replies: one reply speaks at a time; starting another, pressing Stop or
 * leaving the chat stops the current one.
 */
export function useReadAloud(
  environment?: SpeechEnvironment,
  messages: ChatMessage[] = [],
  conversationId?: string | null,
  busy = true
) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [error, setError] = useState<{ messageId: string; message: string } | null>(null);
  // Which reply is playing, as a ref: two taps before a re-render must see the first one.
  const playing = useRef<{ messageId: string; playback: SpeechPlayback } | null>(null);
  const env = useRef(environment);
  env.current = environment;
  const thread = useRef(messages);
  thread.current = messages;
  const streamed = useRef<{
    id: string;
    queue: StreamedSpeech;
    close: () => void;
    seen: Set<string>;
  } | null>(null);

  useEffect(() => {
    setSpeakingId(null);
    return () => {
      playing.current?.playback.stop();
      playing.current = null;
      streamed.current?.queue.stop();
      streamed.current?.close();
      streamed.current = null;
    };
  }, [conversationId]);

  useEffect(
    () => () => {
      playing.current?.playback.stop();
      playing.current = null;
      streamed.current?.queue.stop();
      streamed.current?.close();
      streamed.current = null;
    },
    []
  );

  // Must run inside the tap's handler: speakReply unlocks audio while the gesture is live.
  const toggle = useCallback((messageId: string, text: string) => {
    const previousStream = streamed.current;
    streamed.current = null;
    previousStream?.queue.stop();
    previousStream?.close();
    const current = playing.current;
    playing.current = null;
    current?.playback.stop();
    setError(null);
    if (current?.messageId === messageId || previousStream?.id === messageId) {
      setSpeakingId(null);
      return;
    }
    if (messageId.startsWith(agentPreviewIdPrefix)) {
      const session = createSpeechSession(env.current ?? browserSpeechEnvironment(postVoice));
      const queue = new StreamedSpeech(session.speak, () => {
        session.close();
        if (streamed.current?.queue === queue) {
          streamed.current = null;
          setSpeakingId(null);
        }
      });
      streamed.current = {
        id: messageId,
        queue,
        close: session.close,
        seen: new Set(thread.current.map((m) => m.id))
      };
      setSpeakingId(messageId);
      queue.preview(text);
      return;
    }
    const playback = speakReply(env.current ?? browserSpeechEnvironment(postVoice), text);
    const entry = { messageId, playback };
    playing.current = entry;
    setSpeakingId(messageId);
    void playback.done.then((outcome) => {
      if (playing.current !== entry) return;
      playing.current = null;
      setSpeakingId(null);
      if (outcome === "failed")
        setError({ messageId, message: "This reply could not be read aloud. Please try again." });
    });
  }, []);

  useEffect(() => {
    const current = streamed.current;
    if (!current) return;
    const preview = messages.find((message) => message.id === current.id);
    if (preview) {
      current.queue.preview(preview.body);
      return;
    }
    const final = messages.find(
      (message) =>
        message.author === "grogoniclaw" &&
        !message.id.startsWith(agentPreviewIdPrefix) &&
        !current.seen.has(message.id)
    );
    if (final) {
      current.id = final.id;
      setSpeakingId(final.id);
      current.queue.final(final.body);
    } else if (!busy) {
      current.queue.stop();
      current.close();
      streamed.current = null;
      setSpeakingId(null);
    }
  }, [messages, busy]);

  return { speakingId, error, toggle };
}
