import type {
  ConversationMessageDeliveryStatus,
  SmsDeliveryState,
  SmsFailureCode
} from "@grogoni/shared-types";

/**
 * Evidence-based SMS lifecycle (Phase 10). Transitions only move forward, so a delayed or
 * duplicated provider event can never pull a delivered message back to "sent" or "queued".
 */
const rank: Record<SmsDeliveryState, number> = {
  pending_local: 0,
  queued: 1,
  dispatching: 2,
  delivery_uncertain: 3,
  accepted_by_gateway: 4,
  sent: 5,
  delivered: 6,
  failed: 6,
  cancelled: 6,
  expired: 6
};

export const terminalSmsStates: ReadonlySet<SmsDeliveryState> = new Set([
  "delivered",
  "failed",
  "cancelled",
  "expired"
]);

/**
 * Applies `next` only when it is real progress. Terminal states are final, with one exception
 * backed by evidence: a carrier delivery report after a `failed` that came from a timeout-style
 * reason cannot happen upstream, so we do not special-case it. `delivery_uncertain` may be
 * resolved by any confirmed state.
 */
export function advanceSmsState(
  current: SmsDeliveryState,
  next: SmsDeliveryState
): SmsDeliveryState {
  if (current === next) return current;
  if (terminalSmsStates.has(current)) return current;
  if (current === "delivery_uncertain") {
    return next === "queued" || next === "dispatching" || next === "pending_local" ? current : next;
  }
  return rank[next] > rank[current] ? next : current;
}

/** Upstream `ProcessingState` (server v1.54.0 / app v1.79.5) to the Grogoni lifecycle. */
export function fromUpstreamProcessingState(state: string): SmsDeliveryState {
  switch (state) {
    case "Pending":
      return "accepted_by_gateway";
    case "Processed":
      // "Processed (received by device)": the phone has it but has not reported a send.
      return "accepted_by_gateway";
    case "Sent":
      return "sent";
    case "Delivered":
      return "delivered";
    case "Failed":
      return "failed";
    case "Cancelling":
      return "accepted_by_gateway";
    case "Cancelled":
      return "cancelled";
    default:
      return "delivery_uncertain";
  }
}

/** Free-text upstream failure reasons (Android SmsManager result codes surfaced as strings). */
export function failureCodeFromReason(reason: string | null | undefined): SmsFailureCode {
  const value = (reason ?? "").toLowerCase();
  if (value === "") return "SMS_SEND_FAILED";
  if (/no.?service|radio.?off|airplane|out of service|no_service/u.test(value))
    return "SMS_NO_SERVICE";
  if (/credit|balance|insufficient|airtime|funds/u.test(value)) return "SMS_INSUFFICIENT_CREDIT";
  if (/invalid.*(number|address|destination|recipient)|null.?pdu|bad.?number/u.test(value))
    return "SMS_INVALID_RECIPIENT";
  if (/sim|subscription|slot/u.test(value)) return "SMS_SIM_UNAVAILABLE";
  if (/permission|denied|not allowed|security/u.test(value)) return "SMS_PERMISSION_REVOKED";
  if (/ttl|expired|valid.?until/u.test(value)) return "SMS_EXPIRED";
  if (/limit|rate|too many/u.test(value)) return "SMS_RATE_LIMITED";
  return "SMS_SEND_FAILED";
}

/** Canonical conversation-message status for a lifecycle state (no read receipts for SMS). */
export function canonicalMessageStatus(state: SmsDeliveryState): ConversationMessageDeliveryStatus {
  switch (state) {
    case "pending_local":
    case "queued":
      return "queued";
    case "dispatching":
    case "accepted_by_gateway":
      return "sending";
    case "sent":
      return "sent";
    case "delivered":
      return "delivered";
    case "delivery_uncertain":
      return "pending";
    case "failed":
    case "cancelled":
    case "expired":
      return "failed";
  }
}

export interface SmsFailureExplanation {
  message: string;
  action: string;
}

/** Understandable error text and a recovery action for each failure (Phase 10). */
export function explainSmsFailure(code: SmsFailureCode | string | null): SmsFailureExplanation {
  switch (code) {
    case "SMS_INSUFFICIENT_CREDIT":
      return { message: "The SIM has no airtime or SMS bundle.", action: "Top up, then retry." };
    case "SMS_INVALID_RECIPIENT":
      return { message: "The carrier rejected this number.", action: "Check the number." };
    case "SMS_SIM_UNAVAILABLE":
    case "SMS_SIM_SELECTION_REQUIRED":
      return { message: "The chosen SIM is not available.", action: "Choose a SIM." };
    case "SMS_PERMISSION_REVOKED":
      return {
        message: "SMS permission was turned off on the phone.",
        action: "Allow SMS in Android SMS Gateway."
      };
    case "SMS_DEVICE_OFFLINE":
      return {
        message: "The SMS phone is offline. The message waits in the queue.",
        action: "Open Android SMS Gateway or connect the phone to data."
      };
    case "SMS_NO_SERVICE":
      return {
        message: "The phone had no cellular coverage.",
        action: "Retry when it has signal."
      };
    case "SMS_GATEWAY_AUTH_FAILED":
      return {
        message: "The SMS companion needs to reconnect.",
        action: "Reconnect the companion."
      };
    case "SMS_GATEWAY_UNAVAILABLE":
      return { message: "The SMS gateway is unreachable.", action: "Try again shortly." };
    case "SMS_DELIVERY_UNKNOWN":
      return {
        message: "We could not confirm whether this SMS left the phone.",
        action: "Check with the recipient before sending again."
      };
    case "SMS_PARTIAL_FAILURE":
      return { message: "Part of this long SMS failed.", action: "Check with the recipient." };
    case "SMS_RATE_LIMITED":
      return { message: "SMS sending limit reached.", action: "Wait, or raise the limit." };
    case "SMS_EXPIRED":
      return { message: "The phone did not send this SMS in time.", action: "Send it again." };
    case "SMS_CANCELLED":
      return { message: "Sending was cancelled.", action: "Send it again if needed." };
    default:
      return { message: "The SMS could not be sent.", action: "Retry." };
  }
}
