import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "../app-shell";
import { agentPreviewIdPrefix } from "../inference/agent-turn-preview";
import { loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import type { ConversationVoice, ConversationVoiceState } from "../messaging/conversation-voice";
import type * as ConversationVoiceModule from "../messaging/conversation-voice";
import type * as VoiceActivityModule from "../messaging/voice-activity";
import { readVoiceLanguage } from "../messaging/voice-language";
import { startConversationRecording } from "../messaging/voice-note";
import {
  browserSpeechEnvironment,
  createSpeechSession,
  postVoice,
  transcribeRecording
} from "../messaging/voice-speech";

export function useConversationVoice(input: {
  conversationId: string | null;
  available: boolean;
  busy: boolean;
  messages: ChatMessage[];
  send: (text: string) => void;
  stopOtherPlayback: () => void;
}) {
  const [state, setState] = useState<ConversationVoiceState>("off");
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<ConversationVoice | null>(null);
  const pending = useRef<{ cancelled: boolean; close: () => void } | null>(null);
  const current = useRef(input);
  current.current = input;
  const seen = useRef(new Set<string>());
  const finalId = useRef<string | null>(null);

  function stop() {
    const loading = pending.current;
    pending.current = null;
    if (loading) {
      loading.cancelled = true;
      loading.close();
      setState("off");
    }
    const active = controller.current;
    controller.current = null;
    active?.stop();
  }

  async function toggle() {
    if (controller.current || pending.current) return stop();
    if (!current.current.available) return;
    current.current.stopOtherPlayback();
    setError(null);
    // This is inside the toggle gesture, so iOS permits subsequent playback on the same element.
    let speech: ReturnType<typeof createSpeechSession>;
    try {
      speech = createSpeechSession(browserSpeechEnvironment(postVoice));
    } catch {
      setError("Voice conversation is unavailable on this device.");
      setState("failed");
      return;
    }
    const loading = { cancelled: false, close: speech.close };
    pending.current = loading;
    setState("opening");
    let modules: [typeof ConversationVoiceModule, typeof VoiceActivityModule];
    try {
      modules = await Promise.all([
        loadLazyModuleWithRecovery(
          "conversation-voice",
          () => import("../messaging/conversation-voice")
        ),
        loadLazyModuleWithRecovery("voice-activity", () => import("../messaging/voice-activity"))
      ]);
    } catch {
      if (!loading.cancelled) {
        pending.current = null;
        loading.close();
        setError("Voice conversation could not be opened.");
        setState("failed");
      }
      return;
    }
    if (loading.cancelled || pending.current !== loading) return;
    pending.current = null;
    const [{ ConversationVoice }, { watchVoiceActivity }] = modules;
    const instance = new ConversationVoice({
      record: () => startConversationRecording(),
      watch: (recording, onActivity, onFailure) => {
        if (!recording.stream) throw new Error("Microphone stream unavailable.");
        return watchVoiceActivity(recording.stream, onActivity, onFailure);
      },
      transcribe: (file, signal) =>
        transcribeRecording(postVoice, file, {
          signal,
          language: readVoiceLanguage(),
          online: globalThis.navigator?.onLine !== false
        }),
      send: (text) => {
        if (!current.current.available || current.current.busy) return false;
        seen.current = new Set(current.current.messages.map((message) => message.id));
        finalId.current = null;
        current.current.send(text);
        return true;
      },
      speech,
      changed: (next, reason) => {
        setState(next);
        // A notice (failure or "no reply") stays until the next utterance is being transcribed.
        if (reason) setError(reason);
        else if (next === "transcribing") setError(null);
        if (next === "failed" && controller.current === instance) controller.current = null;
      }
    });
    controller.current = instance;
    instance.start();
  }

  useEffect(() => {
    if (!input.available) stop();
  }, [input.available]);

  useEffect(() => () => stop(), [input.conversationId]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (!input.busy) controller.current?.readyToSend();
  }, [input.busy]);

  useEffect(() => {
    const instance = controller.current;
    if (!instance || (state !== "waiting" && state !== "speaking")) return;
    const preview = input.messages.find(
      (message) => message.id.startsWith(agentPreviewIdPrefix) && !seen.current.has(message.id)
    );
    if (preview) {
      instance.preview(preview.body);
      return;
    }
    const final = input.messages.find(
      (message) =>
        message.author === "grogoniclaw" &&
        !message.id.startsWith(agentPreviewIdPrefix) &&
        !seen.current.has(message.id)
    );
    if (final && final.id !== finalId.current) {
      finalId.current = final.id;
      instance.final(final.body);
    }
  }, [input.messages, state]);

  return {
    state,
    error,
    enabled: state !== "off" && state !== "failed",
    toggle,
    bargeIn: () => controller.current?.bargeIn()
  };
}
