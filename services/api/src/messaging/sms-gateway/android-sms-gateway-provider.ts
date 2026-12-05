import {
  AndroidSmsGatewayClient,
  type UpstreamMessageState
} from "./android-sms-gateway-client.js";
import { failureCodeFromReason, fromUpstreamProcessingState } from "./delivery-state.js";
import {
  SmsTransportError,
  type SmsCapabilities,
  type SmsConnectionStatus,
  type SmsDeliveryStatus,
  type SmsDevice,
  type SmsDispatchRequest,
  type SmsDispatchResult,
  type SmsGatewayCredentials,
  type SmsSim,
  type SmsTransportProvider
} from "./types.js";

/** Android SMS Gateway as an `SmsTransportProvider` (Phase 1). */
export class AndroidSmsGatewayProvider implements SmsTransportProvider {
  readonly id = "android_sms_gateway" as const;
  private readonly client: AndroidSmsGatewayClient;

  constructor(
    private readonly credentials: SmsGatewayCredentials,
    fetcher?: typeof fetch
  ) {
    this.client = new AndroidSmsGatewayClient({
      baseUrl: credentials.baseUrl,
      login: credentials.login,
      password: credentials.password,
      ...(fetcher === undefined ? {} : { fetcher })
    });
  }

  get rawClient(): AndroidSmsGatewayClient {
    return this.client;
  }

  getCapabilities(): SmsCapabilities {
    return {
      send: true,
      idempotentSend: true,
      deliveryReports: true,
      incoming: true,
      incomingFilterOnDevice: false,
      multiSim: true,
      multiDevice: true,
      cancellation: true,
      statusQuery: true,
      // Upstream: the signing key "must not be used with Cloud Server".
      signedWebhooks: this.credentials.mode === "private",
      mms: false
    };
  }

  async getConnectionStatus(): Promise<SmsConnectionStatus> {
    try {
      await this.client.listDevices();
      return { reachable: true, authenticated: true, errorCode: null };
    } catch (error) {
      if (error instanceof SmsTransportError && error.code === "SMS_GATEWAY_AUTH_FAILED") {
        return { reachable: true, authenticated: false, errorCode: error.code };
      }
      return { reachable: false, authenticated: false, errorCode: "SMS_GATEWAY_UNAVAILABLE" };
    }
  }

  async listDevices(): Promise<SmsDevice[]> {
    return (await this.client.listDevices()).map((device) => ({
      id: device.id,
      name: device.name,
      lastSeenAt: device.lastSeen,
      disabled: device.state === "Disabled",
      sims: device.simCards
    }));
  }

  async listSimCards(deviceId: string): Promise<SmsSim[]> {
    const device = (await this.listDevices()).find((candidate) => candidate.id === deviceId);
    return device?.sims ?? [];
  }

  async sendMessage(request: SmsDispatchRequest): Promise<SmsDispatchResult> {
    const result = await this.client.sendMessage({
      id: request.messageId,
      textMessage: { text: request.text },
      phoneNumbers: [request.recipient],
      ...(request.simNumber === null ? {} : { simNumber: request.simNumber }),
      ...(request.deviceId === null ? {} : { deviceId: request.deviceId }),
      ttl: request.ttlSeconds,
      withDeliveryReport: request.withDeliveryReport,
      priority: 0
    });
    if (result.status === "duplicate") {
      const status = await this.getMessageStatus(request.messageId);
      return { providerMessageId: request.messageId, state: status.state, duplicate: true };
    }
    return {
      providerMessageId: result.state?.id ?? request.messageId,
      state: result.state === null ? "accepted_by_gateway" : stateOf(result.state),
      duplicate: false
    };
  }

  async getMessageStatus(providerMessageId: string): Promise<SmsDeliveryStatus> {
    const state = await this.client.getMessage(providerMessageId);
    if (state === null) {
      throw new SmsTransportError("permanent", "SMS_SEND_FAILED", "Message not found.", 404);
    }
    const normalized = stateOf(state);
    const error = state.recipients.find((recipient) => recipient.error !== null)?.error ?? null;
    return {
      providerMessageId,
      state: normalized,
      failureCode: normalized === "failed" ? failureCodeFromReason(error) : null,
      deviceId: state.deviceId
    };
  }

  /** Returns null when the provider has no record of the id (it was never accepted). */
  async findMessage(providerMessageId: string): Promise<SmsDeliveryStatus | null> {
    try {
      return await this.getMessageStatus(providerMessageId);
    } catch (error) {
      if (error instanceof SmsTransportError && error.httpStatus === 404) return null;
      throw error;
    }
  }

  async cancelMessage(providerMessageId: string): Promise<"cancelled" | "too_late"> {
    try {
      await this.client.cancelMessage(providerMessageId);
      return "cancelled";
    } catch (error) {
      if (error instanceof SmsTransportError && error.httpStatus !== null) return "too_late";
      throw error;
    }
  }

  async disconnectDevice(deviceId: string): Promise<void> {
    await this.client.deleteDevice(deviceId);
  }
}

/** One recipient per Grogoni message; a multi-recipient partial failure is reported as such. */
function stateOf(state: UpstreamMessageState) {
  const recipientStates = state.recipients.map((recipient) => recipient.state);
  if (recipientStates.length > 1 && recipientStates.includes("Failed")) return "failed" as const;
  return fromUpstreamProcessingState(recipientStates[0] ?? state.state);
}
