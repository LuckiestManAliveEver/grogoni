import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ConversationInboxItem } from "@grogoni/shared-types";

import { getErrorMessage } from "./chat-message-plumbing";
import { useEscapeKey } from "./hooks/useChatThreadView";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { loadLazyModuleWithRecovery, ownerModuleKeys } from "./lazy-module-recovery";
import type { DevicePhonebookContact } from "./phonebook-device-cache";

/** Opened on demand; it carries phone-number parsing, so it loads when the person asks for it. */
const RecipientPicker = lazy(async () => {
  const module = await loadLazyModuleWithRecovery(
    ownerModuleKeys.recipientPicker,
    () => import("./RecipientPicker")
  );
  return { default: module.RecipientPicker };
});

/**
 * A new message, in the chat window. It stands where the thread and the composer were, so nothing
 * can be typed or sent to the chat that was open before: the composer comes back only with the
 * chat of the person chosen here.
 */
export function NewMessageWindow({
  contacts,
  recent,
  assistantName,
  onChoose,
  onOpen,
  onSms,
  onClose
}: {
  contacts: readonly DevicePhonebookContact[];
  recent: readonly ConversationInboxItem[];
  assistantName: string;
  /** Opens a chat with this person. False: the chat did not open and this window should stay. */
  onChoose: (recipient: string, name: string) => Promise<boolean>;
  onOpen: (conversationId: string) => void;
  onSms: (recipient: string, name: string) => void;
  onClose: () => void;
}) {
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Anywhere on the page: the picker holds no focus while a chat opens or its code loads. An open
  // dialog (the SMS handoff) takes Escape for itself.
  useEscapeKey((event) => {
    const inDialog =
      event.target instanceof Element &&
      event.target.closest("[role=dialog], [role=alertdialog]") !== null;
    if (!event.defaultPrevented && !inDialog) onClose();
  });

  async function choose(recipient: string, name: string) {
    if (opening !== null) return;
    setOpening(name || recipient);
    setError(null);
    let failure: string | null = null;
    try {
      if (!(await onChoose(recipient, name))) failure = "That chat could not be opened. Try again.";
    } catch (cause) {
      failure = getErrorMessage(cause);
    }
    if (!mounted.current) return;
    setOpening(null);
    if (failure === null) onClose();
    else setError(failure);
  }

  return (
    <div className="new-message-window" role="region" aria-label="New message">
      <div className="new-message-heading">
        <h3>New message</h3>
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
      {opening !== null ? (
        <p className="new-message-status" role="status">
          Opening a chat with {opening}…
        </p>
      ) : null}
      {error !== null ? (
        <p className="new-message-status" role="alert">
          {error}
        </p>
      ) : null}
      <LazyModuleErrorBoundary moduleKey={ownerModuleKeys.recipientPicker} label="New message">
        <Suspense
          fallback={
            <p className="recipient-picker-loading" role="status">
              Opening contacts…
            </p>
          }
        >
          <RecipientPicker
            contacts={contacts}
            recent={recent}
            assistantName={assistantName}
            busy={opening !== null}
            onChoose={(recipient, name) => void choose(recipient, name)}
            onOpen={onOpen}
            onSms={onSms}
          />
        </Suspense>
      </LazyModuleErrorBoundary>
    </div>
  );
}
