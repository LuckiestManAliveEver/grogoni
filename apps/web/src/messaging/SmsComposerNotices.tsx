import type { ChatComposerState } from "../hooks/useChatComposerState";
import { smsSegmentHint } from "./sms-transport";

/** SMS count under the composer, and the offline offer to use the phone's own SMS app. */
export function SmsComposerNotices({ composer }: { composer: ChatComposerState }) {
  const hint =
    composer.selectedProvider === "native_sms" ? smsSegmentHint(composer.liveDraft) : null;
  return (
    <>
      {hint !== null ? (
        <small className="sms-segment-hint" aria-live="polite">
          {hint}
        </small>
      ) : null}
      {composer.smsAppOffer !== null ? (
        <div className="external-share-notice sms-app-offer" role="status">
          <small>
            You are offline, so Grogoni cannot pass this to your SMS phone. Your message is kept
            here.
          </small>
          <span className="sms-app-offer-actions">
            <button type="button" onClick={composer.acceptSmsAppOffer}>
              Use my phone&apos;s SMS app
            </button>
            <button type="button" onClick={composer.dismissSmsAppOffer}>
              Keep draft
            </button>
          </span>
        </div>
      ) : null}
    </>
  );
}
