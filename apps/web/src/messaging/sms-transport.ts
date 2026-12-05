import {
  estimateSmsSegments,
  type ChannelEndpointSummary,
  type SmsDeliveryState
} from "@grogoni/shared-types";

/**
 * SMS routing policy for the composer (docs/messaging/android-sms-gateway/architecture.md).
 *
 * - "integrated": the shop's native_sms channel can send (Android SMS Gateway companion or the
 *   Grogoni Android app). The message goes through Grogoni's backend and the phone sends it in
 *   the background; the user never leaves Grogoni.
 * - "manual_offer": no integrated route right now. Grogoni OFFERS the phone's SMS app; it never
 *   opens it on its own. Opening a composer is not a sent SMS, so the draft is kept.
 * - "unavailable": nothing can send an SMS from here.
 *
 * Never a silent switch: an integrated route that is down does not turn into the external app.
 */
export type SmsRoute = "integrated" | "manual_offer" | "unavailable";

export function nativeSmsEndpoint(
  endpoints: readonly ChannelEndpointSummary[]
): ChannelEndpointSummary | undefined {
  return endpoints.find((endpoint) => endpoint.provider === "native_sms");
}

/** True when the backend will accept a native_sms send (it may queue while the phone is offline). */
export function integratedSmsAvailable(endpoints: readonly ChannelEndpointSummary[]): boolean {
  const endpoint = nativeSmsEndpoint(endpoints);
  if (endpoint === undefined || !endpoint.configured || !endpoint.authorized) return false;
  const canSend =
    endpoint.capabilities.includes("CAN_INITIATE") || endpoint.capabilities.includes("CAN_REPLY");
  return canSend && (endpoint.status === "available" || endpoint.status === "offline");
}

export function chooseSmsRoute(input: {
  endpoints: readonly ChannelEndpointSummary[];
  online: boolean;
  hasRecipient: boolean;
  manualFallbackEnabled?: boolean;
}): SmsRoute {
  if (!input.hasRecipient) return "unavailable";
  // Integrated sending needs Grogoni's backend; offline, the phone's SMS app is only offered.
  if (input.online && integratedSmsAvailable(input.endpoints)) return "integrated";
  return input.manualFallbackEnabled === false ? "unavailable" : "manual_offer";
}

/** Short, honest label for the SMS lifecycle. There are no read receipts for SMS. */
export function smsDeliveryLabel(state: SmsDeliveryState | undefined): string | null {
  switch (state) {
    case undefined:
      return null;
    case "pending_local":
      return "Waiting for connection";
    case "queued":
      return "Queued for your SMS phone";
    case "dispatching":
      return "Sending to your SMS phone";
    case "accepted_by_gateway":
      return "Phone has it";
    case "sent":
      return "Sent by phone";
    case "delivered":
      return "Delivered";
    case "failed":
      return "Not sent";
    case "delivery_uncertain":
      return "May not have sent";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
  }
}

/** Compact composer hint, e.g. "2 SMS" or "1 SMS · special characters (🙏)". */
export function smsSegmentHint(text: string): string | null {
  if (text.trim().length === 0) return null;
  const estimate = estimateSmsSegments(text);
  const count = `${estimate.segments} SMS`;
  if (estimate.encoding === "GSM-7") return count;
  const sample = estimate.unicodeCharacters.slice(0, 3).join(" ");
  return `${count} · special characters${sample === "" ? "" : ` (${sample})`} shorten each SMS`;
}

/** Status line after the API accepted a channel message. Queued is never called delivered. */
export function sentMessageStatusText(
  message: {
    provider?: string | null | undefined;
    status?: string | undefined;
    smsTransport?: unknown;
  },
  preferredProvider: string | null | undefined
): string {
  const provider = message.provider ?? preferredProvider ?? "connected channel";
  if (message.provider === "native_sms" && message.smsTransport != null)
    return "SMS queued — your SMS phone sends it in the background.";
  if (message.provider === "native_sms" && message.status === "queued")
    return "SMS queued — waiting for the linked Android device to send it.";
  if (message.status === "queued")
    return `Message queued with ${provider}. Delivery is not confirmed yet.`;
  return `Sent via ${provider}.`;
}
