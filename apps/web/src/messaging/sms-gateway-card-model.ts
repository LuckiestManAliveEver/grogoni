import type {
  SmsGatewayConnectionState,
  SmsGatewayRecoveryAction,
  SmsGatewayStatusSummary
} from "@grogoni/shared-types";

/**
 * What the "Native companions" card shows for each Android SMS Gateway connection state.
 * Pure so every state and its recovery action is covered by tests without a browser.
 */
export interface SmsGatewayCardView {
  state: SmsGatewayConnectionState | "unavailable";
  tone: "neutral" | "ok" | "attention" | "error";
  title: string;
  detail: string;
  action: { kind: SmsGatewayRecoveryAction | "none"; label: string } | null;
}

export const smsGatewayCardCopy: Record<
  SmsGatewayConnectionState,
  Omit<SmsGatewayCardView, "state">
> = {
  not_connected: {
    tone: "neutral",
    title: "Send SMS from Grogoni",
    detail:
      "Connect an Android phone with Android SMS Gateway. Grogoni hands each SMS to that phone, which sends it from its SIM in the background.",
    action: { kind: "connect", label: "Connect a phone" }
  },
  installation_required: {
    tone: "attention",
    title: "Install Android SMS Gateway",
    detail:
      "Install the free, open-source Android SMS Gateway app on the phone that will send SMS.",
    action: { kind: "install_companion", label: "How to install" }
  },
  permission_required: {
    tone: "attention",
    title: "Allow SMS on the phone",
    detail:
      "Open Android SMS Gateway and allow it to send SMS. Grogoni never asks for root or accessibility access.",
    action: { kind: "grant_permissions", label: "Show me how" }
  },
  pairing: {
    tone: "attention",
    title: "Finish pairing",
    detail:
      "Type the code below into Android SMS Gateway on the phone. The code changes every minute.",
    action: { kind: "enter_pairing_code", label: "Show a new code" }
  },
  connected: {
    tone: "ok",
    title: "SMS phone connected",
    detail: "SMS you send in Grogoni go out from this phone's SIM. Normal carrier SMS rates apply.",
    action: null
  },
  device_offline: {
    tone: "attention",
    title: "SMS phone is offline",
    detail:
      "Messages wait in Grogoni and go out when the phone is back online. Open Android SMS Gateway on the phone and check its internet.",
    action: { kind: "open_companion", label: "Check again" }
  },
  gateway_unavailable: {
    tone: "error",
    title: "SMS service is not reachable",
    detail: "Grogoni cannot reach the SMS gateway right now. Queued messages are kept and retried.",
    action: { kind: "retry_later", label: "Check again" }
  },
  permission_revoked: {
    tone: "error",
    title: "The phone stopped allowing SMS",
    detail: "Android SMS Gateway lost its SMS permission. Allow it again in the phone's settings.",
    action: { kind: "grant_permissions", label: "Show me how" }
  },
  reauthentication_required: {
    tone: "error",
    title: "Reconnect your SMS phone",
    detail: "The gateway no longer accepts this connection. Disconnect and pair the phone again.",
    action: { kind: "reconnect", label: "Reconnect" }
  },
  disconnected: {
    tone: "neutral",
    title: "SMS phone disconnected",
    detail: "No SMS are sent from Grogoni until a phone is connected again.",
    action: { kind: "connect", label: "Connect a phone" }
  }
};

export function smsGatewayCardView(status: SmsGatewayStatusSummary | null): SmsGatewayCardView {
  if (status === null || !status.enabled || status.modes.length === 0) {
    return {
      state: "unavailable",
      tone: "neutral",
      title: "SMS from Grogoni is coming soon",
      detail:
        "Until then, “Send as SMS” opens your phone's own SMS app after you review the message.",
      action: null
    };
  }
  const connection = status.connection;
  const state: SmsGatewayConnectionState = connection?.state ?? "not_connected";
  const copy = smsGatewayCardCopy[state];
  // A connected phone with several SIMs and none marked for the shop needs a choice first.
  if (state === "connected" && connection?.recoveryAction === "choose_sim") {
    return {
      state,
      tone: "attention",
      title: "Choose the shop's SIM",
      detail:
        "This phone has more than one SIM. Mark the one for shop messages; Grogoni will not pick for you.",
      action: { kind: "choose_sim", label: "Choose SIM" }
    };
  }
  return { state, ...copy };
}

/** The cost and privacy notice the owner accepts before connecting. Never claims encryption. */
export const smsGatewayDisclosure = [
  "Each SMS is sent by your phone's SIM and charged by your mobile operator at normal rates.",
  "Carrier SMS is not end-to-end encrypted. Your operator can read it.",
  "Message text passes through the SMS gateway server and is stored encrypted in Grogoni.",
  "Incoming SMS stay on the phone unless you turn on incoming sync; one-time codes and M-PESA messages are never synced."
] as const;

export function lastSeenLabel(lastSeenAt: string | null, now = Date.now()): string {
  if (lastSeenAt === null) return "Never seen";
  const minutes = Math.max(0, Math.round((now - Date.parse(lastSeenAt)) / 60_000));
  if (minutes < 2) return "Online now";
  if (minutes < 60) return `Seen ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `Seen ${hours} h ago` : `Seen ${Math.round(hours / 24)} days ago`;
}
