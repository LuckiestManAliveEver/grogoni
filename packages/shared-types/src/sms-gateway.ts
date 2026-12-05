/**
 * Shared contracts for the native SMS companion (Android SMS Gateway) integration.
 * See docs/messaging/android-sms-gateway/architecture.md.
 */

/** Deployment mode of an upstream Android SMS Gateway connection. Local mode is not offered. */
export type SmsGatewayMode = "private" | "cloud";

/** User-facing connection state of a companion. Each state has one recovery action. */
export type SmsGatewayConnectionState =
  | "not_connected"
  | "installation_required"
  | "permission_required"
  | "pairing"
  | "connected"
  | "device_offline"
  | "gateway_unavailable"
  | "permission_revoked"
  | "reauthentication_required"
  | "disconnected";

/**
 * Evidence-based SMS lifecycle. `accepted_by_gateway` means the gateway stored the request; it is
 * never shown as "sent". `delivered` requires a carrier delivery report. There is no read state.
 */
export type SmsDeliveryState =
  | "pending_local"
  | "queued"
  | "dispatching"
  | "accepted_by_gateway"
  | "sent"
  | "delivered"
  | "failed"
  | "delivery_uncertain"
  | "cancelled"
  | "expired";

export type SmsFailureCode =
  | "SMS_INSUFFICIENT_CREDIT"
  | "SMS_INVALID_RECIPIENT"
  | "SMS_SIM_UNAVAILABLE"
  | "SMS_SIM_SELECTION_REQUIRED"
  | "SMS_PERMISSION_REVOKED"
  | "SMS_DEVICE_OFFLINE"
  | "SMS_NO_SERVICE"
  | "SMS_GATEWAY_AUTH_FAILED"
  | "SMS_GATEWAY_UNAVAILABLE"
  | "SMS_DELIVERY_REPORT_UNSUPPORTED"
  | "SMS_PARTIAL_FAILURE"
  | "SMS_DELIVERY_UNKNOWN"
  | "SMS_RATE_LIMITED"
  | "SMS_EXPIRED"
  | "SMS_CANCELLED"
  | "SMS_SEND_FAILED";

/** What a SIM may be used for. Business SMS never goes out on a `personal` SIM. */
export type SmsSimUsage = "business" | "personal";

export interface SmsGatewaySimSummary {
  /** Upstream 1-based slot number (1–3). Not stable across SIM swaps: revalidated before use. */
  simNumber: number;
  carrierName: string | null;
  /** Last 4 digits only; the full number is never sent to the browser. */
  phoneNumberHint: string | null;
  usage: SmsSimUsage | null;
  available: boolean;
}

export interface SmsGatewayDeviceSummary {
  id: string;
  name: string;
  lastSeenAt: string | null;
  online: boolean;
  preferred: boolean;
  disabled: boolean;
  sims: SmsGatewaySimSummary[];
}

export interface SmsGatewaySyncPreferences {
  outgoingEnabled: boolean;
  /** Off by default. Upstream forwards every incoming SMS; see privacy docs. */
  incomingEnabled: boolean;
  /** E.164 numbers whose replies may enter Grogoni when incoming sync is on. */
  allowedSenders: string[];
  /** Days to keep companion message text. */
  retentionDays: number;
}

export interface SmsGatewayConnectionSummary {
  id: string;
  provider: "android_sms_gateway";
  mode: SmsGatewayMode;
  state: SmsGatewayConnectionState;
  businessId: string | null;
  createdAt: string;
  lastHeartbeatAt: string | null;
  devices: SmsGatewayDeviceSummary[];
  preferences: SmsGatewaySyncPreferences;
  agentDispatchStopped: boolean;
  recoveryAction: SmsGatewayRecoveryAction | null;
}

export type SmsGatewayRecoveryAction =
  | "connect"
  | "install_companion"
  | "grant_permissions"
  | "enter_pairing_code"
  | "open_companion"
  | "retry_later"
  | "reconnect"
  | "choose_sim";

export interface SmsGatewayPairingSummary {
  pairingId: string;
  /** Upstream one-time code to type into the Android SMS Gateway app. */
  code: string;
  /** Gateway server URL the phone must use ("Private server" in the companion). */
  serverUrl: string;
  expiresAt: string;
}

export interface SmsGatewayStatusSummary {
  enabled: boolean;
  modes: SmsGatewayMode[];
  upstream: { app: string; server: string; releaseUrl: string };
  connection: SmsGatewayConnectionSummary | null;
}

export type SmsEncoding = "GSM-7" | "UCS-2";

export interface SmsSegmentEstimate {
  encoding: SmsEncoding;
  /** Septets (GSM-7) or UTF-16 code units (UCS-2). */
  units: number;
  segments: number;
  /** Units left in the last segment before another one starts. */
  remainingInSegment: number;
  /** Characters that forced UCS-2, at most 5, for a compact hint. */
  unicodeCharacters: string[];
}

const gsmBasic =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const gsmExtension = "\f^{}\\[~]|€";
const gsmBasicSet = new Set([...gsmBasic]);
const gsmExtensionSet = new Set([...gsmExtension]);

/**
 * GSM 03.38 / UCS-2 segment estimate. Extension characters take two septets and never straddle a
 * segment boundary; surrogate pairs never straddle a UCS-2 boundary. National language shift
 * tables are not assumed (most Kenyan handsets and carriers do not apply them to MT messages).
 */
export function estimateSmsSegments(text: string): SmsSegmentEstimate {
  const characters = [...text];
  const unicodeCharacters = characters.filter(
    (character) => !gsmBasicSet.has(character) && !gsmExtensionSet.has(character)
  );
  if (unicodeCharacters.length === 0) {
    const weights = characters.map((character) => (gsmExtensionSet.has(character) ? 2 : 1));
    const units = weights.reduce((sum, weight) => sum + weight, 0);
    if (units <= 160) {
      return {
        encoding: "GSM-7",
        units,
        segments: units === 0 ? 0 : 1,
        remainingInSegment: 160 - units,
        unicodeCharacters: []
      };
    }
    const { segments, lastFill } = packSegments(weights, 153);
    return {
      encoding: "GSM-7",
      units,
      segments,
      remainingInSegment: 153 - lastFill,
      unicodeCharacters: []
    };
  }
  const weights = characters.map((character) => character.length);
  const units = weights.reduce((sum, weight) => sum + weight, 0);
  const distinct = [...new Set(unicodeCharacters)].slice(0, 5);
  if (units <= 70) {
    return {
      encoding: "UCS-2",
      units,
      segments: 1,
      remainingInSegment: 70 - units,
      unicodeCharacters: distinct
    };
  }
  const { segments, lastFill } = packSegments(weights, 67);
  return {
    encoding: "UCS-2",
    units,
    segments,
    remainingInSegment: 67 - lastFill,
    unicodeCharacters: distinct
  };
}

function packSegments(weights: number[], capacity: number): { segments: number; lastFill: number } {
  let segments = 1;
  let fill = 0;
  for (const weight of weights) {
    if (fill + weight > capacity) {
      segments += 1;
      fill = 0;
    }
    fill += weight;
  }
  return { segments, lastFill: fill };
}
