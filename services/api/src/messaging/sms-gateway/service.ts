import { randomUUID } from "node:crypto";
import {
  estimateSmsSegments,
  normalizeInternationalPhoneInput,
  normalizePhoneInput,
  type SmsDeliveryState,
  type SmsFailureCode,
  type SmsGatewayConnectionState,
  type SmsGatewayConnectionSummary,
  type SmsGatewayDeviceSummary,
  type SmsGatewayMode,
  type SmsGatewayPairingSummary,
  type SmsGatewayRecoveryAction,
  type SmsGatewayStatusSummary,
  type SmsSimUsage
} from "@grogoni/shared-types";
import { Cp2Error } from "../../cp2/cp2-error.js";
import { ChannelGatewayError } from "../channel-errors.js";
import { AndroidSmsGatewayClient } from "./android-sms-gateway-client.js";
import { AndroidSmsGatewayProvider } from "./android-sms-gateway-provider.js";
import {
  agentGrantCeilings,
  authorizeAgentSms,
  type AgentSmsDecision,
  type AgentSmsRequest
} from "./agent-authorization.js";
import type { SmsGatewayConfig } from "./config.js";
import {
  advanceSmsState,
  canonicalMessageStatus,
  failureCodeFromReason,
  terminalSmsStates
} from "./delivery-state.js";
import { SmsLatencyRecorder } from "./latency.js";
import { shouldDeadLetter, smsOutboxPolicy, smsRetryDelayMs } from "./outbox-policy.js";
import {
  defaultSmsUsageLimits,
  smsMessageCategories,
  type SmsAgentGrantRecord,
  type SmsDispatchOutboxRecord,
  type SmsGatewayConnectionRecord,
  type SmsGatewayDeviceRecord,
  type SmsGatewaySecretBundle,
  type SmsMessageCategory,
  type SmsPairingSessionRecord
} from "./records.js";
import type { SmsErasureCounts, SmsErasureScope, SmsGatewayRepository } from "./repository.js";
import { classifySensitiveSms } from "./sensitive-sms.js";
import { SmsTransportError } from "./types.js";
import { assertSafeGatewayUrl, GatewayUrlError, type HostResolver } from "./url-guard.js";
import { SmsGatewayVault, randomToken, sha256 } from "./vault.js";
import {
  parseSmsWebhook,
  SmsWebhookError,
  verifySmsWebhookSignature,
  type SmsWebhookEvent
} from "./webhook.js";
import { androidSmsGatewayUpstream } from "./upstream-versions.js";

/** The canonical conversation side, implemented by the messaging domain store. */
export interface SmsCanonicalSink {
  accountForBusiness(businessId: string): string | null;
  applyDeliveryState(input: {
    messageId: string;
    state: SmsDeliveryState;
    failureCode: SmsFailureCode | null;
    providerMessageId: string | null;
    occurredAt: Date;
  }): void;
  ingestInbound(input: {
    accountId: string;
    businessId: string;
    connectionId: string;
    sender: string;
    text: string;
    externalMessageId: string;
    occurredAt: string;
    now: Date;
  }): { conversationId: string; messageId: string | null } | null;
}

/**
 * Rows erased. `upstreamAbandoned`: connections erased although Grogoni's webhooks may remain at
 * the gateway (credentials rejected there, or the give-up window passed). `pendingConnections`:
 * connections kept, frozen, for the next purge to retry their upstream cleanup.
 */
export interface SmsErasureResult extends SmsErasureCounts {
  upstreamAbandoned: number;
  pendingConnections: number;
}

export type SmsUpstreamRelease =
  { outcome: "released" } | { outcome: "retry" | "abandon"; reason: string };

/** Total time one erasure may spend calling gateways; the rest waits for the next purge. */
export const smsUpstreamReleaseBudgetMs = 20_000;
/** Per gateway call during cleanup (sends use the client's 10 s default). */
export const smsUpstreamCallTimeoutMs = 5_000;
/** Per gateway call for a connection whose cleanup already failed in an earlier run. */
export const smsUpstreamRetryCallTimeoutMs = 1_500;
/** After this long pending, retries use the full call timeout again. */
export const smsErasureFullTimeoutAfterMs = 3 * 24 * 60 * 60_000;
/** How long purges retry an unreachable gateway before erasing locally anyway. */
export const smsErasureGiveUpMs = 7 * 24 * 60 * 60_000;

/** Receipt id of the SMS companion in account deletion proofs. Reserved for the built-in. */
export const smsCompanionDeletionProcessorId = "grogoni_sms_gateway";

/** An account's SMS data cannot be erased yet; the deletion request stays open and retries. */
export class SmsErasurePendingError extends Error {
  constructor(readonly result: SmsErasureResult) {
    super(
      `SMS gateway cleanup is pending for ${result.pendingConnections} connection(s); retrying on the next purge.`
    );
    this.name = "SmsErasurePendingError";
  }
}

export function emptySmsErasure(): SmsErasureResult {
  return {
    connections: 0,
    dispatches: 0,
    grants: 0,
    auditEvents: 0,
    upstreamAbandoned: 0,
    pendingConnections: 0
  };
}

/** Deletion-proof reference: row counts only, never a phone number or message. */
export function smsErasureReference(result: SmsErasureResult): string {
  return [
    `connections=${result.connections}`,
    `dispatches=${result.dispatches}`,
    `grants=${result.grants}`,
    `audit=${result.auditEvents}`,
    `upstream_abandoned=${result.upstreamAbandoned}`
  ].join(";");
}

export interface SmsActor {
  accountId: string;
  userId: string;
}

export interface SmsEnqueueRequest {
  accountId: string;
  businessId: string | null;
  conversationId: string;
  messageId: string;
  idempotencyKey: string;
  recipient: string;
  text: string;
  simNumber?: number | null;
  deviceId?: string | null;
}

export interface SmsGatewayServiceDeps {
  config: SmsGatewayConfig;
  repository: SmsGatewayRepository;
  sink?: SmsCanonicalSink;
  fetcher?: typeof fetch;
  resolveHost?: HostResolver;
  production?: boolean;
  workerId?: string;
}

const deviceOnlineWindowMs = 30 * 60_000;
const deviceRefreshMs = 5 * 60_000;
const pairingLifetimeMs = 10 * 60_000;
const parkedAt = "9999-12-31T00:00:00.000Z";
const webhookEventsPerMinute = 120;
const optOutPattern = /^\s*(stop|unsubscribe|end|cancel|acha|simama)\s*[.!]?\s*$/iu;

export class SmsGatewayService {
  readonly latency = new SmsLatencyRecorder();
  private readonly cache = new Map<string, SmsGatewayConnectionRecord>();
  private readonly devicesCache = new Map<
    string,
    { at: number; devices: SmsGatewayDeviceRecord[] }
  >();
  private readonly webhookWindow = new Map<string, { startedAt: number; count: number }>();
  private vaultInstance: SmsGatewayVault | null = null;
  private sink: SmsCanonicalSink | undefined;
  private readonly workerId: string;
  private dispatching = false;

  constructor(private readonly deps: SmsGatewayServiceDeps) {
    this.sink = deps.sink;
    this.workerId = deps.workerId ?? `sms-worker-${randomUUID().slice(0, 8)}`;
  }

  get config(): SmsGatewayConfig {
    return this.deps.config;
  }

  attachSink(sink: SmsCanonicalSink): void {
    this.sink = sink;
  }

  private get vault(): SmsGatewayVault {
    if (this.vaultInstance === null) {
      try {
        this.vaultInstance = new SmsGatewayVault(
          this.deps.config.credentialKey,
          this.deps.production ?? process.env.NODE_ENV === "production"
        );
      } catch {
        throw new Cp2Error(
          503,
          "sms_gateway_storage_unconfigured",
          "SMS gateway is not configured."
        );
      }
    }
    return this.vaultInstance;
  }

  /** Loads active connections into the readiness cache. Call at startup and periodically. */
  async refresh(): Promise<void> {
    const active = await this.deps.repository.listActiveConnections();
    this.cache.clear();
    for (const connection of active) {
      this.cache.set(connection.accountId, connection);
      this.devicesCache.set(connection.id, {
        at: 0,
        devices: await this.deps.repository.listDevices(connection.id)
      });
    }
  }

