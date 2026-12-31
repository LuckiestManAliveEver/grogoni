import { useEffect, useRef, useState } from "react";

import type { StorefrontChatMessage } from "../grogoni-application-shared";
import type * as ConversationVoiceModule from "../messaging/conversation-voice";
import type { ConversationVoice, ConversationVoiceState } from "../messaging/conversation-voice";
import { browserVoiceNoteEnvironment } from "../messaging/voice-note";
import { preferDeviceVoice } from "../messaging/voice-device";
import {
  createSpeechSession,
  serverTranscriptionAvailable,
  type SpeechEnvironment,
  type VoicePost
} from "../messaging/voice-speech";
import { loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import { isExplicitOfflineMode } from "../offline-runtime";
import { postJson } from "../api-helpers";

/** While a call lasts, the page tells the server it is still there this often. */
export const storefrontCallPingMs = 20_000;

/**
 * A storefront customer's hands-free call with the shop (docs/commerce/live-storefront.md): the
 * same call engine as the owner's (conversation-voice.ts), on the guest's storefront voice route.
 * Each turn is sent as an ordinary storefront message, so the helper answers it as it would a
 * typed one; every new reply on the page, the helper's or the shop's after Nichukue, is read
 * aloud. The server is told when the call starts, while it lasts, and when it ends, so the
 * owner's live panel can show "on a call".
 */
export function useStorefrontCall(input: {
  agentId: string;
  capabilityToken: string;
  post: VoicePost;
  environment: SpeechEnvironment;
  messages: StorefrontChatMessage[];
  busy: boolean;
  send: (text: string) => void;
  /** The shop's and helper's names, so "Msemaji, kwaheri" ends the call. */
  names: ReadonlyArray<string | null | undefined>;
}) {
  const [state, setState] = useState<ConversationVoiceState>("off");
  const [notice, setNotice] = useState<string | null>(null);
  const controller = useRef<ConversationVoice | null>(null);
  const speechClose = useRef<(() => void) | null>(null);
  const seen = useRef(new Set<string>());
  const ping = useRef<ReturnType<typeof setInterval> | null>(null);
  const current = useRef(input);
  current.current = input;

  const available =
    input.capabilityToken !== "" &&
    serverTranscriptionAvailable() &&
    !isExplicitOfflineMode() &&
    browserVoiceNoteEnvironment() !== null;

  function report(state: "start" | "ping" | "end") {
    const { agentId, capabilityToken } = current.current;
    if (capabilityToken === "") return;
    // Best effort: the call works whether or not the owner's panel hears about it.
    void postJson(`/public/storefronts/${encodeURIComponent(agentId)}/call`, {
      capabilityToken,
      state
    }).catch(() => {});
  }

  function finish() {
    if (ping.current) clearInterval(ping.current);
    ping.current = null;
    const active = controller.current;
    controller.current = null;
    active?.stop();
    speechClose.current?.();
    speechClose.current = null;
    report("end");
  }

  // Leaving the page ends the call (through the latest finish, which reads the current refs).
  const latestFinish = useRef(finish);
  latestFinish.current = finish;
  useEffect(
    () => () => {
      if (controller.current) latestFinish.current();
    },
    []
  );

  // Every new reply on the page (not the customer's own words) is heard once, in order.
  useEffect(() => {
    const voice = controller.current;
    if (!voice) return;
    for (const message of input.messages) {
      if (seen.current.has(message.id)) continue;
      seen.current.add(message.id);
      if (message.author !== "customer" && message.body.trim()) voice.final(message.body);
    }
  }, [input.messages]);

  async function start() {
    setNotice(null);
    // Inside the tap, so the browser lets the replies play.
    let speech: ReturnType<typeof createSpeechSession>;
    try {
      speech = createSpeechSession(current.current.environment, {
        preferDevice: preferDeviceVoice()
      });
    } catch {
      setState("failed");
      return;
    }
    speechClose.current = speech.close;
    setState("opening");
    let module: typeof ConversationVoiceModule;
    try {
      module = await loadLazyModuleWithRecovery(
        "conversation-voice",
        () => import("../messaging/conversation-voice")
      );
    } catch {
      speech.close();
      speechClose.current = null;
      setState("failed");
      return;
    }
    if (speechClose.current !== speech.close) return;
    seen.current = new Set(current.current.messages.map((message) => message.id));
    const voice = module.createCallVoice({
      send: (text) => {
        const chat = current.current;
        if (chat.busy) return false;
        chat.send(text);
        return true;
      },
      speech,
      agentNames: () => current.current.names,
      transcribe: (file, signal, turnId) =>
        module.transcribeForCall(file, signal, turnId, current.current.post),
      changed: (next, reason) => {
        setState(next);
        if (reason) setNotice(reason);
        else if (next === "transcribing") setNotice(null);
        if ((next === "failed" || next === "off") && controller.current === voice) finish();
      }
    });
    controller.current = voice;
    report("start");
    ping.current = setInterval(() => report("ping"), storefrontCallPingMs);
    voice.start();
  }

  function toggle() {
    if (controller.current || state === "opening") {
      finish();
      setState("off");
      return;
    }
    void start();
  }

  return {
    available,
    active: state !== "off" && state !== "failed",
    state,
    notice,
    toggle,
    /** Cuts the helper off mid-sentence to say something. */
    interrupt: () => controller.current?.bargeIn()
  };
}
