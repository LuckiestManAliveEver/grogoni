import { useEffect, useRef, useState } from "react";
import { postJson } from "../api-helpers";
import type { ChatMessage } from "../app-shell";
import { loadLazyModuleWithRecovery } from "../lazy-module-recovery";
import type {
  CallNavigation,
  ConversationVoice,
  ConversationVoiceState
} from "../messaging/conversation-voice";
import type * as ConversationVoiceModule from "../messaging/conversation-voice";
import {
  browserSpeechEnvironment,
  createSpeechSession,
  postVoice
} from "../messaging/voice-speech";
import { preferDeviceVoice } from "../messaging/voice-device";
import { takeHelperCallRequest } from "../messaging/call-request";
import { holdReload } from "../reload-guard";
import { useScreenWakeLock } from "../wake-lock/screen-wake-lock";

/** Records of ended calls not yet accepted by the server, on this device. */
export const pendingVoiceCallsKey = "grogoni.voice-calls.pending.v1";
const browserQueue = {
  read: () => localStorage.getItem(pendingVoiceCallsKey),
  write: (value: string | null) =>
    value === null
      ? localStorage.removeItem(pendingVoiceCallsKey)
      : localStorage.setItem(pendingVoiceCallsKey, value)
};

const startFailed = "Could not start the call.";

/** Taps closer together than this are one tap. */
export const toggleGuardMs = 600;

/**
 * A hands-free voice call with the chat's agent. Each utterance is sent as an ordinary text
 * message (so the agent acts on it exactly as on a typed one, with the same confirmations), each
 * reply is spoken, and the microphone reopens until the person hangs up. When a call that said
 * anything ends, for any reason, its record is saved to the thread.
 */