  /**
   * Loads the readiness cache for these accounts only, straight from the repository. The Edge
   * runtime builds one service per request and calls this with the shop owners in the request's
   * scope, so readiness is never stale across isolates. Does nothing while the companion is off.
   */
  async refreshAccounts(accountIds: Iterable<string>): Promise<void> {
    if (!this.deps.config.enabled) return;
    for (const accountId of new Set(accountIds)) {
      const connection = await this.deps.repository.findActiveConnection(accountId);
      if (connection === null) {
        this.cache.delete(accountId);
        continue;
      }
      this.cache.set(accountId, connection);
      this.devicesCache.set(connection.id, {
        at: 0,
        devices: await this.deps.repository.listDevices(connection.id)
      });
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Readiness for the native_sms channel adapter (synchronous, cache-backed).
  // ---------------------------------------------------------------------------------------------

  readinessForBusiness(
    businessId: string | undefined,
    now = new Date()
  ): {
    present: boolean;
    status: "available" | "offline" | "setup_required" | "unavailable" | "error";
    errorCode: "SMS_SETUP_REQUIRED" | "SMS_DEVICE_UNAVAILABLE" | "PROVIDER_AUTH_EXPIRED" | null;
    requirement: string | null;
    deviceId: string | null;
  } {
    const none = {
      present: false,
      status: "unavailable" as const,
      errorCode: null,
      requirement: null,
      deviceId: null
    };
    if (!this.deps.config.enabled || !this.deps.config.backgroundDispatchEnabled) return none;
    if (businessId === undefined || this.sink === undefined) return none;
    const accountId = this.sink.accountForBusiness(businessId);
    const connection = accountId === null ? undefined : this.cache.get(accountId);
    if (connection === undefined || connection.revokedAt !== null) return none;
    if (connection.businessId !== null && connection.businessId !== businessId) return none;
    const preferred = this.preferredDevice(connection);
    const state = this.effectiveState(connection, now);
    const base = { present: true, deviceId: preferred?.upstreamDeviceId ?? null };
    if (!connection.outgoingEnabled || connection.suspendedAt !== null) {
      return {
        ...base,
        status: "unavailable",
        errorCode: "SMS_DEVICE_UNAVAILABLE",
        requirement: "Outgoing SMS is turned off for this companion."
      };
    }
    switch (state) {
      case "connected":
        return { ...base, status: "available", errorCode: null, requirement: null };
      case "device_offline":
      case "gateway_unavailable":
        // Durable queue: messages wait for the phone instead of failing.
        return {
          ...base,
          status: "offline",
          errorCode: null,
          requirement: "The SMS phone is offline; messages are queued."
        };
      case "reauthentication_required":
        return {
          ...base,
          status: "setup_required",
          errorCode: "PROVIDER_AUTH_EXPIRED",
          requirement: "Reconnect Android SMS Gateway."
        };
      default:
        return {
          ...base,
          status: "setup_required",
          errorCode: "SMS_SETUP_REQUIRED",
          requirement: "Finish connecting Android SMS Gateway."
        };
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Status and onboarding (Phases 3–4).
  // ---------------------------------------------------------------------------------------------

  async status(actor: SmsActor, now = new Date()): Promise<SmsGatewayStatusSummary> {
    const modes: SmsGatewayMode[] = [];
    if (this.deps.config.privateModeEnabled && this.deps.config.privateBaseUrl !== null)
      modes.push("private");
    if (this.deps.config.cloudModeEnabled) modes.push("cloud");
    const connection = await this.deps.repository.findActiveConnection(actor.accountId);
    if (connection !== null && connection.state !== "pairing") {
      await this.refreshDevicesQuietly(connection, now);
    }
    const fresh =
      connection === null ? null : await this.deps.repository.getConnection(connection.id);
    return {
      enabled: this.deps.config.enabled,
      modes,
      upstream: {
        app: androidSmsGatewayUpstream.app.version,
        server: androidSmsGatewayUpstream.server.version,
        releaseUrl: androidSmsGatewayUpstream.app.releaseUrl
      },
      connection: fresh === null ? null : await this.summarize(fresh, now)
    };
  }

  async startConnection(
    actor: SmsActor,
    input: {
      mode: SmsGatewayMode;
      businessId: string;
      cloudCredentials?: { login: string; password: string };
      disclosureAccepted: boolean;
    },
    now = new Date()
  ): Promise<{
    connection: SmsGatewayConnectionSummary;
    pairing: SmsGatewayPairingSummary | null;
    pairingToken: string | null;
  }> {
    if (!this.deps.config.enabled) {
      throw new Cp2Error(503, "sms_gateway_disabled", "Android SMS Gateway is not available yet.");
    }
    if (!input.disclosureAccepted) {
      throw new Cp2Error(
        400,
        "sms_gateway_disclosure_required",
        "Review the SMS cost and privacy notice first."
      );
    }
    if (this.sink?.accountForBusiness(input.businessId) !== actor.accountId) {
      throw new Cp2Error(403, "permission_denied", "Only the shop owner can connect an SMS phone.");
    }
    const existing = await this.deps.repository.findActiveConnection(actor.accountId);
    if (existing !== null) {
      if (existing.state === "pairing") await this.revoke(existing, actor, "replaced", now);
      else
        throw new Cp2Error(
          409,
          "sms_gateway_already_connected",
          "Disconnect the current SMS phone first."
        );
    }
    if (input.mode === "private") return this.startPrivateConnection(actor, input.businessId, now);
    return this.startCloudConnection(actor, input.businessId, input.cloudCredentials, now);
  }

  private async startPrivateConnection(actor: SmsActor, businessId: string, now: Date) {
    const config = this.deps.config;
    if (
      !config.privateModeEnabled ||
      config.privateBaseUrl === null ||
      config.privateServerUrl === null ||
      config.privateRegistrationToken === null
    ) {
      throw new Cp2Error(
        503,
        "sms_gateway_private_unavailable",
        "The private SMS gateway is not deployed yet."
      );
    }
    const baseUrl = await this.safeUrl(config.privateBaseUrl, true);
    const mobileBaseUrl = `${config.privateServerUrl.replace(/\/+$/u, "")}/mobile/v1`;
    await this.safeUrl(mobileBaseUrl, true);
    let provisioned: { login: string; password: string; deviceId: string };
    try {
      provisioned = await AndroidSmsGatewayClient.provisionUser({
        mobileBaseUrl,
        registrationToken: config.privateRegistrationToken,
        ...(this.deps.fetcher === undefined ? {} : { fetcher: this.deps.fetcher })
      });
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
    const client = this.clientFor({
      baseUrl,
      login: provisioned.login,
      password: provisioned.password
    });
    // The provisioning call registers a placeholder device; it never sends anything. Remove it.
    await client.deleteDevice(provisioned.deviceId).catch(() => undefined);
    const bundle: SmsGatewaySecretBundle = {
      login: provisioned.login,
      password: provisioned.password,
      webhookToken: randomToken(),
      signingKey: randomToken()
    };
    const connection = this.newConnection(
      actor,
      businessId,
      "private",
      baseUrl,
      mobileBaseUrl,
      bundle,
      "pairing",
      now
    );
    await this.deps.repository.insertConnection(connection);
    const { pairing, pairingToken } = await this.createPairing(
      connection,
      client,
      mobileBaseUrl,
      [],
      now
    );
    await this.audit(connection, actor.userId, "connection.started", { mode: "private" }, now);
    this.cache.set(actor.accountId, connection);
    return { connection: await this.summarize(connection, now), pairing, pairingToken };
  }

  private async startCloudConnection(
    actor: SmsActor,
    businessId: string,
    credentials: { login: string; password: string } | undefined,
    now: Date
  ) {
    if (!this.deps.config.cloudModeEnabled) {
      throw new Cp2Error(403, "sms_gateway_cloud_disabled", "Cloud mode is not offered.");
    }
    if (
      credentials === undefined ||
      !/^[\w.-]{3,64}$/u.test(credentials.login) ||
      credentials.password.length < 6 ||
      credentials.password.length > 128
    ) {
      throw new Cp2Error(
        400,
        "sms_gateway_credentials_invalid",
        "Enter the username and password shown in Android SMS Gateway."
      );
    }
    const baseUrl = await this.safeUrl(this.deps.config.cloudBaseUrl, true);
    const provider = this.providerFor({
      mode: "cloud",
      baseUrl,
      login: credentials.login,
      password: credentials.password
    });
    let devices;
    try {
      devices = await provider.listDevices();
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
    if (devices.length === 0) {
      throw new Cp2Error(
        409,
        "sms_gateway_no_device",
        "Open Android SMS Gateway on the phone and turn on Cloud server first."
      );
    }
    const bundle: SmsGatewaySecretBundle = {
      ...credentials,
      webhookToken: randomToken(),
      signingKey: null
    };
    const connection = this.newConnection(
      actor,
      businessId,
      "cloud",
      baseUrl,
      null,
      bundle,
      "connected",
      now
    );
    await this.deps.repository.insertConnection(connection);
    await this.storeDevices(connection, devices, [], now);
    await this.registerWebhooks(connection, bundle);
    await this.audit(connection, actor.userId, "connection.connected", { mode: "cloud" }, now);
    this.cache.set(actor.accountId, connection);
    return { connection: await this.summarize(connection, now), pairing: null, pairingToken: null };
  }

  /** Re-issues a pairing code for the same short-lived pairing session (codes live 60 s upstream). */
  async refreshPairingCode(
    actor: SmsActor,
    pairingId: string,
    pairingToken: string,
    now = new Date()
  ): Promise<SmsGatewayPairingSummary> {
    const { pairing, connection } = await this.requirePairing(actor, pairingId, pairingToken, now);
    const bundle = this.vault.openCredentials(connection.credentialEnvelope);
    const client = this.clientFor({
      baseUrl: connection.baseUrl,
      login: bundle.login,
      password: bundle.password
    });
    try {
      const code = await client.issuePairingCode(connection.mobileBaseUrl!);
      return this.pairingSummary(pairing, code, now);
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
  }

  /**
   * Completes pairing when a new device has joined the gateway user. Single use: the pairing
   * session cannot complete twice, cannot be used by another account, and expires.
   */
  async pollPairing(
    actor: SmsActor,
    pairingId: string,
    pairingToken: string,
    now = new Date()
  ): Promise<{ completed: boolean; connection: SmsGatewayConnectionSummary }> {
    const { pairing, connection } = await this.requirePairing(actor, pairingId, pairingToken, now);
    const bundle = this.vault.openCredentials(connection.credentialEnvelope);
    const provider = this.providerFor({
      mode: connection.mode,
      baseUrl: connection.baseUrl,
      login: bundle.login,
      password: bundle.password
    });
    let devices;
    try {
      devices = await provider.listDevices();
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
    const joined = devices.filter((device) => !pairing.knownDeviceIds.includes(device.id));
    if (joined.length === 0)
      return { completed: false, connection: await this.summarize(connection, now) };
    await this.storeDevices(connection, devices, [], now);
    await provider.rawClient.setWebhookSigningKey(bundle.signingKey!).catch(() => undefined);
    const connected: SmsGatewayConnectionRecord = {
      ...connection,
      state: "connected",
      lastHeartbeatAt: now.toISOString(),
      lastErrorCode: null,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(connected);
    await this.registerWebhooks(connected, bundle);
    await this.deps.repository.updatePairing({
      ...pairing,
      status: "completed",
      completedAt: now.toISOString()
    });
    this.cache.set(connected.accountId, connected);
    await this.audit(connected, actor.userId, "connection.paired", { devices: joined.length }, now);
    return { completed: true, connection: await this.summarize(connected, now) };
  }

  async updatePreferences(
    actor: SmsActor,
    patch: {
      outgoingEnabled?: boolean;
      incomingEnabled?: boolean;
      allowedSenders?: string[];
      retentionDays?: number;
    },
    now = new Date()
  ): Promise<SmsGatewayConnectionSummary> {
    const connection = await this.requireConnection(actor);
    const allowedSenders =
      patch.allowedSenders === undefined
        ? connection.allowedSenders
        : [...new Set(patch.allowedSenders.slice(0, 200).map((value) => normalizeSmsPhone(value)))];
    if (
      patch.retentionDays !== undefined &&
      (!Number.isInteger(patch.retentionDays) ||
        patch.retentionDays < 1 ||
        patch.retentionDays > 365)
    ) {
      throw new Cp2Error(400, "sms_retention_invalid", "Keep messages between 1 and 365 days.");
    }
    const enablingIncoming = patch.incomingEnabled === true && !connection.incomingEnabled;
    if (enablingIncoming && !this.deps.config.incomingSyncEnabled) {
      throw new Cp2Error(
        403,
        "sms_incoming_sync_disabled",
        "Incoming SMS sync is not available yet."
      );
    }
    const updated: SmsGatewayConnectionRecord = {
      ...connection,
      outgoingEnabled: patch.outgoingEnabled ?? connection.outgoingEnabled,
      incomingEnabled: patch.incomingEnabled ?? connection.incomingEnabled,
      allowedSenders,
      retentionDays: patch.retentionDays ?? connection.retentionDays,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(updated);
    this.cache.set(updated.accountId, updated);
    if (
      patch.incomingEnabled !== undefined &&
      patch.incomingEnabled !== connection.incomingEnabled
    ) {
      await this.registerWebhooks(
        updated,
        this.vault.openCredentials(updated.credentialEnvelope)
      ).catch(() => undefined);
    }
    await this.audit(
      updated,
      actor.userId,
      "preferences.updated",
      {
        outgoingEnabled: updated.outgoingEnabled,
        incomingEnabled: updated.incomingEnabled,
        allowedSenders: updated.allowedSenders.length,
        retentionDays: updated.retentionDays
      },
      now
    );
    return this.summarize(updated, now);
  }

  async setPreferredDevice(
    actor: SmsActor,
    deviceId: string,
    now = new Date()
  ): Promise<SmsGatewayConnectionSummary> {
    const connection = await this.requireConnection(actor);
    const devices = await this.deps.repository.listDevices(connection.id);
    if (!devices.some((device) => device.id === deviceId)) {
      throw new Cp2Error(404, "sms_device_not_found", "That phone is not part of this connection.");
    }
    const updated = devices.map((device) => ({
      ...device,
      preferred: device.id === deviceId,
      updatedAt: now.toISOString()
    }));
    await this.deps.repository.replaceDevices(connection.id, updated);
    this.devicesCache.set(connection.id, { at: now.getTime(), devices: updated });
    await this.audit(connection, actor.userId, "device.preferred", { deviceId }, now);
    return this.summarize(connection, now);
  }

  async setSimUsage(
    actor: SmsActor,
    deviceId: string,
    simNumber: number,
    usage: SmsSimUsage | null,
    now = new Date()
  ): Promise<SmsGatewayConnectionSummary> {
    const connection = await this.requireConnection(actor);
    const devices = await this.deps.repository.listDevices(connection.id);
    const device = devices.find((candidate) => candidate.id === deviceId);
    if (device === undefined || !device.sims.some((sim) => sim.simNumber === simNumber)) {
      throw new Cp2Error(404, "sms_sim_not_found", "That SIM is not available on this phone.");
    }
    const updated = devices.map((candidate) =>
      candidate.id !== deviceId
        ? candidate
        : {
            ...candidate,
            sims: candidate.sims.map((sim) =>
              sim.simNumber === simNumber ? { ...sim, usage } : sim
            ),
            updatedAt: now.toISOString()
          }
    );
    await this.deps.repository.replaceDevices(connection.id, updated);
    this.devicesCache.set(connection.id, { at: now.getTime(), devices: updated });
    await this.audit(connection, actor.userId, "sim.usage", { deviceId, simNumber, usage }, now);
    await this.releasePausedForConnection(connection, now);
    return this.summarize(connection, now);
  }

  async disconnect(actor: SmsActor, now = new Date()): Promise<void> {
    const connection = await this.requireConnection(actor, { includePairing: true });
    await this.revoke(connection, actor, "owner_disconnected", now);
  }

  /** Rotates the webhook URL token and signing key; the old ones stop working immediately. */
  async rotateWebhookSecrets(
    actor: SmsActor,
    now = new Date()
  ): Promise<SmsGatewayConnectionSummary> {
    const connection = await this.requireConnection(actor);
    const bundle = this.vault.openCredentials(connection.credentialEnvelope);
    const rotated: SmsGatewaySecretBundle = {
      ...bundle,
      webhookToken: randomToken(),
      signingKey: connection.mode === "private" ? randomToken() : null
    };
    const updated: SmsGatewayConnectionRecord = {
      ...connection,
      credentialEnvelope: this.vault.sealCredentials(rotated),
      webhookTokenHash: sha256(rotated.webhookToken),
      credentialVersion: connection.credentialVersion + 1,
      credentialRotatedAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    if (rotated.signingKey !== null) {
      await this.clientFor({
        baseUrl: connection.baseUrl,
        login: bundle.login,
        password: bundle.password
      })
        .setWebhookSigningKey(rotated.signingKey)
        .catch((error: unknown) => {
          throw this.gatewayCp2Error(error);
        });
    }
    await this.deps.repository.updateConnection(updated);
    await this.registerWebhooks(updated, rotated);
    this.cache.set(updated.accountId, updated);
    await this.audit(
      updated,
      actor.userId,
      "credentials.rotated",
      { version: updated.credentialVersion },
      now
    );
    return this.summarize(updated, now);
  }

  async setAgentEmergencyStop(
    actor: SmsActor,
    stopped: boolean,
    now = new Date()
  ): Promise<SmsGatewayConnectionSummary> {
    const connection = await this.requireConnection(actor);
    const updated = {
      ...connection,
      agentDispatchStoppedAt: stopped ? now.toISOString() : null,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(updated);
    this.cache.set(updated.accountId, updated);
    if (stopped) {
      // Agent messages not yet handed to the gateway are cancelled, not sent later.
      for (const row of await this.deps.repository.listDispatchesForConnection(
        connection.id,
        500
      )) {
        if (row.origin === "agent" && (row.state === "queued" || row.state === "pending_local")) {
          await this.finish(row, "cancelled", "SMS_CANCELLED", now);
        }
      }
    }
    await this.audit(updated, actor.userId, stopped ? "agents.stopped" : "agents.resumed", {}, now);
    return this.summarize(updated, now);
  }

  /** Platform administration: suspends a connection for abuse. */
  async suspendConnection(
    connectionId: string,
    operatorId: string,
    suspended: boolean,
    now = new Date()
  ): Promise<void> {
    const connection = await this.deps.repository.getConnection(connectionId);
    if (connection === null)
      throw new Cp2Error(404, "sms_connection_not_found", "Connection not found.");
    const updated = {
      ...connection,
      suspendedAt: suspended ? now.toISOString() : null,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(updated);
    this.cache.set(updated.accountId, updated);
    await this.audit(
      updated,
      operatorId,
      suspended ? "connection.suspended" : "connection.unsuspended",
      {},
      now
    );
  }

  // ---------------------------------------------------------------------------------------------
  // Queue (Phase 6).
  // ---------------------------------------------------------------------------------------------

  async enqueue(
    request: SmsEnqueueRequest,
    now = new Date()
  ): Promise<{ dispatchId: string; waitingForDevice: boolean; created: boolean }> {
    const started = Date.now();
    if (!this.deps.config.backgroundDispatchEnabled) {
      throw new ChannelGatewayError("SMS_DEVICE_UNAVAILABLE", "Background SMS is not enabled.");
    }
    const connection =
      this.cache.get(request.accountId) ??
      (await this.deps.repository.findActiveConnection(request.accountId));
    if (
      connection === null ||
      connection === undefined ||
      connection.revokedAt !== null ||
      connection.state === "pairing"
    ) {
      throw new ChannelGatewayError(
        "SMS_SETUP_REQUIRED",
        "Connect Android SMS Gateway to send SMS from Grogoni."
      );
    }
    if (connection.suspendedAt !== null || !connection.outgoingEnabled) {
      throw new ChannelGatewayError(
        "SMS_DEVICE_UNAVAILABLE",
        "Outgoing SMS is turned off for this account."
      );
    }
    if (connection.businessId !== null && request.businessId !== connection.businessId) {
      throw new ChannelGatewayError(
        "SMS_DEVICE_UNAVAILABLE",
        "This SMS phone is connected to another shop."
      );
    }
    const recipient = normalizeSmsPhone(request.recipient);
    const text = request.text;
    if (text.trim() === "" || text.length > smsOutboxPolicy.maxTextLength) {
      throw new ChannelGatewayError("SMS_SEND_FAILED", "SMS text is empty or too long.");
    }
    const segments = estimateSmsSegments(text).segments;
    if (segments > connection.limits.maxSegmentsPerMessage) {
      throw new ChannelGatewayError(
        "CHANNEL_RATE_LIMITED",
        `This message needs ${segments} SMS; the limit is ${connection.limits.maxSegmentsPerMessage}.`
      );
    }

    // Idempotent replay first: a retried POST must return the original row, not hit limits.
    const replay = await this.deps.repository.getDispatchByMessageId(request.messageId);
    if (replay !== null) {
      return { dispatchId: replay.id, waitingForDevice: replay.state === "queued", created: false };
    }

    const agent = parseAgentIdempotencyKey(request.idempotencyKey);
    let agentGrantId: string | null = null;
    const routing = await this.chooseRoute(
      connection,
      {
        simNumber: request.simNumber ?? null,
        deviceId: request.deviceId ?? null,
        origin: agent === null ? "user" : "agent"
      },
      now
    );
    if (agent !== null) {
      const decision = await this.authorizeAgent(
        {
          agentId: agent.agentId ?? "",
          businessId: request.businessId ?? "",
          connectionId: connection.id,
          recipient,
          conversationId: request.conversationId,
          category: agent.category,
          segments,
          simNumber: routing.simNumber
        },
        connection,
        now,
        agent.grantId
      );
      if (!decision.allowed) {
        throw new ChannelGatewayError(
          "CHANNEL_INITIATION_NOT_ALLOWED",
          `Agent SMS not authorized: ${decision.reason}.`
        );
      }
      if (connection.optedOutRecipients.includes(recipient)) {
        throw new ChannelGatewayError(
          "CHANNEL_OPT_IN_REQUIRED",
          "This recipient opted out of SMS from the shop."
        );
      }
      agentGrantId = decision.grant.id;
    }
    await this.enforceUsageLimits(
      connection,
      recipient,
      routing.deviceId,
      segments,
      request.businessId,
      now
    );

    const record: SmsDispatchOutboxRecord = {
      id: randomUUID(),
      connectionId: connection.id,
      accountId: request.accountId,
      businessId: request.businessId,
      conversationId: request.conversationId,
      messageId: request.messageId,
      origin: agent === null ? "user" : "agent",
      agentGrantId,
      idempotencyKey: request.idempotencyKey.slice(0, 200),
      recipient,
      payloadEnvelope: this.vault.sealPayload(text),
      segments,
      deviceId: routing.deviceId,
      simNumber: routing.simNumber,
      simIccidHash: routing.iccidHash,
      providerMessageId: null,
      state: "queued",
      attempts: 0,
      maxAttempts: smsOutboxPolicy.maxAttempts,
      nextAttemptAt: routing.paused
        ? new Date(now.getTime() + smsOutboxPolicy.ttlSeconds * 1000).toISOString()
        : now.toISOString(),
      claimedBy: null,
      claimedUntil: null,
      lastErrorCode: routing.paused ? "SMS_SIM_SELECTION_REQUIRED" : null,
      deadLetteredAt: null,
      timings: {
        acceptedAt: now.toISOString(),
        claimedAt: null,
        gatewayRequestStartedAt: null,
        gatewayRespondedAt: null,
        sentEventAt: null,
        deliveredEventAt: null
      },
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + smsOutboxPolicy.ttlSeconds * 1000).toISOString()
    };
    const inserted = await this.deps.repository.insertDispatch(record);
    if (inserted.created) {
      await this.audit(
        connection,
        record.origin === "agent" ? `agent:${agent?.agentId ?? "unknown"}` : "user",
        "dispatch.queued",
        {
          dispatchId: record.id,
          origin: record.origin,
          segments,
          simNumber: record.simNumber
        },
        now
      );
    }
    this.latency.record("queue_acceptance", Date.now() - started);
    const state = this.effectiveState(connection, now);
    return {
      dispatchId: inserted.record.id,
      waitingForDevice: state !== "connected" || routing.paused,
      created: inserted.created
    };
  }

  /**
   * Picks device and SIM. Never silently switches: a configured choice that is unavailable pauses
   * the message instead of using another SIM. Business sends never use a SIM marked personal.
   */
  private async chooseRoute(
    connection: SmsGatewayConnectionRecord,
    requested: { simNumber: number | null; deviceId: string | null; origin: "user" | "agent" },
    now: Date
  ): Promise<{
    deviceId: string | null;
    simNumber: number | null;
    iccidHash: string | null;
    paused: boolean;
  }> {
    const devices = await this.devicesFor(connection, now);
    const device =
      requested.deviceId === null
        ? (devices.find((candidate) => candidate.preferred) ?? devices[0])
        : devices.find(
            (candidate) =>
              candidate.upstreamDeviceId === requested.deviceId ||
              candidate.id === requested.deviceId
          );
    if (device === undefined) {
      return {
        deviceId: null,
        simNumber: requested.simNumber,
        iccidHash: null,
        paused: requested.deviceId !== null
      };
    }
    const isBusiness = connection.businessId !== null;
    const businessSims = device.sims.filter((sim) => sim.usage === "business");
    let sim =
      requested.simNumber !== null
        ? device.sims.find((candidate) => candidate.simNumber === requested.simNumber)
        : businessSims.length === 1
          ? businessSims[0]
          : device.sims.length === 1
            ? device.sims[0]
            : undefined;
    if (sim !== undefined && isBusiness && sim.usage === "personal") sim = undefined;
    if (requested.simNumber !== null && (sim === undefined || !sim.available)) {
      return {
        deviceId: device.upstreamDeviceId,
        simNumber: requested.simNumber,
        iccidHash: null,
        paused: true
      };
    }
    if (sim === undefined && device.sims.length > 1) {
      // Several SIMs and no business SIM chosen: ask instead of letting Android pick.
      return { deviceId: device.upstreamDeviceId, simNumber: null, iccidHash: null, paused: true };
    }
    return {
      deviceId: device.upstreamDeviceId,
      simNumber: sim?.simNumber ?? null,
      iccidHash: sim?.iccidHash ?? null,
      paused: false
    };
  }

  private async enforceUsageLimits(
    connection: SmsGatewayConnectionRecord,
    recipient: string,
    deviceId: string | null,
    segments: number,
    businessId: string | null,
    now: Date
  ): Promise<void> {
    const hourAgo = new Date(now.getTime() - 60 * 60_000).toISOString();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const repository = this.deps.repository;
    const [accountHour, accountDay, recipientHour] = await Promise.all([
      repository.countDispatches({ accountId: connection.accountId, since: hourAgo }),
      repository.countDispatches({ accountId: connection.accountId, since: dayAgo }),
      repository.countDispatches({ connectionId: connection.id, recipient, since: hourAgo })
    ]);
    const limits = connection.limits;
    if (accountHour.messages + 1 > limits.perHour || accountDay.messages + 1 > limits.perDay) {
      throw new ChannelGatewayError(
        "CHANNEL_RATE_LIMITED",
        "SMS sending limit reached for now.",
        true
      );
    }
    if (recipientHour.messages + 1 > limits.perRecipientPerHour) {
      throw new ChannelGatewayError(
        "CHANNEL_RATE_LIMITED",
        "Too many SMS to this number in the last hour.",
        true
      );
    }
    if (businessId !== null) {
      const shopDay = await repository.countDispatches({ businessId, since: dayAgo });
      if (shopDay.messages + 1 > limits.perDay) {
        throw new ChannelGatewayError(
          "CHANNEL_RATE_LIMITED",
          "The shop's daily SMS limit is reached.",
          true
        );
      }
    }
    if (deviceId !== null) {
      const deviceHour = await repository.countDispatches({ deviceId, since: hourAgo });
      if (deviceHour.messages + 1 > limits.perHour) {
        throw new ChannelGatewayError(
          "CHANNEL_RATE_LIMITED",
          "This phone's hourly SMS limit is reached.",
          true
        );
      }
    }
    void segments;
  }

  async cancelDispatch(
    actor: SmsActor,
    dispatchId: string,
    now = new Date()
  ): Promise<SmsDispatchOutboxRecord> {
    const row = await this.requireOwnedDispatch(actor, dispatchId);
    if (row.state !== "queued" && row.state !== "accepted_by_gateway") {
      throw new Cp2Error(409, "sms_cannot_cancel", "This SMS can no longer be cancelled.");
    }
    if (row.state === "accepted_by_gateway" && row.providerMessageId !== null) {
      const connection = await this.deps.repository.getConnection(row.connectionId);
      if (connection !== null) {
        const outcome = await this.providerForConnection(connection)
          .cancelMessage(row.providerMessageId)
          .catch(() => "too_late" as const);
        if (outcome === "too_late")
          throw new Cp2Error(409, "sms_cannot_cancel", "The phone already took this SMS.");
      }
    }
    return this.finish(row, "cancelled", "SMS_CANCELLED", now);
  }

  /**
   * Owner decision for a `delivery_uncertain` SMS. "retry" resends with the SAME upstream id, so
   * the gateway rejects it if it already has the message; "mark_failed" just records failure.
   */
  async resolveUncertain(
    actor: SmsActor,
    dispatchId: string,
    decision: "retry" | "mark_failed",
    now = new Date()
  ): Promise<SmsDispatchOutboxRecord> {
    const row = await this.requireOwnedDispatch(actor, dispatchId);
    if (row.state !== "delivery_uncertain")
      throw new Cp2Error(409, "sms_not_uncertain", "This SMS is not awaiting a decision.");
    if (decision === "mark_failed") return this.finish(row, "failed", "SMS_DELIVERY_UNKNOWN", now);
    // An explicit owner retry leaves the dead-letter queue with a fresh lifetime.
    const retried: SmsDispatchOutboxRecord = {
      ...row,
      state: "dispatching",
      attempts: 0,
      deadLetteredAt: null,
      lastErrorCode: null,
      nextAttemptAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + smsOutboxPolicy.ttlSeconds * 1000).toISOString(),
      claimedBy: null,
      claimedUntil: null,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateDispatch(retried);
    return retried;
  }

  /** Worker loop body (Phase 6): claim due rows, dispatch or reconcile, never duplicate. */
  async dispatchDue(now = new Date()): Promise<number> {
    if (!this.deps.config.backgroundDispatchEnabled || this.dispatching) return 0;
    this.dispatching = true;
    try {
      const claimed = await this.deps.repository.claimDueDispatches({
        now: now.toISOString(),
        limit: smsOutboxPolicy.claimBatch,
        workerId: this.workerId,
        leaseUntil: new Date(now.getTime() + smsOutboxPolicy.leaseMs).toISOString()
      });
      for (const row of claimed) {
        try {
          await this.processDispatch(row, now);
        } catch {
          // One bad row never stops the batch; its lease expires and it is retried.
        }
      }
      return claimed.length;
    } finally {
      this.dispatching = false;
    }
  }

  private async processDispatch(row: SmsDispatchOutboxRecord, now: Date): Promise<void> {
    if (row.timings.claimedAt === null) {
      row.timings.claimedAt = now.toISOString();
      this.latency.record("queue_wait", now.getTime() - Date.parse(row.timings.acceptedAt));
    }
    const connection = await this.deps.repository.getConnection(row.connectionId);
    if (connection === null || connection.revokedAt !== null || connection.suspendedAt !== null) {
      // Only a row that never reached the gateway is known not to have been sent.
      if (row.state === "queued") await this.finish(row, "cancelled", "SMS_CANCELLED", now);
      else if (row.state === "sent")
        await this.deps.repository.updateDispatch({
          ...row,
          nextAttemptAt: parkedAt,
          claimedBy: null,
          claimedUntil: null,
          updatedAt: now.toISOString()
        });
      else await this.finish(row, "delivery_uncertain", "SMS_DELIVERY_UNKNOWN", now);
      return;
    }
    if (
      row.origin === "agent" &&
      connection.agentDispatchStoppedAt !== null &&
      row.state === "queued"
    ) {
      await this.finish(row, "cancelled", "SMS_CANCELLED", now);
      return;
    }
    const provider = this.providerForConnection(connection);
    if (row.state === "queued" || row.state === "dispatching") {
      if (now.getTime() >= Date.parse(row.expiresAt)) {
        if (row.state === "dispatching") await this.reconcileOrUncertain(row, provider, now, true);
        else await this.finish(row, "expired", "SMS_EXPIRED", now);
        return;
      }
      if (row.state === "dispatching") {
        // A previous attempt may have reached the gateway (crash or timeout). Ask first.
        const found = await provider.findMessage(row.id).catch(() => undefined);
        if (found === undefined) {
          // The lookup counts as an attempt so a gateway that stays down backs off and escalates.
          await this.retryLater(
            { ...row, attempts: row.attempts + 1 },
            "SMS_DELIVERY_UNKNOWN",
            now,
            true
          );
          return;
        }
        if (found !== null) {
          await this.applyProviderState(row, found.state, found.failureCode, now);
          return;
        }
      }
      if (!(await this.simStillValid(row, connection, now))) {
        await this.deps.repository.updateDispatch({
          ...row,
          state: "queued",
          lastErrorCode: "SMS_SIM_SELECTION_REQUIRED",
          nextAttemptAt: row.expiresAt,
          claimedBy: null,
          claimedUntil: null,
          updatedAt: now.toISOString()
        });
        return;
      }
      await this.send(row, connection, provider, now);
      return;
    }
    // accepted_by_gateway / sent: reconcile in case a webhook was lost.
    await this.reconcileOrUncertain(row, provider, now, false);
  }

  private async send(
    row: SmsDispatchOutboxRecord,
    connection: SmsGatewayConnectionRecord,
    provider: AndroidSmsGatewayProvider,
    now: Date
  ): Promise<void> {
    if (row.payloadEnvelope === null) {
      await this.finish(row, "failed", "SMS_SEND_FAILED", now);
      return;
    }
    const attempt: SmsDispatchOutboxRecord = {
      ...row,
      state: "dispatching",
      attempts: row.attempts + 1,
      timings: { ...row.timings, gatewayRequestStartedAt: now.toISOString() },
      updatedAt: now.toISOString()
    };
    // Persist "dispatching" BEFORE the request: after a crash the row is reconciled, not resent blind.
    await this.deps.repository.updateDispatch(attempt);
    this.sink?.applyDeliveryState({
      messageId: row.messageId,
      state: "dispatching",
      failureCode: null,
      providerMessageId: null,
      occurredAt: now
    });
    const started = Date.now();
    try {
      const result = await provider.sendMessage({
        messageId: row.id,
        recipient: row.recipient,
        text: this.vault.openPayload(row.payloadEnvelope),
        deviceId: row.deviceId,
        simNumber: row.simNumber,
        ttlSeconds: Math.max(
          60,
          Math.min(
            smsOutboxPolicy.upstreamTtlSeconds,
            Math.floor((Date.parse(row.expiresAt) - now.getTime()) / 1000)
          )
        ),
        withDeliveryReport: true
      });
      this.latency.record("gateway_request", Date.now() - started);
      const next = advanceSmsState("dispatching", result.state);
      const accepted: SmsDispatchOutboxRecord = {
        ...attempt,
        state: next,
        providerMessageId: result.providerMessageId,
        lastErrorCode: null,
        nextAttemptAt: terminalSmsStates.has(next)
          ? parkedAt
          : new Date(now.getTime() + 30_000).toISOString(),
        claimedBy: null,
        claimedUntil: null,
        timings: { ...attempt.timings, gatewayRespondedAt: new Date().toISOString() },
        updatedAt: now.toISOString()
      };
      await this.deps.repository.updateDispatch(accepted);
      await this.markConnectionHealthy(connection, now);
      this.sink?.applyDeliveryState({
        messageId: row.messageId,
        state: next,
        failureCode: null,
        providerMessageId: result.providerMessageId,
        occurredAt: now
      });
    } catch (error) {
      this.latency.record("gateway_request", Date.now() - started);
      if (!(error instanceof SmsTransportError)) throw error;
      if (error.code === "SMS_GATEWAY_AUTH_FAILED") {
        await this.setConnectionState(connection, "reauthentication_required", error.code, now);
      } else if (error.code === "SMS_GATEWAY_UNAVAILABLE") {
        await this.setConnectionState(connection, "gateway_unavailable", error.code, now);
      }
      if (error.kind === "permanent") {
        await this.finish(attempt, "failed", error.code, now);
      } else if (error.kind === "uncertain") {
        // Keep "dispatching": the next round asks the gateway before any resend.
        await this.retryLater(attempt, "SMS_DELIVERY_UNKNOWN", now, true);
      } else {
        await this.retryLater({ ...attempt, state: "queued" }, error.code, now, false);
      }
    }
  }

  private async retryLater(
    row: SmsDispatchOutboxRecord,
    code: SmsFailureCode,
    now: Date,
    uncertain: boolean
  ): Promise<void> {
    if (shouldDeadLetter(row.attempts)) {
      if (uncertain) {
        await this.finish(
          { ...row, deadLetteredAt: now.toISOString() },
          "delivery_uncertain",
          "SMS_DELIVERY_UNKNOWN",
          now
        );
      } else {
        await this.finish({ ...row, deadLetteredAt: now.toISOString() }, "failed", code, now);
      }
      return;
    }
    await this.deps.repository.updateDispatch({
      ...row,
      lastErrorCode: code,
      nextAttemptAt: new Date(
        now.getTime() + smsRetryDelayMs(Math.max(1, row.attempts), row.id)
      ).toISOString(),
      claimedBy: null,
      claimedUntil: null,
      updatedAt: now.toISOString()
    });
    this.sink?.applyDeliveryState({
      messageId: row.messageId,
      state: "queued",
      failureCode: null,
      providerMessageId: row.providerMessageId,
      occurredAt: now
    });
  }

  private async reconcileOrUncertain(
    row: SmsDispatchOutboxRecord,
    provider: AndroidSmsGatewayProvider,
    now: Date,
    expired: boolean
  ): Promise<void> {
    const found = await provider
      .findMessage(row.providerMessageId ?? row.id)
      .catch(() => undefined);
    if (found === null) {
      // The gateway has no such message: it was never accepted.
      await this.finish(
        row,
        expired ? "expired" : "failed",
        expired ? "SMS_EXPIRED" : "SMS_SEND_FAILED",
        now
      );
      return;
    }
    if (found !== undefined) {
      const changed = await this.applyProviderState(row, found.state, found.failureCode, now);
      if (changed) return;
    }
    const age = now.getTime() - Date.parse(row.createdAt);
    const stale =
      row.state === "sent"
        ? age > 2 * 60 * 60_000
        : now.getTime() > Date.parse(row.expiresAt) + 10 * 60_000;
    if (stale) {
      if (row.state === "sent") {
        // No delivery report arrived: stays "sent" (honest), parked. Delivery is never assumed.
        await this.deps.repository.updateDispatch({
          ...row,
          nextAttemptAt: parkedAt,
          claimedBy: null,
          claimedUntil: null,
          updatedAt: now.toISOString()
        });
      } else {
        await this.finish(row, "delivery_uncertain", "SMS_DELIVERY_UNKNOWN", now);
      }
      return;
    }
    const delay = Math.min(10 * 60_000, Math.max(30_000, age / 4));
    await this.deps.repository.updateDispatch({
      ...row,
      nextAttemptAt: new Date(now.getTime() + delay).toISOString(),
      claimedBy: null,
      claimedUntil: null,
      updatedAt: now.toISOString()
    });
  }

  /** Returns true when the row reached a new state. */
  private async applyProviderState(
    row: SmsDispatchOutboxRecord,
    state: SmsDeliveryState,
    failureCode: SmsFailureCode | null,
    now: Date
  ): Promise<boolean> {
    const current =
      row.state === "dispatching" && state !== "delivery_uncertain" ? "dispatching" : row.state;
    const next = advanceSmsState(current, state);
    if (next === row.state) return false;
    if (terminalSmsStates.has(next)) {
      await this.finish(
        row,
        next,
        next === "failed" ? (failureCode ?? "SMS_SEND_FAILED") : null,
        now
      );
      return true;
    }
    const updated: SmsDispatchOutboxRecord = {
      ...row,
      state: next,
      providerMessageId: row.providerMessageId ?? row.id,
      timings: {
        ...row.timings,
        sentEventAt:
          next === "sent" ? (row.timings.sentEventAt ?? now.toISOString()) : row.timings.sentEventAt
      },
      nextAttemptAt: new Date(now.getTime() + 60_000).toISOString(),
      claimedBy: null,
      claimedUntil: null,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateDispatch(updated);
    this.sink?.applyDeliveryState({
      messageId: row.messageId,
      state: next,
      failureCode: null,
      providerMessageId: updated.providerMessageId,
      occurredAt: now
    });
    return true;
  }

  private async finish(
    row: SmsDispatchOutboxRecord,
    state: SmsDeliveryState,
    code: SmsFailureCode | null,
    now: Date
  ): Promise<SmsDispatchOutboxRecord> {
    const done: SmsDispatchOutboxRecord = {
      ...row,
      state,
      lastErrorCode: code ?? row.lastErrorCode,
      nextAttemptAt: parkedAt,
      claimedBy: null,
      claimedUntil: null,
      timings: {
        ...row.timings,
        deliveredEventAt: state === "delivered" ? now.toISOString() : row.timings.deliveredEventAt
      },
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateDispatch(done);
    this.sink?.applyDeliveryState({
      messageId: row.messageId,
      state,
      failureCode: state === "delivered" || state === "sent" ? null : code,
      providerMessageId: row.providerMessageId,
      occurredAt: now
    });
    return done;
  }

  private async simStillValid(
    row: SmsDispatchOutboxRecord,
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<boolean> {
    if (row.simNumber === null) return true;
    const devices = await this.devicesFor(connection, now);
    const device = devices.find((candidate) => candidate.upstreamDeviceId === row.deviceId);
    if (device === undefined) return devices.length === 0; // Unknown device list: let the gateway decide.
    const sim = device.sims.find((candidate) => candidate.simNumber === row.simNumber);
    if (sim === undefined || !sim.available) return false;
    if (row.simIccidHash !== null && sim.iccidHash !== null && sim.iccidHash !== row.simIccidHash)
      return false;
    if (connection.businessId !== null && sim.usage === "personal") return false;
    return true;
  }

  private async releasePausedForConnection(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<void> {
    for (const row of await this.deps.repository.listDispatchesForConnection(connection.id, 200)) {
      if (row.state !== "queued" || row.lastErrorCode !== "SMS_SIM_SELECTION_REQUIRED") continue;
      const route = await this.chooseRoute(
        connection,
        { simNumber: null, deviceId: null, origin: row.origin },
        now
      );
      if (route.paused) continue;
      await this.deps.repository.updateDispatch({
        ...row,
        deviceId: route.deviceId,
        simNumber: route.simNumber,
        simIccidHash: route.iccidHash,
        lastErrorCode: null,
        nextAttemptAt: now.toISOString(),
        updatedAt: now.toISOString()
      });
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Webhooks (Phases 8, 10).
  // ---------------------------------------------------------------------------------------------

  async handleWebhook(input: {
    token: string;
    headers: Record<string, string | string[] | undefined>;
    rawBody: Buffer;
    now?: Date;
  }): Promise<{ accepted: number; ignored: number }> {
    const now = input.now ?? new Date();
    const started = Date.now();
    if (!this.deps.config.enabled)
      throw new SmsWebhookError(401, "webhook_unknown", "Unknown webhook.");
    if (!/^[A-Za-z0-9_-]{32,64}$/u.test(input.token))
      throw new SmsWebhookError(401, "webhook_unknown", "Unknown webhook.");
    const connection = await this.deps.repository.findConnectionByWebhookTokenHash(
      sha256(input.token)
    );
    if (connection === null) throw new SmsWebhookError(401, "webhook_unknown", "Unknown webhook.");
    this.enforceWebhookRate(connection.id, now);
    const bundle = this.vault.openCredentials(connection.credentialEnvelope);
    if (connection.mode === "private") {
      if (bundle.signingKey === null)
        throw new SmsWebhookError(401, "webhook_signature_missing", "Webhook is not signed.");
      verifySmsWebhookSignature({
        signingKey: bundle.signingKey,
        rawBody: input.rawBody,
        signature: header(input.headers, "x-signature"),
        timestamp: header(input.headers, "x-timestamp"),
        now
      });
    }
    const events = parseSmsWebhook(input.rawBody, now);
    const devices = await this.devicesFor(connection, now);
    let accepted = 0;
    let ignored = 0;
    for (const event of events) {
      if (
        devices.length > 0 &&
        !devices.some((device) => device.upstreamDeviceId === event.deviceId)
      ) {
        throw new SmsWebhookError(401, "webhook_device_unknown", "Webhook device is not paired.");
      }
      const fresh = await this.deps.repository.recordEvent({
        id: `${connection.id}:${event.eventId}`,
        connectionId: connection.id,
        outboxId: "messageId" in event && event.kind !== "received" ? event.messageId : null,
        kind: event.kind,
        state: null,
        occurredAt: "occurredAt" in event ? event.occurredAt : now.toISOString(),
        receivedAt: now.toISOString()
      });
      if (!fresh) {
        ignored += 1;
        continue;
      }
      if (await this.applyWebhookEvent(connection, event, now)) accepted += 1;
      else ignored += 1;
    }
    await this.markConnectionHealthy(connection, now);
    this.latency.record("webhook_processing", Date.now() - started);
    return { accepted, ignored };
  }

  private async applyWebhookEvent(
    connection: SmsGatewayConnectionRecord,
    event: SmsWebhookEvent,
    now: Date
  ): Promise<boolean> {
    switch (event.kind) {
      case "ping":
      case "ignored":
        return event.kind === "ping";
      case "received":
        return this.ingestIncoming(connection, event, now);
      default: {
        const row = await this.deps.repository.getDispatch(event.messageId);
        if (row === null || row.connectionId !== connection.id) return false;
        const at = new Date(event.occurredAt);
        if (event.kind === "sent") {
          if (row.timings.gatewayRespondedAt !== null)
            this.latency.record(
              "device_acknowledgement",
              at.getTime() - Date.parse(row.timings.gatewayRespondedAt)
            );
          const changed = await this.applyProviderState(row, "sent", null, now);
          if (changed) {
            const updated = await this.deps.repository.getDispatch(row.id);
            if (updated !== null)
              await this.deps.repository.updateDispatch({
                ...updated,
                timings: { ...updated.timings, sentEventAt: event.occurredAt }
              });
          }
          return changed;
        }
        if (event.kind === "delivered") {
          const sentAt = row.timings.sentEventAt;
          if (sentAt !== null)
            this.latency.record("carrier_delivery", at.getTime() - Date.parse(sentAt));
          return this.applyProviderState(row, "delivered", null, now);
        }
        if (event.kind === "failed") {
          const code = failureCodeFromReason(event.reason);
          if (code === "SMS_PERMISSION_REVOKED")
            await this.setConnectionState(connection, "permission_revoked", code, now);
          return this.applyProviderState(row, "failed", code, now);
        }
        return this.applyProviderState(row, "cancelled", "SMS_CANCELLED", now);
      }
    }
  }

  /**
   * Incoming SMS privacy gate (Phase 9). Text that fails any check is dropped here: it is never
   * stored, logged or shown to an agent. Only a count is audited.
   */
  private async ingestIncoming(
    connection: SmsGatewayConnectionRecord,
    event: Extract<SmsWebhookEvent, { kind: "received" }>,
    now: Date
  ): Promise<boolean> {
    const drop = async (reason: string) => {
      await this.audit(connection, "gateway", "incoming.dropped", { reason }, now);
      return false;
    };
    if (!this.deps.config.incomingSyncEnabled || !connection.incomingEnabled)
      return drop("sync_off");
    if (connection.businessId === null || this.sink === undefined) return drop("no_shop");
    let sender: string;
    try {
      sender = normalizeSmsPhone(event.sender);
    } catch {
      return drop("sender_not_a_phone");
    }
    const sensitive = classifySensitiveSms(event.sender, event.text);
    if (sensitive !== null) return drop(`sensitive_${sensitive}`);
    const contacted =
      (
        await this.deps.repository.countDispatches({
          connectionId: connection.id,
          recipient: sender,
          since: new Date(now.getTime() - 30 * 24 * 60 * 60_000).toISOString()
        })
      ).messages > 0;
    if (!connection.allowedSenders.includes(sender) && !contacted)
      return drop("sender_not_authorized");
    if (optOutPattern.test(event.text) && !connection.optedOutRecipients.includes(sender)) {
      const updated = {
        ...connection,
        optedOutRecipients: [...connection.optedOutRecipients, sender].slice(-5_000),
        updatedAt: now.toISOString()
      };
      await this.deps.repository.updateConnection(updated);
      this.cache.set(updated.accountId, updated);
    }
    const result = this.sink.ingestInbound({
      accountId: connection.accountId,
      businessId: connection.businessId,
      connectionId: connection.id,
      sender,
      text: event.text,
      externalMessageId: `asg:${connection.id}:${event.messageId}`,
      occurredAt: event.occurredAt,
      now
    });
    await this.audit(
      connection,
      "gateway",
      "incoming.accepted",
      { conversation: result?.conversationId ?? null },
      now
    );
    return result !== null;
  }

  private enforceWebhookRate(connectionId: string, now: Date): void {
    const window = this.webhookWindow.get(connectionId);
    if (window === undefined || now.getTime() - window.startedAt > 60_000) {
      this.webhookWindow.set(connectionId, { startedAt: now.getTime(), count: 1 });
      return;
    }
    window.count += 1;
    if (window.count > webhookEventsPerMinute) {
      throw new SmsWebhookError(429, "webhook_rate_limited", "Too many webhook events.");
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Agent authority (Phase 12).
  // ---------------------------------------------------------------------------------------------

  async createAgentGrant(
    actor: SmsActor,
    input: {
      businessId: string;
      agentId: string;
      categories: string[];
      contacts: string[];
      conversationIds: string[];
      simNumbers: number[];
      maxPerHour: number;
      maxPerDay: number;
      maxSegmentsPerMessage: number;
      maxSegmentsPerDay: number;
      estimatedCostPerSegmentKes?: number | null;
      maxEstimatedSpendPerDayKes?: number | null;
      canReadConversations: boolean;
      expiresInDays: number;
    },
    now = new Date()
  ): Promise<SmsAgentGrantRecord> {
    const connection = await this.requireConnection(actor);
    if (connection.businessId !== input.businessId)
      throw new Cp2Error(403, "permission_denied", "This SMS phone belongs to another shop.");
    const categories = input.categories.filter((value): value is SmsMessageCategory =>
      (smsMessageCategories as readonly string[]).includes(value)
    );
    if (categories.length === 0 || categories.length !== input.categories.length) {
      throw new Cp2Error(
        400,
        "sms_grant_categories_invalid",
        "Choose which kinds of messages the agent may send."
      );
    }
    const within = (value: number, max: number) =>
      Number.isInteger(value) && value >= 1 && value <= max;
    if (
      !within(input.maxPerHour, agentGrantCeilings.maxPerHour) ||
      !within(input.maxPerDay, agentGrantCeilings.maxPerDay) ||
      !within(input.maxSegmentsPerMessage, agentGrantCeilings.maxSegmentsPerMessage) ||
      !within(input.maxSegmentsPerDay, agentGrantCeilings.maxSegmentsPerDay) ||
      !within(input.expiresInDays, agentGrantCeilings.maxLifetimeDays)
    ) {
      throw new Cp2Error(
        400,
        "sms_grant_limits_invalid",
        "Agent SMS limits are outside the allowed range."
      );
    }
    if (
      input.contacts.length > agentGrantCeilings.maxContacts ||
      input.conversationIds.length > agentGrantCeilings.maxConversations
    ) {
      throw new Cp2Error(
        400,
        "sms_grant_scope_too_large",
        "Too many contacts for one agent permission."
      );
    }
    if (input.contacts.length === 0 && input.conversationIds.length === 0) {
      throw new Cp2Error(
        400,
        "sms_grant_scope_required",
        "Choose the contacts or conversations the agent may message."
      );
    }
    if (input.simNumbers.some((sim) => !Number.isInteger(sim) || sim < 1 || sim > 3)) {
      throw new Cp2Error(400, "sms_grant_sim_invalid", "Choose a valid SIM.");
    }
    const grant: SmsAgentGrantRecord = {
      id: randomUUID(),
      accountId: actor.accountId,
      businessId: input.businessId,
      connectionId: connection.id,
      agentId: input.agentId.slice(0, 120),
      categories,
      contacts: [...new Set(input.contacts.map((value) => normalizeSmsPhone(value)))],
      conversationIds: [...new Set(input.conversationIds.map((value) => value.slice(0, 120)))],
      simNumbers: [...new Set(input.simNumbers)],
      maxPerHour: input.maxPerHour,
      maxPerDay: input.maxPerDay,
      maxSegmentsPerMessage: input.maxSegmentsPerMessage,
      maxSegmentsPerDay: input.maxSegmentsPerDay,
      estimatedCostPerSegmentKes: input.estimatedCostPerSegmentKes ?? null,
      maxEstimatedSpendPerDayKes: input.maxEstimatedSpendPerDayKes ?? null,
      canReadConversations: input.canReadConversations,
      expiresAt: new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60_000).toISOString(),
      revokedAt: null,
      createdByUserId: actor.userId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    await this.deps.repository.insertGrant(grant);
    await this.audit(
      connection,
      actor.userId,
      "agent_grant.created",
      { grantId: grant.id, agentId: grant.agentId, maxPerDay: grant.maxPerDay },
      now
    );
    return grant;
  }

  async revokeAgentGrant(actor: SmsActor, grantId: string, now = new Date()): Promise<void> {
    const grant = await this.deps.repository.getGrant(grantId);
    if (grant === null || grant.accountId !== actor.accountId)
      throw new Cp2Error(404, "sms_grant_not_found", "Permission not found.");
    await this.deps.repository.updateGrant({
      ...grant,
      revokedAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
    const connection = await this.deps.repository.getConnection(grant.connectionId);
    if (connection !== null)
      await this.audit(connection, actor.userId, "agent_grant.revoked", { grantId }, now);
  }

  async listAgentGrants(actor: SmsActor): Promise<SmsAgentGrantRecord[]> {
    return (await this.deps.repository.listGrants(actor.accountId)).filter(
      (grant) => grant.revokedAt === null
    );
  }

  /** Backend decision for an agent SMS. Used before creating the canonical message and again at enqueue. */
  async authorizeAgent(
    request: AgentSmsRequest,
    connectionOrNull?: SmsGatewayConnectionRecord | null,
    now = new Date(),
    grantId?: string
  ): Promise<AgentSmsDecision> {
    const accountId = this.sink?.accountForBusiness(request.businessId) ?? null;
    const connection =
      connectionOrNull ??
      (accountId === null ? null : await this.deps.repository.findActiveConnection(accountId));
    if (connection === null || connection === undefined)
      return { allowed: false, reason: "no_grant", requiresConfirmation: true };
    const grants = (await this.deps.repository.listGrants(connection.accountId)).filter(
      (grant) => grantId === undefined || grant.id === grantId
    );
    const hourAgo = new Date(now.getTime() - 60 * 60_000).toISOString();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const usage = new Map<
      string,
      {
        lastHour: { messages: number; segments: number };
        lastDay: { messages: number; segments: number };
      }
    >();
    for (const grant of grants) {
      usage.set(grant.id, {
        lastHour: await this.deps.repository.countDispatches({
          agentGrantId: grant.id,
          since: hourAgo
        }),
        lastDay: await this.deps.repository.countDispatches({
          agentGrantId: grant.id,
          since: dayAgo
        })
      });
    }
    return authorizeAgentSms({
      featureEnabled: this.deps.config.agentDispatchEnabled,
      emergencyStopped: connection.agentDispatchStoppedAt !== null,
      grants,
      request: { ...request, connectionId: connection.id },
      usageForGrant: (grant) => usage.get(grant.id)!,
      now
    });
  }

  async connectionForBusiness(businessId: string): Promise<SmsGatewayConnectionRecord | null> {
    const accountId = this.sink?.accountForBusiness(businessId) ?? null;
    if (accountId === null) return null;
    const connection = await this.deps.repository.findActiveConnection(accountId);
    return connection !== null &&
      (connection.businessId === null || connection.businessId === businessId)
      ? connection
      : null;
  }

  /** What an agent may know about the gateway: state and limits, never credentials or numbers. */
  async agentGatewaySummary(
    connection: SmsGatewayConnectionRecord,
    agentId: string,
    now = new Date()
  ) {
    const grants = (await this.deps.repository.listGrants(connection.accountId)).filter(
      (grant) =>
        grant.connectionId === connection.id &&
        grant.agentId === agentId &&
        grant.revokedAt === null &&
        Date.parse(grant.expiresAt) > now.getTime()
    );
    return {
      state: this.effectiveState(connection, now),
      agentSmsEnabled: this.deps.config.agentDispatchEnabled,
      agentSmsStoppedByOwner: connection.agentDispatchStoppedAt !== null,
      outgoingEnabled: connection.outgoingEnabled,
      grants: grants.map((grant) => ({
        grantId: grant.id,
        categories: grant.categories,
        contacts: grant.contacts.length,
        conversations: grant.conversationIds.length,
        maxPerHour: grant.maxPerHour,
        maxPerDay: grant.maxPerDay,
        maxSegmentsPerMessage: grant.maxSegmentsPerMessage,
        canReadConversations: grant.canReadConversations,
        expiresAt: grant.expiresAt
      }))
    };
  }

  /** Live, unexpired grants of one agent on a connection. */
  async liveAgentGrants(
    connection: SmsGatewayConnectionRecord,
    agentId: string,
    now = new Date()
  ): Promise<SmsAgentGrantRecord[]> {
    return (await this.deps.repository.listGrants(connection.accountId)).filter(
      (grant) =>
        grant.connectionId === connection.id &&
        grant.agentId === agentId &&
        grant.revokedAt === null &&
        Date.parse(grant.expiresAt) > now.getTime()
    );
  }

  async dispatchStatusForMessage(messageId: string): Promise<SmsDispatchOutboxRecord | null> {
    return this.deps.repository.getDispatchByMessageId(messageId);
  }

  async deviceSummaries(
    connection: SmsGatewayConnectionRecord,
    now = new Date()
  ): Promise<SmsGatewayDeviceSummary[]> {
    return (await this.devicesFor(connection, now)).map((device) => toDeviceSummary(device, now));
  }

  /** Retention (Phase 9): clears stored text past each connection's retention window. */
  async purgeExpiredPayloads(now = new Date()): Promise<number> {
    let total = 0;
    for (const connection of await this.deps.repository.listActiveConnections()) {
      total += await this.deps.repository.purgePayloads(
        connection.id,
        new Date(now.getTime() - connection.retentionDays * 24 * 60 * 60_000).toISOString()
      );
    }
    return total;
  }

  async auditTrail(actor: SmsActor, limit = 50) {
    return this.deps.repository.listAudit(actor.accountId, Math.min(200, Math.max(1, limit)));
  }

  // ---------------------------------------------------------------------------------------------
  // Internals.
  // ---------------------------------------------------------------------------------------------

  private newConnection(
    actor: SmsActor,
    businessId: string,
    mode: SmsGatewayMode,
    baseUrl: string,
    mobileBaseUrl: string | null,
    bundle: SmsGatewaySecretBundle,
    state: SmsGatewayConnectionState,
    now: Date
  ): SmsGatewayConnectionRecord {
    return {
      id: randomUUID(),
      accountId: actor.accountId,
      businessId,
      provider: "android_sms_gateway",
      mode,
      baseUrl,
      mobileBaseUrl,
      credentialEnvelope: this.vault.sealCredentials(bundle),
      credentialVersion: 1,
      credentialRotatedAt: now.toISOString(),
      webhookTokenHash: sha256(bundle.webhookToken),
      state,
      lastHeartbeatAt: state === "connected" ? now.toISOString() : null,
      lastErrorCode: null,
      outgoingEnabled: true,
      incomingEnabled: false,
      allowedSenders: [],
      optedOutRecipients: [],
      retentionDays: 30,
      limits: { ...defaultSmsUsageLimits },
      agentDispatchStoppedAt: null,
      suspendedAt: null,
      createdByUserId: actor.userId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      revokedAt: null
    };
  }

  private async createPairing(
    connection: SmsGatewayConnectionRecord,
    client: AndroidSmsGatewayClient,
    mobileBaseUrl: string,
    knownDeviceIds: string[],
    now: Date
  ) {
    let code;
    try {
      code = await client.issuePairingCode(mobileBaseUrl);
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
    const pairingToken = randomToken();
    const pairing: SmsPairingSessionRecord = {
      id: randomUUID(),
      connectionId: connection.id,
      accountId: connection.accountId,
      pairingTokenHash: sha256(pairingToken),
      status: "pending",
      knownDeviceIds,
      expiresAt: new Date(now.getTime() + pairingLifetimeMs).toISOString(),
      createdAt: now.toISOString(),
      completedAt: null
    };
    await this.deps.repository.insertPairing(pairing);
    return { pairing: this.pairingSummary(pairing, code, now), pairingToken };
  }

  private pairingSummary(
    pairing: SmsPairingSessionRecord,
    code: { code: string; validUntil: string },
    now: Date
  ): SmsGatewayPairingSummary {
    const validUntil = Date.parse(code.validUntil);
    const expiresAt = Math.min(
      Number.isFinite(validUntil) ? validUntil : now.getTime() + 60_000,
      Date.parse(pairing.expiresAt)
    );
    return {
      pairingId: pairing.id,
      code: code.code,
      serverUrl: this.deps.config.privateServerUrl ?? "",
      expiresAt: new Date(expiresAt).toISOString()
    };
  }

  private async requirePairing(
    actor: SmsActor,
    pairingId: string,
    pairingToken: string,
    now: Date
  ) {
    const pairing = await this.deps.repository.getPairing(pairingId);
    if (
      pairing === null ||
      pairing.accountId !== actor.accountId ||
      pairing.pairingTokenHash !== sha256(pairingToken)
    ) {
      throw new Cp2Error(404, "sms_pairing_not_found", "This pairing session is not valid.");
    }
    if (pairing.status !== "pending") {
      throw new Cp2Error(410, "sms_pairing_used", "This pairing session was already used.");
    }
    if (Date.parse(pairing.expiresAt) <= now.getTime()) {
      await this.deps.repository.updatePairing({ ...pairing, status: "expired" });
      throw new Cp2Error(410, "sms_pairing_expired", "Pairing expired. Start again.");
    }
    const connection = await this.deps.repository.getConnection(pairing.connectionId);
    if (
      connection === null ||
      connection.revokedAt !== null ||
      connection.accountId !== actor.accountId
    ) {
      throw new Cp2Error(404, "sms_pairing_not_found", "This pairing session is not valid.");
    }
    return { pairing, connection };
  }

  private async requireConnection(
    actor: SmsActor,
    options: { includePairing?: boolean } = {}
  ): Promise<SmsGatewayConnectionRecord> {
    const connection = await this.deps.repository.findActiveConnection(actor.accountId);
    if (
      connection === null ||
      (connection.state === "pairing" && options.includePairing !== true)
    ) {
      throw new Cp2Error(404, "sms_gateway_not_connected", "Android SMS Gateway is not connected.");
    }
    return connection;
  }

  private async requireOwnedDispatch(
    actor: SmsActor,
    dispatchId: string
  ): Promise<SmsDispatchOutboxRecord> {
    const row = await this.deps.repository.getDispatch(dispatchId);
    if (row === null || row.accountId !== actor.accountId)
      throw new Cp2Error(404, "sms_dispatch_not_found", "SMS not found.");
    return row;
  }

  private async revoke(
    connection: SmsGatewayConnectionRecord,
    actor: SmsActor,
    reason: string,
    now: Date
  ): Promise<void> {
    // Best effort: a disconnect never waits on the gateway. The outcome goes in the audit trail,
    // so a revoke that left webhooks upstream is visible.
    const upstream = await this.releaseUpstream(connection, this.deps.repository, {
      mode: "disconnect"
    });
    // Credentials that cannot be opened (key missing, or a different key) fail the disconnect
    // before anything is written, as before: destroying them would make the upstream cleanup
    // impossible forever without a single call having been made.
    if (upstream.outcome === "retry" && upstream.reason === "credential_key_unavailable")
      throw new Cp2Error(503, "sms_gateway_storage_unconfigured", "SMS gateway is not configured.");
    const revoked: SmsGatewayConnectionRecord = {
      ...connection,
      // The credentials are destroyed below, so no later purge can retry this cleanup; a purge
      // reports such a connection as abandoned upstream instead of claiming it was released.
      upstreamReleasePending: upstream.outcome !== "released",
      state: "disconnected",
      revokedAt: now.toISOString(),
      // Destroy the credentials: a revoked connection can never be used again.
      credentialEnvelope: this.vault.sealCredentials({
        login: "",
        password: "",
        webhookToken: randomToken(),
        signingKey: null
      }),
      webhookTokenHash: sha256(randomToken()),
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(revoked);
    for (const row of await this.deps.repository.listDispatchesForConnection(
      connection.id,
      1_000
    )) {
      if (row.state === "queued" || row.state === "pending_local")
        await this.finish(row, "cancelled", "SMS_CANCELLED", now);
    }
    for (const grant of await this.deps.repository.listGrants(connection.accountId)) {
      if (grant.connectionId === connection.id && grant.revokedAt === null) {
        await this.deps.repository.updateGrant({
          ...grant,
          revokedAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }
    }
    this.cache.delete(connection.accountId);
    this.devicesCache.delete(connection.id);
    await this.audit(
      revoked,
      actor.userId,
      "connection.revoked",
      {
        reason,
        upstream: upstream.outcome,
        upstreamFailure: upstream.outcome === "released" ? null : upstream.reason
      },
      now
    );
  }

  /**
   * Upstream cleanup for one connection: removes Grogoni's webhooks (so the gateway stops posting
   * delivery reports and incoming SMS here), private-mode devices and, with `cancelAccepted`, SMS
   * the gateway accepted but the phone has not sent. Never throws; the outcome says what happened.
   *
   * - `erasure`: stops at the first failure (no point calling a gateway that is down) and at
   *   `deadline`, and caps each call's timeout by the time left, so a dead gateway costs one short
   *   timeout per run rather than one per row.
   * - `disconnect`: the owner's disconnect, best effort as it always was: every step is tried with
   *   the client's normal timeout, whatever failed before it; the first failure is reported.
   */
  private async releaseUpstream(
    connection: SmsGatewayConnectionRecord,
    repository: SmsGatewayRepository,
    options: {
      mode: "erasure" | "disconnect";
      cancelAccepted?: boolean;
      deadline?: number;
      retrying?: boolean;
    }
  ): Promise<SmsUpstreamRelease> {
    const erasure = options.mode === "erasure";
    const deadline = erasure
      ? (options.deadline ?? Date.now() + smsUpstreamReleaseBudgetMs)
      : Number.POSITIVE_INFINITY;
    if (Date.now() > deadline) return { outcome: "retry", reason: "time_budget_exhausted" };
    let bundle: SmsGatewaySecretBundle;
    try {
      bundle = this.vault.openCredentials(connection.credentialEnvelope);
    } catch {
      return { outcome: "retry", reason: "credential_key_unavailable" };
    }
    const client = new AndroidSmsGatewayClient({
      baseUrl: connection.baseUrl,
      login: bundle.login,
      password: bundle.password,
      ...(erasure
        ? {
            timeoutMs: Math.max(
              1_000,
              Math.min(
                options.retrying === true
                  ? smsUpstreamRetryCallTimeoutMs
                  : smsUpstreamCallTimeoutMs,
                deadline - Date.now()
              )
            )
          }
        : {}),
      ...(this.deps.fetcher === undefined ? {} : { fetcher: this.deps.fetcher })
    });
    let firstFailure: SmsUpstreamRelease | null = null;
    /** Runs one call. Returns true to carry on, false to stop (erasure mode after a failure). */
    const attempt = async (
      call: () => Promise<unknown>,
      failure: string,
      tolerated: (status: number) => boolean
    ): Promise<boolean> => {
      if (Date.now() > deadline) {
        firstFailure ??= { outcome: "retry", reason: "time_budget_exhausted" };
        return false;
      }
      try {
        await call();
        return true;
      } catch (error) {
        const status = error instanceof SmsTransportError ? error.httpStatus : null;
        if (status !== null && tolerated(status)) return true;
        // The gateway refuses these credentials: nothing Grogoni does later can clean up there.
        firstFailure ??=
          status === 401 || status === 403
            ? { outcome: "abandon", reason: "credentials_rejected" }
            : { outcome: "retry", reason: failure };
        return !erasure;
      }
    };
    const gone = (status: number) => status === 404;
    let hooks: Awaited<ReturnType<AndroidSmsGatewayClient["listWebhooks"]>> = [];
    const listed = await attempt(
      async () => {
        hooks = await client.listWebhooks();
      },
      "webhook_list_failed",
      () => false
    );
    if (!listed) return firstFailure!;
    const prefix = `grogoni-${connection.id.slice(0, 8)}`;
    for (const hook of hooks.filter((entry) => entry.id.startsWith(prefix)))
      if (!(await attempt(() => client.deleteWebhook(hook.id), "webhook_delete_failed", gone)))
        return firstFailure!;
    if (connection.mode === "private")
      for (const device of await repository.listDevices(connection.id))
        if (
          !(await attempt(
            () => client.deleteDevice(device.upstreamDeviceId),
            "device_delete_failed",
            gone
          ))
        )
          return firstFailure!;
    if (options.cancelAccepted === true) {
      const accepted = (await repository.listDispatchesForConnection(connection.id, 1_000)).filter(
        (row) => row.state === "accepted_by_gateway" && row.providerMessageId !== null
      );
      for (const row of accepted) {
        // Any other 4xx means the message is not cancellable there (unknown, already taken by
        // the phone), like the owner's cancel path treats it: nothing more to do upstream.
        const ok = await attempt(
          () => client.cancelMessage(row.providerMessageId!),
          "message_cancel_failed",
          (status) => status >= 400 && status < 500 && ![401, 403, 429].includes(status)
        );
        if (!ok) return firstFailure!;
        // Recorded, so a later retry does not ask again.
        await repository.updateDispatch({ ...row, state: "cancelled" });
      }
    }
    return firstFailure ?? { outcome: "released" };
  }

  /**
   * Account purge (docs/messaging/android-sms-gateway/security.md#erasure). Releases every live
   * connection upstream, then deletes every companion row the account owns: connections and their
   * devices, pairings and delivery events, the outbox with recipients and text, grants and the
   * audit trail. Works with the companion switched off, since data may predate the switch.
   *
   * Throws SmsErasurePendingError while a connection could not be released yet (the gateway is
   * down, the key is missing): its rows are kept so the next purge can retry, and meanwhile it is
   * frozen (suspended, webhook token rotated). After `smsErasureGiveUpMs`, or when the gateway
   * rejects the credentials, the rows are deleted anyway and the result counts it as abandoned.
   */
  async eraseAccount(
    accountId: string,
    now = new Date(),
    options: { tallyKey?: string } = {}
  ): Promise<SmsErasureResult> {
    const result = await this.erase({ accountId }, now, options.tallyKey);
    if (result.pendingConnections > 0) throw new SmsErasurePendingError(result);
    return result;
  }

  /**
   * Shop purge: the same erasure for connections bound to these shops and rows recorded for
   * them. Does not throw for pending connections: their shops are left for the next run, the
   * others are erased, and `pendingConnections` says how many wait.
   */
  async eraseBusinesses(
    businessIds: Iterable<string>,
    now = new Date()
  ): Promise<SmsErasureResult> {
    const ids = [...new Set(businessIds)];
    if (ids.length === 0) return emptySmsErasure();
    return this.erase({ businessIds: ids }, now);
  }

  /**
   * Starts one purge run's shared time budget for gateway calls. Every erasure until the next
   * call shares it, so a run with many accounts holds the store lock for at most about
   * `budgetMs` of network time; erasures past it stay pending, without calling the gateway.
   * Outside a run (before beginErasureRun or after endErasureRun) each erasure gets its own.
   */
  beginErasureRun(budgetMs = smsUpstreamReleaseBudgetMs): void {
    this.erasureRunDeadline = Date.now() + budgetMs;
  }

  endErasureRun(): void {
    this.erasureRunDeadline = null;
  }

  private erasureRunDeadline: number | null = null;

  /**
   * With `tallyKey` (the deletion request id), the erased counts are added to a durable tally in
   * the same transaction and the result reports the running total, so a deletion proof built
   * from it never reports less than earlier attempts erased, even if their proof was not saved.
   */
  private async erase(
    scope: SmsErasureScope,
    now: Date,
    tallyKey?: string
  ): Promise<SmsErasureResult> {
    const deadline = this.erasureRunDeadline ?? Date.now() + smsUpstreamReleaseBudgetMs;
    // One transaction (a savepoint on Edge): a failing statement rolls back this erasure only.
    // The pending marks are written here too and committed, then the caller may throw.
    const result = await this.deps.repository.inTransaction(async (repository) => {
      let abandoned = 0;
      const pending: SmsGatewayConnectionRecord[] = [];
      for (const connection of await repository.listConnectionsInScope(scope)) {
        if (connection.revokedAt !== null) {
          // Disconnected while the gateway failed: credentials are gone, so it cannot be retried.
          if (connection.upstreamReleasePending === true) abandoned += 1;
          continue;
        }
        const release = await this.releaseUpstream(connection, repository, {
          mode: "erasure",
          cancelAccepted: true,
          deadline,
          // Already failing: a short timeout, so a few dead gateways cannot use up the run's
          // budget and starve connections that were never tried.
          // From day 3 of the window it gets the full timeout again, so a slow but working
          // gateway is still released before the window closes.
          retrying:
            connection.erasurePendingSince != null &&
            now.getTime() - new Date(connection.erasurePendingSince).getTime() <
              smsErasureFullTimeoutAfterMs
        });
        if (release.outcome === "released") continue;
        // Only a real failed call starts (or counts toward) the give-up window. A connection the
        // run had no time left for was not tried, so it never ages toward being abandoned.
        // Without a call there was no attempt: out of time, or no key to open the credentials
        // (missing or wrong secret). Those freeze but never age toward being abandoned.
        const attempted =
          release.outcome === "abandon" ||
          (release.reason !== "time_budget_exhausted" &&
            release.reason !== "credential_key_unavailable");
        const since = connection.erasurePendingSince ?? (attempted ? now.toISOString() : null);
        const expired =
          attempted &&
          since !== null &&
          now.getTime() - new Date(since).getTime() >= smsErasureGiveUpMs;
        if (release.outcome === "abandon" || expired) {
          abandoned += 1;
          continue;
        }
        pending.push(connection);
        await this.freezeForErasure(repository, connection, since, release.reason, now);
      }
      const remaining =
        "accountId" in scope
          ? pending.length === 0
            ? scope
            : null
          : {
              businessIds: scope.businessIds.filter(
                (id) => !pending.some((connection) => connection.businessId === id)
              )
            };
      const counts =
        remaining === null || ("businessIds" in remaining && remaining.businessIds.length === 0)
          ? emptySmsErasure()
          : await repository.eraseScope(remaining);
      const erased = {
        connections: counts.connections,
        dispatches: counts.dispatches,
        grants: counts.grants,
        auditEvents: counts.auditEvents,
        upstreamAbandoned: abandoned
      };
      if (tallyKey === undefined || pending.length > 0)
        return { ...erased, pendingConnections: pending.length };
      const total = await repository.addErasureTally(tallyKey, erased);
      return {
        connections: total.connections ?? 0,
        dispatches: total.dispatches ?? 0,
        grants: total.grants ?? 0,
        auditEvents: total.auditEvents ?? 0,
        upstreamAbandoned: total.upstreamAbandoned ?? 0,
        pendingConnections: 0
      };
    });
    if ("accountId" in scope) this.cache.delete(scope.accountId);
    else
      for (const [accountId, cached] of this.cache)
        if (cached.businessId !== null && scope.businessIds.includes(cached.businessId))
          this.cache.delete(accountId);
    return result;
  }

  /**
   * Stops a connection that awaits upstream cleanup from doing anything: suspended (no sends, no
   * readiness), webhook token rotated (the gateway's posts are refused), queued sends cancelled.
   * Its credentials stay, because the retry needs them to remove the webhooks upstream.
   */
  private async freezeForErasure(
    repository: SmsGatewayRepository,
    connection: SmsGatewayConnectionRecord,
    since: string | null,
    reason: string,
    now: Date
  ): Promise<void> {
    const frozen: SmsGatewayConnectionRecord = {
      ...connection,
      suspendedAt: connection.suspendedAt ?? now.toISOString(),
      webhookTokenHash: sha256(randomToken()),
      erasurePendingSince: since,
      updatedAt: now.toISOString()
    };
    await repository.updateConnection(frozen);
    for (const row of await repository.listDispatchesForConnection(connection.id, 1_000))
      if (row.state === "queued" || row.state === "pending_local")
        await repository.updateDispatch({ ...row, state: "cancelled" });
    this.cache.delete(connection.accountId);
    this.devicesCache.delete(connection.id);
    await repository.appendAudit({
      id: randomUUID(),
      accountId: connection.accountId,
      businessId: connection.businessId,
      connectionId: connection.id,
      actor: "system:erasure",
      action: "erasure.upstream_pending",
      detail: { reason, since },
      occurredAt: now.toISOString()
    });
  }

  private async registerWebhooks(
    connection: SmsGatewayConnectionRecord,
    bundle: SmsGatewaySecretBundle
  ): Promise<void> {
    const publicApiUrl = this.deps.config.publicApiUrl;
    if (publicApiUrl === null) return; // Status then comes from reconciliation polling only.
    const client = this.clientFor({
      baseUrl: connection.baseUrl,
      login: bundle.login,
      password: bundle.password
    });
    const url = `${publicApiUrl.replace(/\/+$/u, "")}/v1/sms-gateway/webhooks/${bundle.webhookToken}`;
    const events = ["sms:sent", "sms:delivered", "sms:failed", "sms:cancelled", "system:ping"];
    if (this.deps.config.incomingSyncEnabled && connection.incomingEnabled)
      events.push("sms:received");
    const prefix = `grogoni-${connection.id.slice(0, 8)}`;
    try {
      for (const hook of await client.listWebhooks()) {
        if (hook.id.startsWith(prefix)) await client.deleteWebhook(hook.id);
      }
      for (const event of events) {
        await client.registerWebhook({
          id: `${prefix}-${event.replace(/[^a-z]/gu, "-")}`.slice(0, 36),
          url,
          event
        });
      }
    } catch (error) {
      throw this.gatewayCp2Error(error);
    }
  }

  private async storeDevices(
    connection: SmsGatewayConnectionRecord,
    upstream: {
      id: string;
      name: string;
      lastSeenAt: string | null;
      disabled: boolean;
      sims: {
        simNumber: number;
        carrierName: string | null;
        phoneNumber: string | null;
        iccid: string | null;
      }[];
    }[],
    _known: string[],
    now: Date
  ): Promise<SmsGatewayDeviceRecord[]> {
    const existing = await this.deps.repository.listDevices(connection.id);
    const records = upstream.map((device, index): SmsGatewayDeviceRecord => {
      const previous = existing.find((candidate) => candidate.upstreamDeviceId === device.id);
      return {
        id: previous?.id ?? randomUUID(),
        connectionId: connection.id,
        upstreamDeviceId: device.id,
        name: device.name,
        lastSeenAt: device.lastSeenAt,
        preferred: previous?.preferred ?? (existing.length === 0 && index === 0),
        disabled: device.disabled,
        sims: device.sims.map((sim) => {
          const iccidHash = sim.iccid === null ? null : sha256(sim.iccid);
          const prior = previous?.sims.find((candidate) => candidate.simNumber === sim.simNumber);
          // A different ICCID in the same slot is a SIM swap: its usage must be chosen again.
          const swapped =
            prior !== undefined &&
            prior.iccidHash !== null &&
            iccidHash !== null &&
            prior.iccidHash !== iccidHash;
          return {
            simNumber: sim.simNumber,
            carrierName: sim.carrierName,
            phoneNumberHint:
              sim.phoneNumber === null ? null : sim.phoneNumber.replace(/\D/gu, "").slice(-4),
            iccidHash,
            usage: swapped ? null : (prior?.usage ?? null),
            available: true
          };
        }),
        createdAt: previous?.createdAt ?? now.toISOString(),
        updatedAt: now.toISOString()
      };
    });
    // SIMs that disappeared stay listed as unavailable so a paused message can explain why.
    for (const record of records) {
      const previous = existing.find(
        (candidate) => candidate.upstreamDeviceId === record.upstreamDeviceId
      );
      for (const sim of previous?.sims ?? []) {
        if (!record.sims.some((candidate) => candidate.simNumber === sim.simNumber))
          record.sims.push({ ...sim, available: false });
      }
    }
    if (records.length > 0 && !records.some((record) => record.preferred))
      records[0]!.preferred = true;
    await this.deps.repository.replaceDevices(connection.id, records);
    this.devicesCache.set(connection.id, { at: now.getTime(), devices: records });
    return records;
  }

  private async devicesFor(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<SmsGatewayDeviceRecord[]> {
    const cached = this.devicesCache.get(connection.id);
    if (cached !== undefined && now.getTime() - cached.at < deviceRefreshMs) return cached.devices;
    await this.refreshDevicesQuietly(connection, now);
    return (
      this.devicesCache.get(connection.id)?.devices ??
      (await this.deps.repository.listDevices(connection.id))
    );
  }

  private async refreshDevicesQuietly(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<void> {
    if (connection.revokedAt !== null) return;
    try {
      const devices = await this.providerForConnection(connection).listDevices();
      await this.storeDevices(connection, devices, [], now);
      await this.markConnectionHealthy(connection, now);
    } catch (error) {
      const stored = await this.deps.repository.listDevices(connection.id);
      this.devicesCache.set(connection.id, { at: now.getTime(), devices: stored });
      if (error instanceof SmsTransportError) {
        await this.setConnectionState(
          connection,
          error.code === "SMS_GATEWAY_AUTH_FAILED"
            ? "reauthentication_required"
            : "gateway_unavailable",
          error.code,
          now
        );
      }
    }
  }

  private async markConnectionHealthy(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<void> {
    const current = (await this.deps.repository.getConnection(connection.id)) ?? connection;
    if (current.revokedAt !== null || current.state === "pairing") return;
    const healed =
      current.state === "gateway_unavailable" ||
      current.state === "reauthentication_required" ||
      current.state === "permission_revoked";
    if (
      !healed &&
      current.lastHeartbeatAt !== null &&
      now.getTime() - Date.parse(current.lastHeartbeatAt) < 60_000
    )
      return;
    const updated = {
      ...current,
      state: healed ? ("connected" as const) : current.state,
      lastHeartbeatAt: now.toISOString(),
      lastErrorCode: healed ? null : current.lastErrorCode,
      updatedAt: now.toISOString()
    };
    await this.deps.repository.updateConnection(updated);
    this.cache.set(updated.accountId, updated);
  }

  private async setConnectionState(
    connection: SmsGatewayConnectionRecord,
    state: SmsGatewayConnectionState,
    code: string,
    now: Date
  ): Promise<void> {
    const current = (await this.deps.repository.getConnection(connection.id)) ?? connection;
    if (current.revokedAt !== null || current.state === state) return;
    const updated = { ...current, state, lastErrorCode: code, updatedAt: now.toISOString() };
    await this.deps.repository.updateConnection(updated);
    this.cache.set(updated.accountId, updated);
  }

  /** Stored state plus device liveness; a connected gateway whose phones are all silent is offline. */
  private effectiveState(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): SmsGatewayConnectionState {
    if (connection.revokedAt !== null) return "disconnected";
    if (connection.state !== "connected") return connection.state;
    const devices = this.devicesCache.get(connection.id)?.devices ?? [];
    if (devices.length === 0) return "connected";
    const online = devices.some(
      (device) =>
        !device.disabled &&
        device.lastSeenAt !== null &&
        now.getTime() - Date.parse(device.lastSeenAt) < deviceOnlineWindowMs
    );
    return online ? "connected" : "device_offline";
  }

  private preferredDevice(
    connection: SmsGatewayConnectionRecord
  ): SmsGatewayDeviceRecord | undefined {
    const devices = this.devicesCache.get(connection.id)?.devices ?? [];
    return devices.find((device) => device.preferred) ?? devices[0];
  }

  private async summarize(
    connection: SmsGatewayConnectionRecord,
    now: Date
  ): Promise<SmsGatewayConnectionSummary> {
    const devices =
      this.devicesCache.get(connection.id)?.devices ??
      (await this.deps.repository.listDevices(connection.id));
    const state = this.effectiveState(connection, now);
    return {
      id: connection.id,
      provider: "android_sms_gateway",
      mode: connection.mode,
      state,
      businessId: connection.businessId,
      createdAt: connection.createdAt,
      lastHeartbeatAt: connection.lastHeartbeatAt,
      devices: devices.map((device) => toDeviceSummary(device, now)),
      preferences: {
        outgoingEnabled: connection.outgoingEnabled,
        incomingEnabled: connection.incomingEnabled,
        allowedSenders: connection.allowedSenders,
        retentionDays: connection.retentionDays
      },
      agentDispatchStopped: connection.agentDispatchStoppedAt !== null,
      recoveryAction: recoveryFor(state, devices)
    };
  }

  private async safeUrl(raw: string, operatorConfigured: boolean): Promise<string> {
    try {
      const allowedHosts = operatorConfigured ? undefined : this.deps.config.allowedGatewayHosts;
      const url = await assertSafeGatewayUrl(raw, {
        ...(allowedHosts === undefined ? {} : { allowedHosts }),
        ...(this.deps.resolveHost === undefined ? {} : { resolve: this.deps.resolveHost })
      });
      return url.toString().replace(/\/+$/u, "");
    } catch (error) {
      if (error instanceof GatewayUrlError) throw new Cp2Error(400, error.code, error.message);
      throw new Cp2Error(503, "sms_gateway_unavailable", "The SMS gateway cannot be reached.");
    }
  }

  private clientFor(input: {
    baseUrl: string;
    login: string;
    password: string;
  }): AndroidSmsGatewayClient {
    return new AndroidSmsGatewayClient({
      ...input,
      ...(this.deps.fetcher === undefined ? {} : { fetcher: this.deps.fetcher })
    });
  }

  private providerFor(credentials: {
    mode: SmsGatewayMode;
    baseUrl: string;
    login: string;
    password: string;
  }): AndroidSmsGatewayProvider {
    return new AndroidSmsGatewayProvider(credentials, this.deps.fetcher);
  }

  private providerForConnection(connection: SmsGatewayConnectionRecord): AndroidSmsGatewayProvider {
    const bundle = this.vault.openCredentials(connection.credentialEnvelope);
    return this.providerFor({
      mode: connection.mode,
      baseUrl: connection.baseUrl,
      login: bundle.login,
      password: bundle.password
    });
  }

  private gatewayCp2Error(error: unknown): Cp2Error {
    if (error instanceof Cp2Error) return error;
    if (error instanceof SmsTransportError) {
      return error.code === "SMS_GATEWAY_AUTH_FAILED"
        ? new Cp2Error(
            401,
            "sms_gateway_auth_failed",
            "Android SMS Gateway rejected the credentials."
          )
        : new Cp2Error(
            503,
            "sms_gateway_unavailable",
            "The SMS gateway cannot be reached. Try again shortly.",
            true
          );
    }
    return new Cp2Error(
      503,
      "sms_gateway_unavailable",
      "The SMS gateway cannot be reached. Try again shortly.",
      true
    );
  }

  private async audit(
    connection: SmsGatewayConnectionRecord,
    actor: string,
    action: string,
    detail: Record<string, string | number | boolean | null>,
    now: Date
  ): Promise<void> {
    await this.deps.repository.appendAudit({
      id: randomUUID(),
      accountId: connection.accountId,
      businessId: connection.businessId,
      connectionId: connection.id,
      actor,
      action,
      detail,
      occurredAt: now.toISOString()
    });
  }
}

function toDeviceSummary(device: SmsGatewayDeviceRecord, now: Date): SmsGatewayDeviceSummary {
  return {
    id: device.id,
    name: device.name,
    lastSeenAt: device.lastSeenAt,
    online:
      !device.disabled &&
      device.lastSeenAt !== null &&
      now.getTime() - Date.parse(device.lastSeenAt) < deviceOnlineWindowMs,
    preferred: device.preferred,
    disabled: device.disabled,
    sims: device.sims.map((sim) => ({
      simNumber: sim.simNumber,
      carrierName: sim.carrierName,
      phoneNumberHint: sim.phoneNumberHint,
      usage: sim.usage,
      available: sim.available
    }))
  };
}

function recoveryFor(
  state: SmsGatewayConnectionState,
  devices: SmsGatewayDeviceRecord[]
): SmsGatewayRecoveryAction | null {
  switch (state) {
    case "not_connected":
    case "disconnected":
      return "connect";
    case "installation_required":
      return "install_companion";
    case "permission_required":
    case "permission_revoked":
      return "grant_permissions";
    case "pairing":
      return "enter_pairing_code";
    case "device_offline":
      return "open_companion";
    case "gateway_unavailable":
      return "retry_later";
    case "reauthentication_required":
      return "reconnect";
    case "connected":
      return devices.some(
        (device) => device.sims.length > 1 && !device.sims.some((sim) => sim.usage === "business")
      )
        ? "choose_sim"
        : null;
  }
}

function header(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Kenyan local formats (07…, 01…, 254…) and international E.164. */
export function normalizeSmsPhone(raw: string): string {
  const trimmed = raw.trim();
  const result =
    trimmed.startsWith("+") || trimmed.startsWith("00")
      ? normalizeInternationalPhoneInput(trimmed)
      : normalizePhoneInput({
          rawInput: trimmed,
          selectedCountry: "KE",
          selectedCallingCode: "254"
        });
  if (!result.valid)
    throw new ChannelGatewayError("SMS_SEND_FAILED", "Enter a valid telephone number.");
  return result.e164;
}

/** Agent sends carry `sms-agent:<grantId>:<category>:<agentId>:<actionId>` as idempotency key. */
export function agentIdempotencyKey(input: {
  grantId: string;
  category: SmsMessageCategory;
  agentId: string;
  actionId: string;
}): string {
  return `sms-agent:${input.grantId}:${input.category}:${encodeURIComponent(input.agentId)}:${input.actionId}`.slice(
    0,
    200
  );
}

function parseAgentIdempotencyKey(
  key: string
): { grantId: string; category: SmsMessageCategory; agentId: string | null } | null {
  if (!key.startsWith("sms-agent:")) return null;
  const [, grantId, category, agentId] = key.split(":");
  if (
    grantId === undefined ||
    category === undefined ||
    !(smsMessageCategories as readonly string[]).includes(category)
  ) {
    throw new ChannelGatewayError(
      "CHANNEL_INITIATION_NOT_ALLOWED",
      "Agent SMS authorization is malformed."
    );
  }
  return {
    grantId,
    category: category as SmsMessageCategory,
    agentId: agentId === undefined ? null : decodeURIComponent(agentId)
  };
}

export { canonicalMessageStatus };
