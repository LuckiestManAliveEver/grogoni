import type { SmsDeliveryState, SmsFailureCode, SmsGatewayMode } from "@grogoni/shared-types";

/**
 * Provider-neutral native SMS transport (Phase 1). Android SMS Gateway is the first
 * implementation; anything a provider cannot do is reported in `SmsCapabilities`, never simulated.
 */
export interface SmsTransportProvider {
  readonly id: "android_sms_gateway";
  getCapabilities(): SmsCapabilities;
  getConnectionStatus(): Promise<SmsConnectionStatus>;
  listDevices(): Promise<SmsDevice[]>;
  listSimCards(deviceId: string): Promise<SmsSim[]>;
  sendMessage(request: SmsDispatchRequest): Promise<SmsDispatchResult>;
  getMessageStatus(providerMessageId: string): Promise<SmsDeliveryStatus>;
  cancelMessage(providerMessageId: string): Promise<"cancelled" | "too_late">;
  disconnectDevice(deviceId: string): Promise<void>;
}

export interface SmsCapabilities {
  send: boolean;
  /** Provider rejects a repeated client message id (true idempotency). */
  idempotentSend: boolean;
  deliveryReports: boolean;
  /** Incoming SMS can reach Grogoni (only through the unfiltered `sms:received` webhook). */
  incoming: boolean;
  /** The phone can filter incoming SMS by sender before transmitting. Upstream: false. */
  incomingFilterOnDevice: boolean;
  multiSim: boolean;
  multiDevice: boolean;
  cancellation: boolean;
  statusQuery: boolean;
  /** Webhook bodies are HMAC-signed by the phone (private mode only upstream). */
  signedWebhooks: boolean;
  mms: false;
}

export interface SmsConnectionStatus {
  reachable: boolean;
  authenticated: boolean;
  errorCode: SmsFailureCode | null;
}

export interface SmsSim {
  simNumber: number;
  carrierName: string | null;
  phoneNumber: string | null;
  iccid: string | null;
}

export interface SmsDevice {
  id: string;
  name: string;
  lastSeenAt: string | null;
  disabled: boolean;
  sims: SmsSim[];
}

export interface SmsDispatchRequest {
  /** Grogoni outbox id; sent as the upstream message id, so a retry cannot duplicate. */
  messageId: string;
  recipient: string;
  text: string;
  deviceId: string | null;
  simNumber: number | null;
  ttlSeconds: number;
  withDeliveryReport: boolean;
}

export interface SmsDispatchResult {
  providerMessageId: string;
  state: SmsDeliveryState;
  /** The provider already had a message with this id (a retry after an uncertain attempt). */
  duplicate: boolean;
}

export interface SmsDeliveryStatus {
  providerMessageId: string;
  state: SmsDeliveryState;
  failureCode: SmsFailureCode | null;
  deviceId: string | null;
}

export type SmsTransportErrorKind =
  /** Definitely not accepted; safe to retry later. */
  | "retryable"
  /** Definitely not accepted; retrying will not help. */
  | "permanent"
  /** May or may not have been accepted (timeout, connection reset after write). */
  | "uncertain";

export class SmsTransportError extends Error {
  constructor(
    readonly kind: SmsTransportErrorKind,
    readonly code: SmsFailureCode,
    message: string,
    readonly httpStatus: number | null = null
  ) {
    super(message);
    this.name = "SmsTransportError";
  }
}

export interface SmsGatewayCredentials {
  mode: SmsGatewayMode;
  baseUrl: string;
  login: string;
  password: string;
}
