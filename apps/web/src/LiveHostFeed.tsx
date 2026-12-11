import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Hand, Mic, Radio, Send, ShoppingCart, Sparkles, X } from "lucide-react";
import type { LiveHostTicketResponse } from "@grogoni/shared-types";
import { postJson } from "./api-helpers";
import { getErrorMessage, startVoiceInput } from "./chat-message-plumbing";
import { formatMoney } from "./formatters";
import { apiUrl, LiveStream } from "./live-host/live-stream";
import { liveHostCopy } from "./live-host-copy";
import "./live-host.css";

/*
 * The storefront's live host feed (docs/commerce/live-host.md): one AI host stream per in-stock
 * product, swiped vertically. Adapted from sudhir-b/unperfect's Feed and StreamCard (MIT).
 * Each live host bills the platform for at least a minute, so only the host on screen and the
 * next one are live; a host swiped past, or a hidden tab, stops.
 */

/** Hosts below the one on screen kept live, so a swipe lands on someone already talking. */
const WARM_AHEAD = 1;

function useStream(stream: LiveStream) {
  return useSyncExternalStore(stream.subscribe, () => stream.rev);
}

function mediaUrl(path: string | null): string | null {
  if (path === null) return null;
  return path.startsWith("/public/") ? apiUrl(path) : path;
}

function StreamCard(props: {
  stream: LiveStream;
  poster: string;
  active: boolean;
  shopName: string;
  hostName: string;
  onAddToCart: () => void;
}) {
  const { stream, active } = props;
  useStream(stream);
  const video = useRef<HTMLVideoElement>(null);
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const copy = liveHostCopy();
  const product = stream.product;
  const thumb = mediaUrl(product.image);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (stream.stream && element.srcObject !== stream.stream) {
      element.srcObject = stream.stream;
      element.play().catch(() => undefined);
    }
    if (!stream.stream && element.srcObject) element.srcObject = null;
  });

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.muted = !active;
    if (active) element.play().catch(() => undefined);
  }, [active, stream.stream]);

  const submit = () => {
    if (!draft.trim()) return;
    stream.ask(draft);
    setDraft("");
    (document.activeElement as HTMLElement | null)?.blur();
  };

  // A question by voice (mockup screen 27): the browser listens in the feed's language and the
  // words go to the host exactly like a typed question.
  const askByVoice = () => {
    setVoiceNote("");
    setListening(true);
    const recognition = startVoiceInput(
      (transcript) => {
        const question = transcript.trim();
        if (question === "") return;
        stream.draft(question);
        stream.ask(question);
      },
      () => {
        setListening(false);
        setVoiceNote(copy.noVoice);
      },
      () => setListening(false),
      copy.speech
    );
    if (recognition === null) setListening(false);
  };

  return (
    <section className="live-host-card" aria-label={copy.selling(props.hostName, product.name)}>
      <video
        ref={video}
        className="live-host-video"
        poster={props.poster}
        playsInline
        autoPlay
        muted
      />
      {!stream.stream && <img className="live-host-video" src={props.poster} alt="" />}
      <div className="live-host-shade-top" />
      <div className="live-host-shade-bottom" />

      <header className="live-host-top">
        <span className={`live-host-badge${stream.status === "live" ? " is-live" : ""}`}>
          <Radio size={12} aria-hidden="true" />
          {stream.status === "live"
            ? copy.live
            : stream.status === "connecting"
              ? copy.connecting
              : copy.offline}
        </span>
        <span className="live-host-shop">
          {props.hostName} · {props.shopName}
        </span>
      </header>

      <div className="live-host-bubbles" aria-live="polite">
        {stream.bubbles.map((bubble) => (
          <div key={bubble.id} className="live-host-bubble">
            {bubble.text}
          </div>
        ))}
      </div>

      <div className="live-host-bottom">
        <div className="live-host-chips">
          {stream.chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="live-host-chip"
              onClick={() => stream.ask(chip.label, chip)}
            >
              {chip.kind === "action" ? (
                <Hand size={13} aria-hidden="true" />
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              {chip.label}
            </button>
          ))}
        </div>

        <form
          className="live-host-ask"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              stream.draft(event.target.value);
            }}
            placeholder={
              listening ? copy.listening : stream.status === "live" ? copy.ask : copy.askLater
            }
            disabled={stream.status !== "live"}
            enterKeyHint="send"
            maxLength={140}
            aria-label={copy.askLabel(props.hostName)}
          />
          {draft ? (
            <button type="submit" className="live-host-send" aria-label={copy.send}>
              <Send size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className={`live-host-send live-host-mic${listening ? " is-listening" : ""}`}
              aria-label={copy.speak}
              aria-pressed={listening}
              disabled={stream.status !== "live" || listening}
              onClick={askByVoice}
            >
              <Mic size={16} aria-hidden="true" />
            </button>
          )}
        </form>
        {voiceNote ? (
          <p className="live-host-voice-note" role="status">
            {voiceNote}
          </p>
        ) : null}

        <div className="live-host-product">
          {thumb ? (
            <img className="live-host-thumb" src={thumb} alt="" />
          ) : (
            <span className="live-host-thumb" />
          )}
          <div className="live-host-product-text">
            <strong>{product.name}</strong>
            <span>
              {product.sellingPrice === null ? copy.askPrice : formatMoney(product.sellingPrice)} /{" "}
              {product.unit}
            </span>
          </div>
          <button type="button" className="live-host-buy" onClick={props.onAddToCart}>
            <ShoppingCart size={16} aria-hidden="true" /> {copy.addToCart}
          </button>
        </div>
        <p className="live-host-disclosure">{copy.disclosure}</p>
      </div>

      {(stream.status === "error" ||
        (stream.status === "ended" && stream.endReason !== "away")) && (
        <div className="live-host-ended">
          {stream.error ? <p>{stream.error}</p> : null}
          <button type="button" onClick={() => stream.start()}>
            {stream.status === "error" ? copy.reconnect : copy.again}
          </button>
        </div>
      )}
    </section>
  );
}

