import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { CountryCode } from "libphonenumber-js";
import type { Scope } from "@grogoni/offline-runtime";
import type {
  ChannelEndpointSummary,
  ChannelProvider,
  MessageHandoffStatus
} from "@grogoni/shared-types";

import type { SmsHandoffRequest } from "../messaging/SmsHandoffDialog";
import { buildSmsHandoffRequest } from "../messaging/sms-handoff";
import { chooseSmsRoute } from "../messaging/sms-transport";
import { externalShareNoticeFor, shareMessageExternally } from "../messaging/platform-handoff";
import { useBluetoothSendState } from "./bluetoothSendState";

interface ChatComposerStateInput {
  activeConversationId: string | null;
  channelEndpoints: ChannelEndpointSummary[];
  chatDraft: string;
  initialEmailSubject: string;
  nearbyScope: Scope | null;
  smsDefaultCountry: CountryCode;
  smsFallbackRecipient?: { recipient: string; label: string };
  onDraftChange: (draft: string) => void;
  onPlatformHandoff: (status: MessageHandoffStatus, normalizedErrorCode: string | null) => void;
  onSend: (draft: string, provider?: ChannelProvider, subject?: string, invoiceId?: string) => void;
}

export function useChatComposerState(input: ChatComposerStateInput) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sellerPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const draftSyncTimerRef = useRef<number | null>(null);
  const [smsHandoffRequest, setSmsHandoffRequest] = useState<SmsHandoffRequest | null>(null);
  // An offer to use the phone's SMS app. Grogoni never opens it on its own.
  const [smsAppOffer, setSmsAppOffer] = useState<{ recipient: string; label: string } | null>(null);
  const [externalShareNotice, setExternalShareNotice] = useState<string | null>(null);
  const [liveDraft, setLiveDraft] = useState(input.chatDraft);
  const [emailSubject, setEmailSubject] = useState(input.initialEmailSubject);
  const [emailInvoiceId, setEmailInvoiceId] = useState("");
  const [selectedProvider, setSelectedProviderState] = useState<ChannelProvider | null>(null);
  const bluetooth = useBluetoothSendState(input.nearbyScope);
  const resetBluetooth = bluetooth.reset;

  const setSelectedProvider = useCallback(
    (provider: ChannelProvider | null) => {
      bluetooth.reset();
      setSelectedProviderState(provider);
    },
    [bluetooth]
  );

  function selectBluetooth() {
    setSelectedProviderState(null);
    bluetooth.select();
  }

  function clearDraftSyncTimer() {
    if (draftSyncTimerRef.current === null) return;
    window.clearTimeout(draftSyncTimerRef.current);
    draftSyncTimerRef.current = null;
  }

  function updateLiveDraft(nextDraft: string) {
    setLiveDraft(nextDraft);
    clearDraftSyncTimer();
    draftSyncTimerRef.current = window.setTimeout(() => {
      draftSyncTimerRef.current = null;
      input.onDraftChange(nextDraft);
    }, 120);
  }

  function commitDraft(nextDraft: string) {
    clearDraftSyncTimer();
    setLiveDraft(nextDraft);
    input.onDraftChange(nextDraft);
  }

  function sendLiveDraft() {
    clearDraftSyncTimer();
    // A send within the 120 ms sync window would leave the parent's draft behind the composer.
    // Commit it first, so the send's own setChatDraft("") is a change that clears the composer,
    // and a send that keeps the draft ("Your draft is saved") keeps this text.
    if (input.chatDraft !== liveDraft) flushSync(() => input.onDraftChange(liveDraft));
    if (bluetooth.selected) {
      bluetooth.send(liveDraft, () => {
        setLiveDraft("");
        input.onDraftChange("");
      });
      return;
    }
    if (
      navigator.onLine === false &&
      input.smsFallbackRecipient !== undefined &&
      (selectedProvider === null ||
        selectedProvider === "grogoni" ||
        selectedProvider === "native_sms") &&
      liveDraft.trim().length > 0
    ) {
      // Offline, Grogoni cannot hand the message to the shop's SMS phone. Offer the phone's own
      // SMS app instead of opening it: the person decides. The draft stays intact.
      setSmsAppOffer(input.smsFallbackRecipient);
      return;
    }
    input.onSend(
      liveDraft,
      selectedProvider ?? "grogoni",
      selectedProvider === "email" ? emailSubject : undefined,
      selectedProvider === "email" && emailInvoiceId !== "" ? emailInvoiceId : undefined
    );
  }

  /**
   * "Send as SMS": through Grogoni and the shop's connected SMS phone when that route exists;
   * otherwise the review sheet for the phone's SMS app (an explicit, confirmed handoff).
   */
  function sendAsSms(recipient: string, label: string) {
    if (liveDraft.trim().length === 0) return;
    const route = chooseSmsRoute({
      endpoints: input.channelEndpoints,
      online: navigator.onLine !== false,
      hasRecipient: recipient.trim().length > 0 || label.trim().length > 0
    });
    if (route === "integrated") {
      clearDraftSyncTimer();
      if (input.chatDraft !== liveDraft) flushSync(() => input.onDraftChange(liveDraft));
      input.onSend(liveDraft, "native_sms");
      return;
    }
    if (route === "manual_offer") openSmsHandoff(recipient, label);
  }

  function acceptSmsAppOffer() {
    if (smsAppOffer === null) return;
    openSmsHandoff(smsAppOffer.recipient, smsAppOffer.label);
    setSmsAppOffer(null);
  }

  function openSmsHandoff(recipient: string, label: string) {
    setSmsHandoffRequest(
      buildSmsHandoffRequest(recipient, label, liveDraft, input.smsDefaultCountry)
    );
  }

  async function openPlatformHandoff(label: string) {
    const result = await shareMessageExternally({
      text: liveDraft,
      title: label.trim() ? `Message for ${label.trim()}` : "Message from Grogoni"
    });
    input.onPlatformHandoff(result.status, result.errorCode);
    setExternalShareNotice(externalShareNoticeFor(result.status));
  }

  useEffect(() => setLiveDraft(input.chatDraft), [input.chatDraft]);

  useEffect(() => {
    setEmailSubject(input.initialEmailSubject);
    setEmailInvoiceId("");
  }, [input.activeConversationId, input.initialEmailSubject]);

  // Endpoint refreshes must never change the selected route. Offline SMS is
  // reviewed separately when Send is pressed.
  useEffect(() => {
    resetBluetooth();
    setSelectedProviderState(null);
    setSmsAppOffer(null);
  }, [input.activeConversationId, resetBluetooth]);

  useEffect(() => () => clearDraftSyncTimer(), []);

  return {
    bluetoothAvailable: bluetooth.available,
    bluetoothBusy: bluetooth.busy,
    bluetoothError: bluetooth.error,
    bluetoothStatus: bluetooth.status,
    acceptSmsAppOffer,
    commitDraft,
    dismissSmsAppOffer: () => setSmsAppOffer(null),
    emailInvoiceId,
    emailSubject,
    externalShareNotice,
    fileInputRef,
    liveDraft,
    openPlatformHandoff,
    openSmsHandoff,
    selectBluetooth,
    selectedProvider,
    sellerPhotoInputRef,
    sendAsSms,
    sendLiveDraft,
    sendViaBluetooth: bluetooth.selected,
    setEmailInvoiceId,
    setEmailSubject,
    setSelectedProvider,
    setSmsHandoffRequest,
    smsAppOffer,
    smsHandoffRequest,
    updateLiveDraft
  };
}

export type ChatComposerState = ReturnType<typeof useChatComposerState>;
