import { useEffect, useRef, useState } from "react";
import type {
  PublicStorefrontMessageSummary,
  StorefrontLiveConversation,
  StorefrontTakeoverSummary
} from "@grogoni/shared-types";

import { deleteJson, fetchFreshJson, postJson, putJson } from "./api-helpers";
import { merchantCopy } from "./merchant-copy";
import { useVoiceInput } from "./hooks/useVoiceInput";
import {
  browserSpeechEnvironment,
  postVoice,
  speakReply,
  type SpeechPlayback
} from "./messaging/voice-speech";

/** How often the open panel asks for new lines. Only while this view is on screen. */
export const livePollMs = 4_000;

/**
 * Nichukue (mockup 3, docs/commerce/live-storefront.md): storefront customers talking with the
 * shop's helper right now. The owner can listen (new lines read aloud on this phone), take the
 * chat over so the helper stays quiet for that customer, reply as the shop, and hand it back.
 * Nothing shows when no customer is talking.
 */
export function LiveStorefrontChats({ businessId }: { businessId: string }) {
  const [chats, setChats] = useState<StorefrontLiveConversation[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () =>
      fetchFreshJson<StorefrontLiveConversation[]>(`/businesses/${businessId}/storefront/live`)
        .then((live) => {
          if (active) setChats(live);
        })
        .catch(() => {
          // Members who may not read customers, or a dropped connection: show nothing.
          if (active) setChats([]);
        });
    void load();
    const timer = window.setInterval(() => void load(), livePollMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [businessId, tick]);

  if (chats.length === 0) return null;
  return (
    <section className="soko-live-list" aria-label={merchantCopy().live.title}>
      {chats.map((chat) => (
        <LiveChat
          key={chat.conversationId}
          businessId={businessId}
          chat={chat}
          onChanged={() => setTick((value) => value + 1)}
        />
      ))}
    </section>
  );
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function LiveChat({
  businessId,
  chat,
  onChanged
}: {
  businessId: string;
  chat: StorefrontLiveConversation;
  onChanged: () => void;
}) {
  const copy = merchantCopy().live;
  const [takeover, setTakeover] = useState<StorefrontTakeoverSummary>(chat.takeover);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const spoken = useRef(new Set<string>());
  const playback = useRef<SpeechPlayback | null>(null);

  useEffect(() => setTakeover(chat.takeover), [chat.takeover]);
  useEffect(() => () => playback.current?.stop(), []);

  // While listening, each new customer or helper line is read aloud, one after another.
  useEffect(() => {
    if (!listening) return;
    const fresh = chat.messages.filter(
      (message) => message.author !== "shop" && !spoken.current.has(message.id)
    );
    if (fresh.length === 0 || playback.current) return;
    for (const message of fresh) spoken.current.add(message.id);
    const started = speakReply(
      browserSpeechEnvironment(postVoice),
      fresh.map((message) => message.body).join(" ")
    );
    playback.current = started;
    void started.done.finally(() => {
      if (playback.current === started) playback.current = null;
    });
  }, [chat.messages, listening]);

  function toggleListen() {
    if (listening) {
      playback.current?.stop();
      playback.current = null;
      setListening(false);
      return;
    }
    // Lines already on screen are not read again; only what is said from now on.
    for (const message of chat.messages) spoken.current.add(message.id);
    // Unlock audio inside the tap with a moment of the helper's last line.
    const last = chat.messages.at(-1);
    if (last && last.author !== "shop") {
      playback.current = speakReply(browserSpeechEnvironment(postVoice), last.body);
      void playback.current.done.finally(() => (playback.current = null));
    }
    setListening(true);
  }

  /** Sends the owner's reply as the shop; on a call the customer hears it read aloud. */
  function sendReply(text: string, typed: boolean) {
    void run(async () => {
      await postJson("/v1/messages", {
        conversationId: chat.conversationId,
        clientMessageId: `live-${crypto.randomUUID()}`,
        content: { type: "text", text }
      });
      if (typed) setDraft("");
    });
  }

  // Speak a reply: tap, talk, tap again. What was said is sent as the shop's reply.
  const voice = useVoiceInput((text) => {
    if (text.trim()) sendReply(text.trim(), false);
  });

  function speak() {
    // The phone must not read the chat aloud into its own microphone.
    if (!voice.listening) {
      playback.current?.stop();
      playback.current = null;
    }
    voice.toggle();
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setNote("");
    try {
      await work();
      onChanged();
    } catch {
      setNote(copy.failed);
    } finally {
      setBusy(false);
    }
  }

  const url = `/businesses/${businessId}/storefront/conversations/${encodeURIComponent(chat.conversationId)}/takeover`;
  const onCall = chat.call?.active === true;
  const since = onCall && chat.call.startedAt ? chat.call.startedAt : chat.messages[0]?.createdAt;
  const last = chat.messages.at(-1);
  const author = (message: PublicStorefrontMessageSummary) =>
    message.author === "customer"
      ? copy.customer
      : message.author === "agent"
        ? copy.helper
        : copy.shop;

  return (
    <article className={takeover.active ? "soko-live is-taken" : "soko-live"}>
      <header>
        <span className="soko-live-dot" aria-hidden="true" />
        <strong>
          {onCall ? copy.callTitle : copy.title} ·{" "}
          {since ? clock(Date.now() - Date.parse(since)) : "00:00"}
        </strong>
      </header>
      <p>
        {takeover.active
          ? onCall
            ? copy.onCallWithYou
            : copy.withYou
          : onCall
            ? copy.onCallWithHelper
            : copy.withHelper}
      </p>
      <ul className="soko-live-people">
        <li>
          <span aria-hidden="true">{copy.customer.slice(0, 1)}</span>
          {copy.customer}
          {last?.author === "customer" ? <small>{copy.speaking}</small> : null}
        </li>
        <li>
          <span aria-hidden="true">{copy.shop.slice(0, 1)}</span>
          {takeover.active ? copy.talking : copy.listening}
        </li>
      </ul>
      <ol className="soko-live-lines" aria-live="polite">
        {chat.messages.slice(-6).map((message) => (
          <li key={message.id} data-author={message.author}>
            <small>{author(message)}</small>
            <span>“{message.body}”</span>
          </li>
        ))}
      </ol>
      {takeover.active && takeover.lapsesAt ? (
        <p className="shell-note">
          {copy.paused(
            new Date(takeover.lapsesAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit"
            })
          )}
        </p>
      ) : null}
      {takeover.active && onCall ? <p className="shell-note">{copy.spokenToCustomer}</p> : null}
      {takeover.active ? (
        <form
          className="soko-live-reply"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (text.length > 0) sendReply(text, true);
          }}
        >
          <button
            type="button"
            className={voice.listening ? "soko-live-speak is-on" : "soko-live-speak"}
            aria-pressed={voice.listening}
            disabled={busy || voice.starting || voice.transcribing}
            onClick={speak}
          >
            {voice.listening ? copy.speakDone : copy.speak}
          </button>
          <label>
            {copy.replyLabel}
            <input
              value={draft}
              placeholder={copy.replyPlaceholder}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || draft.trim().length === 0}>
            {copy.send}
          </button>
          {voice.listening || voice.starting || voice.transcribing || voice.error ? (
            <small className="soko-live-voice" role="status">
              {voice.error ??
                (voice.transcribing
                  ? copy.speakSending
                  : voice.starting
                    ? copy.speakOpening
                    : copy.speakNow)}
            </small>
          ) : null}
        </form>
      ) : null}
      <div className="soko-live-actions">
        <button type="button" className="secondary" aria-pressed={listening} onClick={toggleListen}>
          {listening ? copy.mute : copy.listen}
        </button>
        {takeover.active ? (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => setTakeover(await deleteJson<StorefrontTakeoverSummary>(url)))
            }
          >
            {copy.handBack}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => setTakeover(await putJson<StorefrontTakeoverSummary>(url, {})))
            }
          >
            {copy.takeOver}
          </button>
        )}
      </div>
      {note.length > 0 ? (
        <p className="shell-note" role="status">
          {note}
        </p>
      ) : null}
    </article>
  );
}
