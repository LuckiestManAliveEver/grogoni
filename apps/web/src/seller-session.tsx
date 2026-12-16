import { useEffect, useId, useRef, useState } from "react";

import { merchantCopy, merchantLanguage } from "./merchant-copy";

/*
 * The seller canvas's shop session (docs/frontend/frontend.md, "Seller canvas", PR 7; the design's
 * "Open a session" screens): the owner runs the shop hands-free, through earphones, for as long as
 * they choose. A session is the existing hands-free voice call in My Assistant - every utterance is
 * an ordinary message, every reply is spoken, and nothing consequential runs without an explicit
 * confirmation - plus a length: it ends by itself when the time is up, or when the owner says
 * "funga" (the call's own closings) or taps End.
 */

export type SessionLength = "open" | "shift" | "day" | "hour";

export const sessionLengths: ReadonlyArray<{ id: SessionLength; ms: number | null }> = [
  { id: "open", ms: null },
  { id: "shift", ms: 8 * 60 * 60 * 1000 },
  { id: "day", ms: 24 * 60 * 60 * 1000 },
  { id: "hour", ms: 60 * 60 * 1000 }
];

interface SessionVoice {
  enabled: boolean;
  toggle: () => Promise<void> | void;
}

export interface SellerSession {
  /** When a timed session ends; null for "until I say funga" or when no session runs. */
  endsAt: number | null;
  running: boolean;
  start: (length: SessionLength) => void;
  end: () => void;
}

/**
 * The session's clock, kept by the thread so it outlives the card while the call view is up. It
 * ends the call once `endsAt` passes, and forgets the length when the call ends any other way.
 */
export function useSellerSession(voice: SessionVoice, now: () => number = Date.now): SellerSession {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  // A call that ends by itself or by "funga" ends the session too. Only a call that was up and
  // went down counts: right after Start the call is still connecting.
  const wasEnabled = useRef(voice.enabled);
  useEffect(() => {
    if (wasEnabled.current && !voice.enabled && active) {
      setActive(false);
      setEndsAt(null);
    }
    wasEnabled.current = voice.enabled;
  }, [voice.enabled, active]);

  useEffect(() => {
    if (!active || endsAt === null) return;
    const check = () => {
      if (now() >= endsAt) {
        setActive(false);
        setEndsAt(null);
        if (voiceRef.current.enabled) void voiceRef.current.toggle();
      }
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [active, endsAt, now]);

  return {
    endsAt,
    running: active && voice.enabled,
    start(length) {
      const ms = sessionLengths.find((item) => item.id === length)?.ms ?? null;
      setEndsAt(ms === null ? null : now() + ms);
      setActive(true);
      if (!voiceRef.current.enabled) void voiceRef.current.toggle();
    },
    end() {
      setActive(false);
      setEndsAt(null);
      if (voiceRef.current.enabled) void voiceRef.current.toggle();
    }
  };
}

function clock(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The session card in the thread: choose a length and start, or see the one running and end it. */
export function SellerSessionCard({
  session,
  available
}: {
  session: SellerSession;
  /** A call can start now (the composer is empty, no other message window is open). */
  available: boolean;
}) {
  const language = merchantLanguage();
  const copy = merchantCopy(language).session;
  const [length, setLength] = useState<SessionLength>("open");
  const groupId = useId();
  if (session.running) {
    return (
      <div className="seller-session" lang={language}>
        <p className="seller-session-running" role="status">
          <strong>{copy.running}</strong>{" "}
          {session.endsAt === null ? copy.untilYouSay : copy.endsAt(clock(session.endsAt))}
        </p>
        <button type="button" className="secondary merchant-wide" onClick={session.end}>
          {copy.end}
        </button>
      </div>
    );
  }
  return (
    <div className="seller-session" lang={language}>
      <p>{copy.intro}</p>
      <fieldset className="seller-session-lengths" aria-labelledby={`${groupId}-label`}>
        <legend id={`${groupId}-label`}>{copy.howLong}</legend>
        {sessionLengths.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name={`${groupId}-length`}
              value={item.id}
              checked={length === item.id}
              onChange={() => setLength(item.id)}
            />
            <span>{copy[item.id]}</span>
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className="merchant-allow merchant-wide"
        disabled={!available}
        onClick={() => session.start(length)}
      >
        {copy.start}
      </button>
      {available ? null : <small>{copy.unavailable}</small>}
    </div>
  );
}