export default function LiveHostFeed(props: {
  agentId: string;
  capabilityToken: string;
  hostName: string;
  onAddToCart: (productId: string) => void;
  onClose: () => void;
}) {
  const { agentId, capabilityToken, onClose } = props;
  const copy = liveHostCopy();
  const [ticket, setTicket] = useState<LiveHostTicketResponse | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const ticketRef = useRef<LiveHostTicketResponse | null>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);

  // A ticket lasts minutes; it is renewed before it runs out so a long visit keeps working.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      postJson<LiveHostTicketResponse>(
        `/public/storefronts/${encodeURIComponent(agentId)}/live-host`,
        { capabilityToken },
        { urgent: true }
      )
        .then((next) => {
          if (!alive) return;
          ticketRef.current = next;
          setTicket((current) => current ?? next);
          const renewIn = Date.parse(next.expiresAt) - Date.now() - 2 * 60_000;
          timer = setTimeout(load, Math.max(30_000, renewIn));
        })
        .catch((caught: unknown) => {
          if (alive && ticketRef.current === null) setError(getErrorMessage(caught));
        });
    };
    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [agentId, capabilityToken]);

  const streams = useMemo(
    () =>
      ticket === null
        ? []
        : ticket.scenario.products.map(
            (product) => new LiveStream(product, () => ticketRef.current ?? ticket)
          ),
    [ticket]
  );

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }),
      { threshold: 0.6 }
    );
    cards.current.forEach((card) => card && observer.observe(card));
    return () => observer.disconnect();
  }, [streams]);

  // Only the host on screen and the next WARM_AHEAD bill; hosts behind stop.
  useEffect(() => {
    streams.forEach((stream, index) => {
      const near = index >= active && index - active <= WARM_AHEAD;
      if (near && stream.canAutoStart) stream.start();
      if (!near && (stream.status === "live" || stream.status === "connecting"))
        stream.stop("away");
    });
  }, [active, streams]);

  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  // A hidden tab stops every host (they bill while unseen); coming back restarts the near ones.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        streams.forEach((stream) => stream.stop("away"));
        return;
      }
      const current = activeRef.current;
      streams.forEach((stream, index) => {
        if (index >= current && index - current <= WARM_AHEAD && stream.canAutoStart)
          stream.start();
      });
    };
    const onPageHide = () => streams.forEach((stream) => stream.stop("away"));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      streams.forEach((stream) => stream.stop());
    };
  }, [streams]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const poster = ticket ? apiUrl(ticket.scenario.photoPath) : "";

  return (
    <div
      className="live-host-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={copy.liveLabel(props.hostName)}
    >
      <button type="button" className="live-host-close" onClick={onClose} aria-label={copy.close}>
        <X size={20} aria-hidden="true" />
      </button>
      {ticket === null ? (
        <div className="live-host-loading">
          {error ? (
            <>
              <p>{error}</p>
              <button type="button" onClick={onClose}>
                {copy.back}
              </button>
            </>
          ) : (
            <p>{copy.ready(props.hostName)}</p>
          )}
        </div>
      ) : (
        <div className="live-host-feed">
          {streams.map((stream, index) => (
            <div
              key={stream.product.id}
              className="live-host-slot"
              data-index={index}
              ref={(element) => {
                cards.current[index] = element;
              }}
            >
              <StreamCard
                stream={stream}
                poster={poster}
                active={index === active}
                shopName={ticket.scenario.shopName}
                hostName={ticket.scenario.host.name}
                onAddToCart={() => {
                  props.onAddToCart(stream.product.id);
                  setToast(copy.added(stream.product.name));
                  setTimeout(() => setToast(null), 1800);
                }}
              />
            </div>
          ))}
        </div>
      )}
      {toast && (
        <div className="live-host-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
