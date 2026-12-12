import type { ConversationVoiceState } from "./messaging/conversation-voice";

/** What a customer sees during a call with a shop, in Kiswahili and English. */
const stateText: Partial<Record<ConversationVoiceState, string>> = {
  opening: "Inaunganisha… · Connecting…",
  listening: "Ongea, tunakusikiliza · Speak, we're listening",
  user_speaking: "Tunakusikia… · Hearing you…",
  transcribing: "Tunaelewa… · Getting that…",
  queued: "Subiri kidogo… · One moment…",
  waiting: "Duka linajibu… · The shop is answering…",
  speaking: "Duka linaongea · The shop is speaking",
  paused: "Simu imesimama ukiwa mbali · Paused while you're away",
  reconnecting: "Inaunganisha upya… · Reconnecting…",
  muted: "Maikrofoni imezimwa · Microphone off"
};

/**
 * The customer's hands-free call with the shop (useStorefrontCall, docs/commerce/live-storefront.md).
 * One tap starts it; the shop's helper (or a person at the shop) answers aloud.
 */
export function StorefrontCallBar({
  call,
  shopName
}: {
  call: {
    available: boolean;
    active: boolean;
    state: ConversationVoiceState;
    notice: string | null;
    toggle: () => void;
    interrupt: () => void;
  };
  shopName: string;
}) {
  if (!call.available && !call.active) return null;
  if (!call.active)
    return (
      <div className="storefront-call">
        <button type="button" className="storefront-call-start" onClick={call.toggle}>
          Piga simu · Talk to {shopName}
        </button>
        {call.state === "failed" && call.notice ? <small role="status">{call.notice}</small> : null}
      </div>
    );
  return (
    <div className="storefront-call is-active" role="group" aria-label={`Call with ${shopName}`}>
      <span className="storefront-call-dot" aria-hidden="true" />
      <p role="status">{call.notice ?? stateText[call.state] ?? ""}</p>
      <div className="storefront-call-actions">
        {call.state === "speaking" ? (
          <button type="button" className="secondary" onClick={call.interrupt}>
            Nataka kuongea · Let me speak
          </button>
        ) : null}
        <button type="button" className="storefront-call-end" onClick={call.toggle}>
          Kata simu · End call
        </button>
      </div>
    </div>
  );
}
