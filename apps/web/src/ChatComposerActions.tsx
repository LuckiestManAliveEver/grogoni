import { lazy, Suspense, useEffect, useState } from "react";

import type { GrogoniMode } from "./app-shell";
import { loadLazyModuleWithRecovery } from "./lazy-module-recovery";
import { merchantCopy } from "./merchant-copy";
import { StackedModule } from "./StackedModule";

/** A tile glyph in the shop's line-icon style (the old CSS-drawn icons broke inside 48px tiles). */
function ActionIcon({ d }: { d: string }) {
  return (
    <span className="soko-action-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" focusable="false">
        <path
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

// The Add stock sheet (mockup screen 7) loads only when opened: it pulls in the gallery, import
// and catalogue panels.
const AddStockSheet = lazy(() =>
  loadLazyModuleWithRecovery("composer-add-stock", () => import("./AddStockSheet"))
);

interface ChatComposerActionsProps {
  draftHasText: boolean;
  mode: GrogoniMode;
  open: boolean;
  sendViaLabel: string;
  onAttachFiles: () => void;
  onAddParticipants?: () => void;
  /** Present when this browser can record and the composer can attach the recording. */
  onRecordVoiceNote?: () => void;
  onClose: () => void;
  onOpenCommand?: () => void;
  onSendSms: () => void;
  onSendVia: () => void;
  onShareApps: () => void;
  onTakePhoto: () => void;
  /** A shop's "Add stock": the five sources, shown in this sheet in place of the actions. */
  addStock?: { businessId: string; onSay: (draft: string) => void };
}

export function ChatComposerActions({
  draftHasText,
  mode,
  open,
  sendViaLabel,
  onAttachFiles,
  onAddParticipants,
  onRecordVoiceNote,
  onClose,
  onOpenCommand,
  onSendSms,
  onSendVia,
  onShareApps,
  onTakePhoto,
  addStock
}: ChatComposerActionsProps) {
  const [stockOpen, setStockOpen] = useState(false);
  useEffect(() => {
    if (!open) setStockOpen(false);
  }, [open]);
  const stockCopy = merchantCopy().stock;
  return (
    <StackedModule
      className="composer-actions-module"
      moduleId="composer-message-actions"
      open={open}
      title={stockOpen ? stockCopy.title : "More message actions"}
      onClose={onClose}
    >
      {stockOpen && addStock ? (
        <Suspense fallback={<p>{stockCopy.title}…</p>}>
          <AddStockSheet businessId={addStock.businessId} onSay={addStock.onSay} />
        </Suspense>
      ) : null}
      {stockOpen && addStock ? null : (
        <div className="composer-action-grid">
          {addStock && mode === "seller" ? (
            <button
              type="button"
              className="soko-add-stock-action"
              aria-label={stockCopy.open}
              onClick={() => setStockOpen(true)}
            >
              <span className="soko-add-stock-plus" aria-hidden="true">
                +
              </span>
              <span>{stockCopy.open}</span>
            </button>
          ) : null}
          {onAddParticipants ? (
            <button type="button" aria-label="Add agent or contact" onClick={onAddParticipants}>
              <span aria-hidden="true">＋</span>
              <span>Add agent or contact</span>
            </button>
          ) : null}
          <button type="button" aria-label="Send via" onClick={onSendVia}>
            <ActionIcon d="M7 3h11v18H7zM4 7h3M4 12h3M4 17h3M12.5 10a2 2 0 100-4 2 2 0 000 4zM9.5 15c.5-2 5.5-2 6 0" />
            <span>{sendViaLabel}</span>
          </button>
          {mode === "seller" ? (
            <button
              type="button"
              aria-label="Take photo"
              data-testid="seller-photo-button"
              onClick={onTakePhoto}
            >
              <ActionIcon d="M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z" />
              <span>Camera</span>
            </button>
          ) : null}
          <button type="button" aria-label="Photos" onClick={onAttachFiles}>
            <ActionIcon d="M4 5h16v14H4zM4 15l4-4 5 5 3-3 4 4M15.5 9.5h.01" />
            <span>Photos</span>
          </button>
          <button type="button" aria-label="Files" onClick={onAttachFiles}>
            <ActionIcon d="M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4" />
            <span>Files</span>
          </button>
          {onRecordVoiceNote ? (
            <button type="button" aria-label="Record voice note" onClick={onRecordVoiceNote}>
              <ActionIcon d="M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3" />
              <span>Voice note</span>
            </button>
          ) : null}
          {mode === "seller" && onOpenCommand ? (
            <button type="button" aria-label="Open command" onClick={onOpenCommand}>
              <span className="composer-command-icon" aria-hidden="true">
                #
              </span>
              <span>Command</span>
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Send as SMS"
            disabled={!draftHasText}
            onClick={onSendSms}
          >
            <span className="composer-sms-icon" aria-hidden="true">
              SMS
            </span>
            <span>Send as SMS</span>
          </button>
          <button
            type="button"
            aria-label="Share to apps"
            disabled={!draftHasText}
            onClick={onShareApps}
          >
            <span className="composer-share-icon" aria-hidden="true">
              ↗
            </span>
            <span>Share to apps</span>
          </button>
        </div>
      )}
    </StackedModule>
  );
}
