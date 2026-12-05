import { useCallback, useState } from "react";

import type { CountryCode } from "libphonenumber-js";
import type { ChannelEndpointSummary } from "@grogoni/shared-types";

import type { SmsHandoffRequest } from "../messaging/SmsHandoffDialog";
import { buildSmsHandoffRequest } from "../messaging/sms-handoff";
import { chooseSmsRoute } from "../messaging/sms-transport";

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

  function openSmsHandoff(recipient: string, label: string) {
    setSmsHandoffRequest(
      buildSmsHandoffRequest(recipient, label, liveDraft, input.smsDefaultCountry)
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

  // Stable: the composer clears the offer when the conversation changes.
  const dismissSmsAppOffer = useCallback(() => setSmsAppOffer(null), []);

  return {
    acceptSmsAppOffer,
    dismissSmsAppOffer,
    offerSmsApp: (recipient: SmsRecipient) => setSmsAppOffer(recipient),
    openSmsHandoff,
    sendAsSms,
    setSmsHandoffRequest,
    smsAppOffer,
    smsHandoffRequest
  };
}
