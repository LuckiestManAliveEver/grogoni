import type {
  SmsDeliveryState,
  SmsGatewayConnectionState,
  SmsGatewayMode,
  SmsSimUsage
} from "@grogoni/shared-types";

/** Persisted shapes (migration 147_sms_gateway_companion.sql). Secrets live only in envelopes. */
export interface SmsGatewayConnectionRecord {
  id: string;
  accountId: string;
  /** Shop the connection sends for; null for a personal connection. */
  businessId: string | null;
  provider: "android_sms_gateway";
  mode: SmsGatewayMode;
  /** Third-party API base URL (validated by url-guard). */
  baseUrl: string;
  /** Mobile API base URL used only for pairing codes (private mode). */
  mobileBaseUrl: string | null;
  /** AES-256-GCM envelope of SmsGatewaySecretBundle. */
  credentialEnvelope: string;
  credentialVersion: number;
  credentialRotatedAt: string;
  /** sha256(webhook path token), for constant-time lookup without storing the token in clear. */
  webhookTokenHash: string;
  state: SmsGatewayConnectionState;
  lastHeartbeatAt: string | null;
  lastErrorCode: string | null;
  outgoingEnabled: boolean;
  incomingEnabled: boolean;
  allowedSenders: string[];
  /** Recipients who replied STOP; agents may not message them again. */
  optedOutRecipients: string[];
  retentionDays: number;
  limits: SmsUsageLimits;
  agentDispatchStoppedAt: string | null;
  suspendedAt: string | null;
  /**
   * Set when an account or shop purge could not yet release this connection at the gateway. The
   * connection is then suspended with a rotated webhook token, and kept (credentials included) so
   * the next purge can retry the upstream cleanup until it succeeds or the give-up window passes.
   */
  erasurePendingSince?: string | null;
  /** Set on revoke when the gateway cleanup did not complete; reported by a later purge. */
  upstreamReleasePending?: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
}

export interface SmsGatewaySecretBundle {
  login: string;
  password: string;
  webhookToken: string;
  /** HMAC key the phone signs webhooks with (private mode only). */
  signingKey: string | null;
}

export interface SmsUsageLimits {
  perHour: number;
  perDay: number;
  perRecipientPerHour: number;
  maxSegmentsPerMessage: number;
}

export const defaultSmsUsageLimits: SmsUsageLimits = {
  perHour: 60,
  perDay: 300,
  perRecipientPerHour: 10,
  maxSegmentsPerMessage: 6
};

export interface SmsGatewaySimRecord {
  simNumber: number;
  carrierName: string | null;
  phoneNumberHint: string | null;
  /** sha256 of ICCID when reported; detects a SIM swap behind the same slot number. */
  iccidHash: string | null;
  usage: SmsSimUsage | null;
  available: boolean;
}

export interface SmsGatewayDeviceRecord {
  id: string;
  connectionId: string;
  upstreamDeviceId: string;
  name: string;
  lastSeenAt: string | null;
  preferred: boolean;
  disabled: boolean;
  sims: SmsGatewaySimRecord[];
  createdAt: string;
  updatedAt: string;
}

export type SmsPairingStatus = "pending" | "completed" | "expired" | "cancelled";

export interface SmsPairingSessionRecord {
  id: string;
  connectionId: string;
  accountId: string;
  /** Hash of the Grogoni pairing token held by the browser that started pairing. */
  pairingTokenHash: string;
  status: SmsPairingStatus;
  knownDeviceIds: string[];
  expiresAt: string;
  createdAt: string;
  completedAt: string | null;
}

export type SmsDispatchOrigin = "user" | "agent";

export interface SmsDispatchTimings {
  /** Canonical message created (backend queue acceptance). */
  acceptedAt: string;
  claimedAt: string | null;
  gatewayRequestStartedAt: string | null;
  gatewayRespondedAt: string | null;
  sentEventAt: string | null;
  deliveredEventAt: string | null;
}

export interface SmsDispatchOutboxRecord {
  /** Also the upstream message id (≤36 chars), so a resend can never duplicate. */
  id: string;
  connectionId: string;
  accountId: string;
  businessId: string | null;
  conversationId: string;
  /** Canonical conversation message id. */
  messageId: string;
  origin: SmsDispatchOrigin;
  agentGrantId: string | null;
  idempotencyKey: string;
  recipient: string;
  /** AES-256-GCM envelope of the text. Cleared after retention. */
  payloadEnvelope: string | null;
  segments: number;
  deviceId: string | null;
  simNumber: number | null;
  /** Expected SIM ICCID hash at enqueue time; a mismatch pauses the message. */
  simIccidHash: string | null;
  providerMessageId: string | null;
  state: SmsDeliveryState;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  claimedBy: string | null;
  claimedUntil: string | null;
  lastErrorCode: string | null;
  deadLetteredAt: string | null;
  timings: SmsDispatchTimings;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface SmsDeliveryEventRecord {
  /** `${connectionId}:${upstreamEventId}`: the dedup key. */
  id: string;
  connectionId: string;
  outboxId: string | null;
  kind: string;
  state: SmsDeliveryState | null;
  occurredAt: string;
  receivedAt: string;
}

export type SmsMessageCategory =
  | "order_confirmation"
  | "supplier_communication"
  | "delivery_notification"
  | "invoice_reminder"
  | "stock_availability"
  | "customer_follow_up";

export const smsMessageCategories: readonly SmsMessageCategory[] = [
  "order_confirmation",
  "supplier_communication",
  "delivery_notification",
  "invoice_reminder",
  "stock_availability",
  "customer_follow_up"
];

export interface SmsAgentGrantRecord {
  id: string;
  accountId: string;
  businessId: string;
  connectionId: string;
  /** Agent the grant is for (shop agent id or "grogoni-daemon"). */
  agentId: string;
  categories: SmsMessageCategory[];
  /** E.164 recipients; empty = only recipients of the listed conversations. */
  contacts: string[];
  conversationIds: string[];
  simNumbers: number[];
  maxPerHour: number;
  maxPerDay: number;
  maxSegmentsPerMessage: number;
  /** Proxy for spending when carrier prices are unknown. */
  maxSegmentsPerDay: number;
  /** Optional, owner-entered estimate per segment in KES; never invented by Grogoni. */
  estimatedCostPerSegmentKes: number | null;
  maxEstimatedSpendPerDayKes: number | null;
  canReadConversations: boolean;
  expiresAt: string;
  revokedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SmsAuditRecord {
  id: string;
  accountId: string;
  businessId: string | null;
  connectionId: string | null;
  actor: string;
  action: string;
  detail: Record<string, string | number | boolean | null>;
  occurredAt: string;
}
