import { useEffect, useRef } from "react";

/**
 * Shown where the SMS handoff would have opened when its phone parsing could not load (offline
 * before it was ever fetched). A dialog, not a composer notice: "Send as SMS" also runs from the
 * new-message picker inside the inbox drawer, where a notice under the composer is hidden. Kept
 * in the main bundle on purpose, since it has to show exactly when a download just failed.
 */
export function SmsHandoffUnavailable({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <UnavailableDialog onClose={onClose} /> : null;
}

function UnavailableDialog({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div className="sms-handoff-backdrop" role="presentation">
      <section
        className="sms-handoff-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="sms-handoff-unavailable-title"
        aria-describedby="sms-handoff-unavailable-body"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="sms-handoff-heading">
          <div>
            <span className="eyebrow">External carrier message</span>
            <h2 id="sms-handoff-unavailable-title">SMS app not ready</h2>
          </div>
        </div>
        <p id="sms-handoff-unavailable-body">
          {navigator.onLine === false
            ? "Part of Grogoni that the SMS handoff needs has not downloaded to this device yet. Your message is kept. Try again once you are online."
            : "Grogoni could not load what the SMS handoff needs, usually because a newer version is being set up. Your message is kept. Try again in a moment."}
        </p>
        <div className="sms-handoff-actions">
          <button ref={closeRef} type="button" onClick={onClose}>
            OK
          </button>
        </div>
      </section>
    </div>
  );
}