export function useConversationVoice(input: {
  conversationId: string | null;
  /** The signed-in account; a call's record is queued and sent for this account only. */
  accountId: string | null;
  available: boolean;
  busy: boolean;
  messages: ChatMessage[];
  /** Sends an utterance as a message, marked as spoken in this call (SendOptions). */
  send: (text: string, options: { voiceCall: true; voiceSessionId: string }) => void;
  stopOtherPlayback: () => void;
  /** The thread agent's name and aliases: "<name>, hang up" ends the call on the device. */
  agentNames?: ReadonlyArray<string | null | undefined>;
  /** Screens the person can open by voice during a call ("open my customers"); read each turn. */
  navigation?: CallNavigation;
  /** Sends a record; the default posts it to the API. Injected by tests. */
  saveCall?: (path: string, body: Record<string, unknown>) => Promise<unknown>;
  /** Where unsent records wait; the default is this browser's storage. Injected by tests. */
  callQueue?: { read(): string | null; write(value: string | null): void };
  /** Taps closer together than this count once. Tests pass 0. */
  toggleGuardMs?: number;
}) {
  const [state, setState] = useState<ConversationVoiceState>("off");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const controller = useRef<ConversationVoice | null>(null);
  const pending = useRef<{ cancelled: boolean; close: () => void } | null>(null);
  const call = useRef<ConversationVoiceModule.ActiveCall | null>(null);
  const current = useRef(input);
  current.current = input;
  const seen = useRef(new Set<string>());
  /** Agent messages of the current turn already handed to speech. */
  const spoken = useRef(new Set<string>());
  const records = useRef<ConversationVoiceModule.CallRecords | null>(null);
  const recordsFor = (module: typeof ConversationVoiceModule) =>
    (records.current ??= new module.CallRecords(
      (path, body) => (current.current.saveCall ?? postJson)(path, body),
      current.current.callQueue ?? browserQueue,
      () => current.current.accountId
    ));

  /** Ends the call's bookkeeping exactly once, whatever ended it. */
  function closeCall() {
    const ended = call.current;
    call.current = null;
    if (ended) void ended.module.saveEndedCall(ended, recordsFor(ended.module)).catch(() => {});
  }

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
    closeCall();
  }

  const lastToggle = useRef(0);

  async function toggle() {
    // Hanging up is always immediate. Starting is not allowed right after a hang-up, so a double
    // tap on the icon does not ring again.
    const now = Date.now();
    if (controller.current || pending.current) {
      lastToggle.current = now;
      return stop();
    }
    if (now - lastToggle.current < (current.current.toggleGuardMs ?? toggleGuardMs)) return;
    lastToggle.current = now;
    const { conversationId, accountId } = current.current;
    if (!current.current.available || conversationId === null || accountId === null) return;
    current.current.stopOtherPlayback();
    setError(null);
    // This is inside the toggle gesture, so iOS permits subsequent playback on the same element.
    let speech: ReturnType<typeof createSpeechSession>;
    try {
      speech = createSpeechSession(browserSpeechEnvironment(postVoice), {
        preferDevice: preferDeviceVoice()
      });
    } catch {
      setError(startFailed);
      setState("failed");
      return;
    }
    const loading = { cancelled: false, close: speech.close };
    pending.current = loading;
    setState("opening");
    let module: typeof ConversationVoiceModule;
    try {
      [module] = await Promise.all([
        loadLazyModuleWithRecovery(
          "conversation-voice",
          () => import("../messaging/conversation-voice")
        ),
        // The call screen (Mute, Finish, the Confirm tap for spoken writes) must exist before the
        // call does. After a deployment its chunk can be stale while this one is cached: that
        // fails the call here, and deployment recovery reloads, instead of a live microphone with
        // only an error box where the call controls belong.
        loadLazyModuleWithRecovery("voice-call", () => import("../VoiceCallPanel"))
      ]);
    } catch {
      if (!loading.cancelled) {
        pending.current = null;
        loading.close();
        setError(startFailed);
        setState("failed");
      }
      return;
    }
    if (loading.cancelled || pending.current !== loading) return;
    pending.current = null;
    module.beginCall(
      {
        conversationId,
        accountId,
        call,
        controller,
        seen,
        spoken,
        chat: () => current.current,
        speech,
        changed: (next, reason) => {
          setState(next);
          // A notice (failure, retry or "no reply") stays until the next utterance is transcribed.
          if (reason) setError(reason);
          else if (next === "transcribing") setError(null);
          else
            setError((currentError) =>
              currentError === "Call paused. Listening resumes when you return."
                ? null
                : currentError
            );
        },
        closeCall
      },
      module
    );
    if (document.hidden) (controller.current as ConversationVoice | null)?.pause();
  }
  // Effects end the call through the latest stop (it reads the current call and controller).
  const latestStop = useRef(stop);
  latestStop.current = stop;

  useEffect(() => {
    if (!input.available) latestStop.current();
  }, [input.available]);

  useEffect(() => () => latestStop.current(), [input.conversationId]);

  const latestToggle = useRef(toggle);
  latestToggle.current = toggle;
  // "Piga simu" on the helper's contact card (messaging/call-request.ts): start the call once this
  // chat can call. The page was just tapped, so the browser lets the call's audio play.
  useEffect(() => {
    if (input.available && input.conversationId !== null && input.accountId !== null)
      if (takeHelperCallRequest()) void latestToggle.current();
  }, [input.available, input.conversationId, input.accountId]);

  useEffect(() => {
    // Release the microphone in the background but keep the call until the person ends it.
    const onVisibilityChange = () => {
      if (document.hidden) controller.current?.pause();
      else controller.current?.resume();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    // Records left by a call that ended offline or as the tab closed go out once this account is
    // signed in and online. The module loads only when something is waiting.
    records.current = null;
    const flush = () => {
      try {
        if (!(current.current.callQueue ?? browserQueue).read()) return;
      } catch {
        return;
      }
      void loadLazyModuleWithRecovery(
        "conversation-voice",
        () => import("../messaging/conversation-voice")
      )
        .then((module) => recordsFor(module).flush())
        .catch(() => {});
    };
    flush();
    addEventListener("online", flush);
    return () => {
      removeEventListener("online", flush);
      // Closed, not cleared: a call ending as the chat closes still saves, but sets no timer.
      records.current?.close();
    };
  }, [input.accountId]);

  useEffect(() => {
    if (!input.busy) controller.current?.readyToSend();
  }, [input.busy]);

  useEffect(() => {
    // Each sent utterance's message, by the id the server will know it by; a failed send keeps the
    // call going and says so.
    const active = call.current;
    if (!active) return;
    active.module.trackUtterances(active.utterances, input.messages, () =>
      controller.current?.sendFailed(active.module.sendFailedNotice)
    );
  }, [input.messages]);

  useEffect(() => {
    const instance = controller.current;
    const active = call.current;
    if (!instance || !active) return;
    if (
      state !== "waiting" &&
      state !== "speaking" &&
      state !== "listening" &&
      state !== "user_speaking" &&
      state !== "muted"
    )
      return;
    active.module.routeReplies(input.messages, {
      seen: seen.current,
      spoken: spoken.current,
      busy: input.busy,
      voice: instance,
      call: active
    });
  }, [input.messages, input.busy, state]);

  const inCall = state !== "off" && state !== "failed";
  // Hands-free: nobody touches the screen during a call, so it must not time out mid-call.
  useScreenWakeLock("voice-call", inCall);
  useEffect(() => {
    if (!inCall) {
      setMuted(false);
      return;
    }
    // An app update (service worker) waits until the call ends instead of cutting it off.
    return holdReload();
  }, [inCall]);

  return {
    state,
    error,
    muted,
    toggleMute: () => {
      const instance = controller.current;
      if (!instance) return;
      instance.setMuted(!instance.muted);
      setMuted(instance.muted);
    },
    enabled: state !== "off" && state !== "failed",
    /** When the call connected (null when there is no call), for the call timer. */
    startedAt: call.current?.startedAt ?? null,
    /** The last thing the person said that was sent, as text. */
    heard: call.current?.heard ?? null,
    toggle,
    bargeIn: () => controller.current?.bargeIn(),
    finishUtterance: () => controller.current?.finishUtterance(),
    dismissError: () => setError(null)
  };
}
