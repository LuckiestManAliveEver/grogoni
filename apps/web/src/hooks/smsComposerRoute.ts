import { useCallback, useEffect, useRef, useState } from "react";

import type { CountryCode } from "libphonenumber-js";
import type { ChannelEndpointSummary } from "@grogoni/shared-types";

import type { SmsHandoffRequest } from "../messaging/SmsHandoffDialog";
import { chooseSmsRoute } from "../messaging/sms-transport";
import { loadPhoneTools } from "../phone-tools-loader";
import { scheduleMessagingWarmup } from "../prefetch";

type SmsRecipient = { recipient: string; label: string };

/**
 * SMS routing for the composer. "Send as SMS" goes through Grogoni and the shop's connected SMS
 * phone when that route exists; otherwise the person reviews a handoff to the phone's SMS app.
 * Grogoni never opens the SMS app on its own: offline it only offers it (smsAppOffer).
 */
export function useSmsComposerRoute(
  input: { channelEndpoints: ChannelEndpointSummary[]; smsDefaultCountry: CountryCode },
  liveDraft: string,
  sendIntegrated: () => void
) {
  const [smsHandoffRequest, setSmsHandoffRequest] = useState<SmsHandoffRequest | null>(null);
  const [smsAppOffer, setSmsAppOffer] = useState<SmsRecipient | null>(null);

  // Each handoff the person asks for gets a number; a newer request, a conversation change or
  // unmounting retires the older one, so a slow phone-tools load never opens the dialog late
  // over a different conversation.
  const handoffRequest = useRef(0);
  const [smsHandoffFailed, setSmsHandoffFailed] = useState(false);

  // Phone parsing and the new-message picker load on demand. Fetch them once the composer is idle,
  // so the handoff and the picker, which often run offline, find them in the browser cache.
  useEffect(() => scheduleMessagingWarmup(), []);
  useEffect(
    () => () => {
      handoffRequest.current += 1;
    },
    []
  );

  /** `body` is the draft unless given: a new message is not what was typed to the open chat. */
  function openSmsHandoff(recipient: string, label: string, body = liveDraft) {
    const request = ++handoffRequest.current;
    const country = input.smsDefaultCountry;
    setSmsHandoffFailed(false);
    loadPhoneTools().then(
      ({ buildSmsHandoffRequest }) => {
        if (request !== handoffRequest.current) return;
        setSmsHandoffRequest(buildSmsHandoffRequest(recipient, label, body, country));
      },
      () => {
        // Offline with the code never fetched, or a stale build (deployment recovery reloads
        // when online). Say so: the person asked for something and must not be left with nothing.
        if (request === handoffRequest.current) setSmsHandoffFailed(true);
      }
    );
  }

  function sendAsSms(recipient: string, label: string) {
    if (liveDraft.trim().length === 0) return;
    const route = chooseSmsRoute({
      endpoints: input.channelEndpoints,
      online: navigator.onLine !== false,
      hasRecipient: recipient.trim().length > 0 || label.trim().length > 0
    });
    if (route === "integrated") sendIntegrated();
    else if (route === "manual_offer") openSmsHandoff(recipient, label);
  }

  function acceptSmsAppOffer() {
    if (smsAppOffer === null) return;
    openSmsHandoff(smsAppOffer.recipient, smsAppOffer.label);
    setSmsAppOffer(null);
  }

  // Stable: the composer clears the offer when the conversation changes, which also retires a
  // handoff still waiting for phone parsing and its failure dialog.
  const dismissSmsAppOffer = useCallback(() => {
    handoffRequest.current += 1;
    setSmsAppOffer(null);
    setSmsHandoffFailed(false);
  }, []);
  const dismissSmsHandoffFailure = useCallback(() => setSmsHandoffFailed(false), []);

  return {
    acceptSmsAppOffer,
    dismissSmsAppOffer,
    dismissSmsHandoffFailure,
    offerSmsApp: (recipient: SmsRecipient) => setSmsAppOffer(recipient),
    openSmsHandoff,
    sendAsSms,
    setSmsHandoffRequest,
    smsAppOffer,
    smsHandoffFailed,
    smsHandoffRequest
  };
}
