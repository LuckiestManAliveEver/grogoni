import { computerWorkerFromEnvironment } from "./computer-runtime/client.js";
import { type RuntimeModelProviderName } from "@grogoni/shared-types";
import { createMetrics, type Metrics } from "@grogoni/observability";
import { Pool } from "pg";
import { buildApi } from "./app.js";
import {
  createPostgresVoiceUsage,
  meterVoiceTranscriber,
  readVoiceDailyLimits
} from "./cp2/voice/voice-usage.js";
import { createVoiceServices } from "./cp2/voice/voice-speech.js";
import { createPostgresBusinessTaskStore } from "./cp2/domains/agent-runtime/business-task-store.js";
import { createInventoryTaskController } from "./cp2/domains/agent-runtime/inventory-task-controller.js";
import { readEnvironment, shouldInitializeOllama } from "./config.js";
import { createOpenRouterRuntime } from "./inference/openrouter-runtime.js";
import { buildPgPoolConfig } from "./db-pool-config.js";
import { guardPgPoolErrors } from "./pg-pool-errors.js";
import {
  DEFAULT_DATABASE_STARTUP_RETRY,
  retryDatabaseStartup,
  retryInBackground,
  transientReason
} from "./db-startup-retry.js";
import { positiveIntegerFromEnv } from "@grogoni/resource-control";
import {
  createOllamaInferenceClient,
  createOllamaModelAdapter,
  type ModelRuntimeAdapter
} from "./inference/model-runtime.js";
import {
  createLocalModelAdapterResolver,
  createOllamaModelCatalog
} from "./inference/ollama-model-catalog.js";
import { OwnerNodeBroker } from "./inference/owner-node-broker.js";
import { readInferenceEnvironment } from "./inference/providers/environment.js";
import { createInferencePlatform } from "./inference/providers/platform.js";
import {
  assertInferenceSchema,
  createPostgresInferenceRepositories
} from "./inference/providers/postgres-repositories.js";
import { createMemoryInferenceRepositories } from "./inference/providers/repositories.js";
import { createMemoryRequestRateLimiter } from "./inference/providers/usage-policy.js";
import {
  startAccountDeletionRunner,
  type AccountDeletionRunner
} from "./cp2/account-deletion-runner.js";
import {
  startConversationRecycleBinRunner,
  type ConversationRecycleBinRunner
} from "./cp2/conversation-recycle-bin-runner.js";
import {
  startAgentOwnerCorrectionRetentionRunner,
  type AgentOwnerCorrectionRetentionRunner
} from "./cp2/agent-owner-correction-retention-runner.js";
import {
  startRuntimeExperienceRetentionRunner,
  type RuntimeExperienceRetentionRunner
} from "./cp2/runtime-experience-retention-runner.js";
import { readAccountDeletionProcessors } from "./cp2/account-deletion-processors.js";
import { createPostgresCp2Store } from "./cp2/postgres-store.js";
import { RETIRED_EXECUTION_FABRIC_TABLES } from "./cp2/retired-execution-fabric-tables.js";
import { RETIRED_LEGACY_BINDING_TABLES } from "./cp2/retired-legacy-binding-tables.js";
import { readBuildManifest } from "./build-manifest.js";
import { createNodeGuestIntentService } from "./guest-intent/node-route.js";
import { createCp2Store } from "./cp2/store.js";
import {
  logSystemShopProvision,
  systemShopProvisioningEnabled
} from "./cp2/domains/system-shop/provisioning.js";
import { createWebPushSender, readWebPushConfiguration } from "./cp2/push.js";
import { createEmailProviderFromEnvironment } from "./cp2/email-provider.js";
import { createNetworkInviteSenderFromEnvironment } from "./cp2/network-invite-provider.js";
import {
  startNotificationDeliveryRunner,
  type NotificationDeliveryRunner
} from "./cp2/notification-delivery-runner.js";
import {
  startConnectedMailboxSyncRunner,
  type ConnectedMailboxSyncRunner
} from "./cp2/connected-mailbox-sync-runner.js";
import {
  startGrogoniIdCooldownRunner,
  type GrogoniIdCooldownRunner
} from "./cp2/grogoniid-cooldown-runner.js";
import { createBinaryUploadPipelineFromEnvironment } from "./cp2/binary-upload-pipeline.js";
import { createChannelGatewayFromEnvironment } from "./messaging/channel-gateway.js";
import { createEmailMailboxProviderClient } from "./messaging/email-provider-client.js";
import { createIntervalRunner, type IntervalRunner } from "./cp2/interval-runner.js";
import {
  createInMemorySmsGatewayRepository,
  createPostgresSmsGatewayRepository,
  readSmsGatewayConfig,
  smsGatewayDatabaseFromPool,
  SmsGatewayService
} from "./messaging/sms-gateway/index.js";
import {
  assertFulfillmentSchema,
  createPostgresFulfillmentService,
  fulfillmentDepsFromStore,
  type FulfillmentService
} from "./cp2/domains/fulfillment/service.js";

const config = readEnvironment();
// First measure: memory, CPU, and event-loop lag come from prom-client's Node defaults for free;
// HTTP/DB/model latency percentiles are computed at query time via histogram_quantile() over the
// histograms instrumented below. See docs/observability.md and docs/single-instance-store-ceiling.md
// ("monitor process RSS in production" - step 1 of that doc's recommended path).
const metrics = createMetrics({ serviceName: "api" });

const modelRuntimeAdapters = new Map<string, ModelRuntimeAdapter>();
let primaryInferenceAdapter: ModelRuntimeAdapter | undefined;
const client = shouldInitializeOllama(config.platformDefaultRuntime.executionTarget)
  ? createOllamaInferenceClient({
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
      timeoutMs: config.inferenceTimeoutMs
    })
  : undefined;
if (client !== undefined) {
  const adapter = instrumentModelAdapter(
    createOllamaModelAdapter({
      modelId: "smollm2-360m",
      ollamaModel: config.ollamaModel,
      client
    }),
    metrics
  );
  modelRuntimeAdapters.set("local:smollm2-360m", adapter);
}
const openRouterRuntime = createOpenRouterRuntime();
primaryInferenceAdapter =
  openRouterRuntime.resolve({
    modelId: config.platformDefaultRuntime.modelId,
    executionTarget: config.platformDefaultRuntime.executionTarget
  }) ??
  modelRuntimeAdapters.get(
    `${config.platformDefaultRuntime.executionTarget}:${config.platformDefaultRuntime.modelId}`
  );
// Every other model installed in Ollama is listed in the model tab and served on demand, so a shop
// switches models by picking one from the list - no restart or configuration change.
const localModelCatalog =
  client === undefined
    ? undefined
    : createOllamaModelCatalog({
        client,
        excludeTags: [config.ollamaModel],
        log: (event, fields) => console.log({ event, ...fields })
      });
// Not awaited: a slow or stopped Ollama must never delay boot; the list fills in when it answers.
void localModelCatalog?.refresh();
const localModelCatalogRefresh =
  localModelCatalog === undefined
    ? undefined
    : setInterval(() => void localModelCatalog.refresh(), 30_000);
localModelCatalogRefresh?.unref();
const localModelRuntimeAdapterResolver = createLocalModelAdapterResolver({
  registered: modelRuntimeAdapters,
  catalog: localModelCatalog ?? { ollamaTagFor: () => undefined },
  createAdapter: (input) =>
    instrumentModelAdapter(
      createOllamaModelAdapter({
        modelId: input.modelId,
        ollamaModel: input.ollamaTag,
        client: createOllamaInferenceClient({
          baseUrl: config.ollamaBaseUrl,
          model: input.ollamaTag,
          timeoutMs: config.inferenceTimeoutMs
        })
      }),
      metrics
    )
});
const modelRuntimeAdapterResolver: typeof localModelRuntimeAdapterResolver = (input) =>
  openRouterRuntime.resolve(input) ?? localModelRuntimeAdapterResolver(input);
const cp2StoreMode = process.env.CP2_STORE?.trim().toLowerCase();
const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const webPushConfiguration = readWebPushConfiguration();
const pushNotificationSender =
  webPushConfiguration === null ? undefined : createWebPushSender(webPushConfiguration);
const emailProvider = createEmailProviderFromEnvironment();
const messageWebBaseUrl = (process.env.WEB_PUBLIC_URL ?? "https://grogoni.com").trim();
const accountDeletionProcessors = readAccountDeletionProcessors();
const networkInviteSender = createNetworkInviteSenderFromEnvironment();
const binaryUploadPipeline = createBinaryUploadPipelineFromEnvironment();
const channelGateway = createChannelGatewayFromEnvironment();
const emailMailboxProviderClient = createEmailMailboxProviderClient();
const ownerNodeSigningSecret = process.env.INFERENCE_JOB_SIGNING_SECRET?.trim() ?? "";
if (config.inferenceOwnerNodeEnabled && ownerNodeSigningSecret.length < 32) {
  throw new Error(
    "INFERENCE_JOB_SIGNING_SECRET must contain at least 32 characters when owner-node inference is enabled."
  );
}
const ownerNodeBroker =
  !config.inferenceOwnerNodeEnabled || ownerNodeSigningSecret.length < 32
    ? undefined
    : new OwnerNodeBroker({
        signingSecret: ownerNodeSigningSecret,
        jobTimeoutMs: config.inferenceJobTimeoutMs
      });

if (process.env.NODE_ENV === "production" && cp2StoreMode !== "memory" && databaseUrl === "") {
  throw new Error("DATABASE_URL is required in production unless CP2_STORE=memory is explicit.");
}

const shouldUsePostgresStore =
  cp2StoreMode === "postgres" || (cp2StoreMode !== "memory" && databaseUrl !== "");

// Multi-provider inference router (docs/architecture/multi-provider-inference-implementation.md).
// Environment variables configure Grogoni-managed providers/credentials only; BYOK keys, provider
// overrides, usage telemetry and budgets are Postgres-authoritative on the module's own pool, the
// same own-pool shape corridor fulfillment uses. No provider is required to boot: with nothing
// configured, provider-routed models simply report CREDENTIAL_MISSING / unconfigured.
const inferenceEnvironment = readInferenceEnvironment(process.env);
// A flaky resolver or a Neon compute waking from suspend must not crash boot (db-startup-retry.ts).
const databaseStartupRetry = {
  ...DEFAULT_DATABASE_STARTUP_RETRY,
  maxAttempts: positiveIntegerFromEnv(
    "DB_STARTUP_MAX_ATTEMPTS",
    DEFAULT_DATABASE_STARTUP_RETRY.maxAttempts
  )
};
let inferencePool: Pool | undefined;
if (shouldUsePostgresStore) {
  inferencePool = new Pool(
    buildPgPoolConfig(config.databaseUrl, {
      max: positiveIntegerFromEnv("DB_INFERENCE_POOL_MAX", 2)
    })
  );
  metrics.instrumentPgPool(inferencePool, { poolName: "inference" });
  // pg-pool emits "error" when an idle client's connection dies (network reset, Neon compute
  // restart); without a listener that is an unhandled 'error' event and the process exits.
  guardPgPoolErrors(inferencePool, (error) => {
    console.error("Unexpected PostgreSQL inference pool error.", error);
  });
  const schemaPool = inferencePool;
  await retryDatabaseStartup(
    "inference_schema",
    () => assertInferenceSchema(schemaPool),
    databaseStartupRetry
  );
}
const inferencePlatform = createInferencePlatform({
  environment: inferenceEnvironment,
  repositories:
    inferencePool === undefined
      ? createMemoryInferenceRepositories()
      : createPostgresInferenceRepositories(inferencePool),
  metrics,
  rateLimiter: createMemoryRequestRateLimiter(),
  // Callers pass already-redacted fields (inference-router.ts runs redactRecord first).
  log: (event, fields) => console.log({ event, ...fields })
});
// Background retries for boot work that may finish after startup; stopped on shutdown, and never
// started once shutdown has begun.
let backgroundRetriesStopped = false;
let stopInferenceRefreshRetry: (() => void) | undefined;
const backgroundRetry = { initialDelayMs: 5_000, maxDelayMs: 60_000 };
// Loads the DB-configured providers. Boot may continue without them, but never silently for good:
// once the startup retries are exhausted the refresh keeps retrying in the background.
await retryDatabaseStartup(
  "inference_refresh",
  () => inferencePlatform.refresh(),
  databaseStartupRetry
).catch((error: unknown) => {
  console.error({
    event: "inference.provider_refresh_failed",
    reason: error instanceof Error ? error.name : "unknown",
    code: transientReason(error) ?? (error as { code?: unknown } | null)?.code ?? null
  });
  if (backgroundRetriesStopped) return;
  stopInferenceRefreshRetry = retryInBackground(
    "inference_refresh",
    () => inferencePlatform.refresh(),
    backgroundRetry
  );
});
const computerWorkerClient = computerWorkerFromEnvironment();
const cp2StoreOptions = {
  ...(computerWorkerClient ? { computerWorkerClient } : {}),
  channelGateway,
  emailMailboxProviderClient,
  metrics,
  modelRuntimeAdapterResolver,
  ...(localModelCatalog === undefined ? {} : { localModelCatalog }),
  inferencePlatform,
  platformDefaultRuntime: config.platformDefaultRuntime,
  ...(pushNotificationSender === undefined ? {} : { pushNotificationSender }),
  messageEmailNotificationSender:
    emailProvider.sendEncryptedMessageNotification.bind(emailProvider),
  ...(networkInviteSender === undefined ? {} : { networkInviteSender }),
  messageWebBaseUrl,
  workspaceDeliveryMaxFileBytes: config.workspaceDeliveryMaxFileBytes,
  ...(config.workspaceRoot === "" ? {} : { workspaceRoot: config.workspaceRoot }),
  ...(accountDeletionProcessors.length === 0 ? {} : { accountDeletionProcessors })
};

// Runtime resources remain provider-neutral and independently swappable. Deployments that promise
// zero-setup AI set INFERENCE_REQUIRED=true, making /health/ready fail unless the configured
// default model's provider answers successfully.
// Corridor fulfillment is Postgres-authoritative (docs/architecture/corridor-fulfillment.md §5):
// its own instrumented pool, per-request transactions, and no participation in the in-memory
// snapshot. Memory mode gets no service, so its routes answer 503 fulfillment_requires_postgres.
// Its schema check runs alongside CP2 store hydration and is awaited before the service is built.
let fulfillmentPool: Pool | undefined;
let fulfillmentSchemaCheck: Promise<unknown> = Promise.resolve(null);
if (shouldUsePostgresStore) {
  fulfillmentPool = new Pool(
    buildPgPoolConfig(config.databaseUrl, {
      max: positiveIntegerFromEnv("DB_FULFILLMENT_POOL_MAX", 3)
    })
  );
  metrics.instrumentPgPool(fulfillmentPool, { poolName: "fulfillment" });
  // pg-pool emits "error" when an idle client's connection dies (network reset, Neon compute
  // restart); without a listener that is an unhandled 'error' event and the process exits.
  guardPgPoolErrors(fulfillmentPool, (error) => {
    console.error("Unexpected PostgreSQL fulfillment pool error.", error);
  });
  const schemaPool = fulfillmentPool;
  fulfillmentSchemaCheck = retryDatabaseStartup(
    "fulfillment_schema",
    () => assertFulfillmentSchema(schemaPool),
    databaseStartupRetry
  ).then(
    () => null,
    (error: unknown) => error
  );
}
const voiceUsage = fulfillmentPool
  ? createPostgresVoiceUsage(fulfillmentPool, readVoiceDailyLimits(process.env))
  : undefined;
const voiceNoteProvider = voiceUsage ? createVoiceServices(process.env).transcriber : undefined;
const meteredVoiceNoteProvider =
  voiceUsage && voiceNoteProvider
    ? meterVoiceTranscriber(voiceNoteProvider, voiceUsage)
    : undefined;
const cp2Store = await createCp2StoreOrExplainSchemaFailure();
// Jane's Shop, the marketplace demo shop the Marketplace Agent runs (domains/system-shop). The
// Node store holds the full snapshot, so "absent" here really means absent.
if (systemShopProvisioningEnabled()) {
  logSystemShopProvision(cp2Store.provisionSystemShop(), "node");
}
// Cp2Store attaches its database-backed model catalog to the provider router during construction.
// Resolve the default only after that late binding, otherwise a provider-routed default appears
// disabled to readiness even though both its catalog model and provider are configured.
primaryInferenceAdapter ??= inferencePlatform.adapterFor({
  modelId: config.platformDefaultRuntime.modelId,
  executionTarget: config.platformDefaultRuntime.executionTarget
});
let fulfillmentService: FulfillmentService | undefined;
if (fulfillmentPool !== undefined) {
  const fulfillmentSchemaError = await fulfillmentSchemaCheck;
  if (fulfillmentSchemaError !== null) throw fulfillmentSchemaError;
  fulfillmentService = createPostgresFulfillmentService({
    pool: fulfillmentPool,
    deps: fulfillmentDepsFromStore(cp2Store),
    idempotencyRetentionHours: positiveIntegerFromEnv(
      "FULFILLMENT_IDEMPOTENCY_RETENTION_HOURS",
      24
    ),
    deliverOutboxEvent: (event) => cp2Store.deliverFulfillmentNotification(event)
  });
  // Orders enter fulfillment when they become deliverable (docs/architecture/corridor-fulfillment.md
  // §5.3). The reconciler runner below catches any intake this misses.
  const intakeService = fulfillmentService;
  cp2Store.setFulfillmentIntakeListener((input) => intakeService.intakeOrder(input));
  // A member who leaves or loses the delivery role is released from their open trips (§16).
  cp2Store.setMembershipChangedListener((input) => intakeService.releaseDriverAssignments(input));
}
const inventoryTaskController =
  fulfillmentPool === undefined
    ? undefined
    : createInventoryTaskController(
        cp2Store,
        (work) => work(fulfillmentPool!),
        async () => {
          if (!isFlushableStore(cp2Store))
            throw new Error("Durable runtime persistence is unavailable.");
          await cp2Store.flush();
        }
      );
if (inventoryTaskController) cp2Store.setInventoryTaskController(inventoryTaskController);
if (!fulfillmentPool && (process.env.VOICE_DAILY_SECONDS || process.env.VOICE_DAILY_CHARACTERS))
  throw new Error("Daily voice quotas require a PostgreSQL usage store.");
// Android SMS Gateway companion (docs/messaging/android-sms-gateway/deployment.md). Disabled
// unless SMS_GATEWAY_ENABLED=true. Reuses the existing Postgres pool; provisions nothing.
const smsGatewayConfig = readSmsGatewayConfig(process.env);
const smsGateway = new SmsGatewayService({
  config: smsGatewayConfig,
  repository:
    fulfillmentPool === undefined
      ? createInMemorySmsGatewayRepository()
      : createPostgresSmsGatewayRepository(smsGatewayDatabaseFromPool(fulfillmentPool))
});
if (smsGatewayConfig.enabled) {
  if (fulfillmentPool === undefined && process.env.NODE_ENV === "production") {
    throw new Error("The SMS gateway companion requires the PostgreSQL store in production.");
  }
  await smsGateway.refresh();
}
const apiOptions = {
  allowedCorsOrigins: config.allowedCorsOrigins,
  bodyLimit: Math.max(
    15_000_000,
    Math.ceil((config.workspaceDeliveryMaxFileBytes * 4) / 3) + 1_000_000
  ),
  inferenceRequired: config.inferenceRequired,
  metrics,
  guestIntent: createNodeGuestIntentService(process.env),
  ...(config.metricsAuthToken === "" ? {} : { metricsAuthToken: config.metricsAuthToken }),
  cp2: {
    store: cp2Store,
    smsGateway,
    ...(voiceUsage === undefined ? {} : { voiceUsage }),
    queuedAgentTurns: shouldUsePostgresStore,
    ...(inventoryTaskController === undefined ? {} : { inventoryTaskController }),
    ...(fulfillmentPool === undefined
      ? {}
      : {
          businessTaskStore: createPostgresBusinessTaskStore(fulfillmentPool, (input) =>
            cp2Store.authorizeBusinessPermission(input)
          )
        }),
    emailProvider,
    webPublicUrl: messageWebBaseUrl,
    telegramBotUsername: "",
    ...(ownerNodeBroker === undefined ? {} : { ownerNodeBroker }),
    ...(binaryUploadPipeline === undefined ? {} : { binaryUploadPipeline }),
    ...(fulfillmentService === undefined ? {} : { fulfillmentService }),
    ...(webPushConfiguration === null ? {} : { vapidPublicKey: webPushConfiguration.publicKey })
  }
};
const app = buildApi(
  isHealthyStore(cp2Store)
    ? {
        ...apiOptions,
        databaseHealth: () => cp2Store.health(),
        ...(hasInferenceDiagnostic()
          ? { agentRuntimeDiagnostic: (runInference: boolean) => runtimeDiagnostic(runInference) }
          : {}),
        ...(isFlushableStore(cp2Store) ? { mutationPersistenceFlush: () => cp2Store.flush() } : {})
      }
    : {
        ...apiOptions,
        ...(hasInferenceDiagnostic()
          ? { agentRuntimeDiagnostic: (runInference: boolean) => runtimeDiagnostic(runInference) }
          : {}),
        ...(isFlushableStore(cp2Store) ? { mutationPersistenceFlush: () => cp2Store.flush() } : {})
      }
);

const buildManifest = readBuildManifest();
app.log.info(
  {
    event: "runtime_schema_boot",
    runtimeArchitecture: "native",
    store: shouldUsePostgresStore ? "postgres" : "memory",
    schemaCompatibility: "verified",
    redisConfigured: false,
    ...(buildManifest === null
      ? {}
      : { gitCommitSha: buildManifest.gitCommitSha, buildTimestamp: buildManifest.buildTimestamp })
  },
  "Runtime schema boot diagnostic."
);

let accountDeletionRunner: AccountDeletionRunner | null = null;
let notificationDeliveryRunner: NotificationDeliveryRunner | null = null;
let connectedMailboxSyncRunner: ConnectedMailboxSyncRunner | null = null;
let grogoniIdCooldownRunner: GrogoniIdCooldownRunner | null = null;
let conversationRecycleBinRunner: ConversationRecycleBinRunner | null = null;
let agentOwnerCorrectionRetentionRunner: AgentOwnerCorrectionRetentionRunner | null = null;
let runtimeExperienceRetentionRunner: RuntimeExperienceRetentionRunner | null = null;
let fulfillmentIdempotencyRetentionRunner: IntervalRunner<number> | null = null;
let fulfillmentIntakeReconcileRunner: IntervalRunner<{
  takenIn: number;
  orphaned: number;
  failed: number;
}> | null = null;
let fulfillmentDispatchEvaluationRunner: IntervalRunner<{
  evaluated: number;
  skipped: number;
  failed: number;
}> | null = null;
let fulfillmentOutboxRunner: IntervalRunner<{ delivered: number; failed: number }> | null = null;
let smsGatewayDispatchRunner: IntervalRunner<number> | null = null;
let smsGatewayRetentionRunner: IntervalRunner<number> | null = null;
const connectedMailboxSyncIntervalMs = readOptionalPositiveInteger(
  process.env.CONNECTED_MAILBOX_SYNC_INTERVAL_MS
);
const grogoniIdCooldownIntervalMs = readOptionalPositiveInteger(
  process.env.GROGONI_ID_COOLDOWN_RUNNER_INTERVAL_MS
);
const grogoniIdCooldownMs = readOptionalPositiveInteger(process.env.GROGONI_ID_COOLDOWN_MS);
app.addHook("onClose", async () => {
  backgroundRetriesStopped = true;
  stopInferenceRefreshRetry?.();
  clearInterval(localModelCatalogRefresh);
  await grogoniIdCooldownRunner?.stop();
  await connectedMailboxSyncRunner?.stop();
  await notificationDeliveryRunner?.stop();
  await accountDeletionRunner?.stop();
  await conversationRecycleBinRunner?.stop();
  await agentOwnerCorrectionRetentionRunner?.stop();
  await runtimeExperienceRetentionRunner?.stop();

  await fulfillmentIdempotencyRetentionRunner?.stop();
  await fulfillmentIntakeReconcileRunner?.stop();
  await fulfillmentDispatchEvaluationRunner?.stop();
  await fulfillmentOutboxRunner?.stop();
  await smsGatewayDispatchRunner?.stop();
  await smsGatewayRetentionRunner?.stop();
  await fulfillmentPool?.end();
  await inferencePool?.end();
  if (isClosableStore(cp2Store)) {
    await cp2Store.close();
  }
});

if (process.env.ENABLE_CONNECTED_MAILBOX_SYNC_RUNNER !== "false") {
  connectedMailboxSyncRunner = startConnectedMailboxSyncRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    ...(connectedMailboxSyncIntervalMs === undefined
      ? {}
      : { intervalMs: connectedMailboxSyncIntervalMs }),
    onResult: (result) => {
      if (result.checked > 0) {
        app.log.info({ event: "mailbox_background_sync_completed", ...result });
      }
    },
    onError: (error) => app.log.error({ error }, "Connected mailbox sync run failed.")
  });
}

if (process.env.ENABLE_NOTIFICATION_DELIVERY_RUNNER !== "false") {
  notificationDeliveryRunner = startNotificationDeliveryRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (result) => {
      if (result.checked > 0) {
        app.log.info({ result }, "Message notification delivery run completed.");
      }
    },
    onError: (error) => app.log.error({ error }, "Message notification delivery run failed.")
  });
}

if (process.env.ENABLE_CONVERSATION_RECYCLE_BIN_RUNNER !== "false") {
  conversationRecycleBinRunner = startConversationRecycleBinRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (purged) => {
      if (purged > 0) {
        app.log.info(
          { event: "conversation_recycle_bin_purged", purged },
          "Recycle bin purge run completed."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Recycle bin purge run failed.")
  });
}

if (process.env.ENABLE_AGENT_OWNER_CORRECTION_RETENTION_RUNNER !== "false") {
  agentOwnerCorrectionRetentionRunner = startAgentOwnerCorrectionRetentionRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (disabled) => {
      if (disabled > 0) {
        app.log.info(
          { event: "agent_owner_correction_retention_swept", disabled },
          "Owner correction retention sweep completed."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Owner correction retention sweep failed.")
  });
}

if (process.env.ENABLE_RUNTIME_EXPERIENCE_RETENTION_RUNNER !== "false") {
  runtimeExperienceRetentionRunner = startRuntimeExperienceRetentionRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (deprecated) => {
      if (deprecated > 0) {
        app.log.info(
          { event: "runtime_experience_retention_swept", deprecated },
          "Runtime experience retention sweep completed."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Runtime experience retention sweep failed.")
  });
}

if (fulfillmentService !== undefined) {
  const service = fulfillmentService;
  fulfillmentIdempotencyRetentionRunner = createIntervalRunner({
    job: "fulfillment_idempotency_retention",
    intervalMs: positiveIntegerFromEnv("FULFILLMENT_IDEMPOTENCY_PURGE_INTERVAL_MS", 3_600_000),
    run: () => service.purgeExpiredIdempotencyRecords({}),
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (purged) => {
      if (purged > 0) {
        app.log.info(
          { event: "fulfillment_idempotency_records_purged", purged },
          "Expired fulfillment idempotency records purged."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Fulfillment idempotency retention sweep failed.")
  });
  fulfillmentIntakeReconcileRunner = createIntervalRunner({
    job: "fulfillment_intake_reconcile",
    intervalMs: positiveIntegerFromEnv("FULFILLMENT_INTAKE_RECONCILE_INTERVAL_MS", 300_000),
    run: () => service.reconcileIntake(),
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (result) => {
      if (result.takenIn + result.orphaned + result.failed > 0) {
        app.log.info(
          { event: "fulfillment_intake_reconciled", ...result },
          "Fulfillment intake reconciled."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Fulfillment intake reconcile failed.")
  });
  fulfillmentDispatchEvaluationRunner = createIntervalRunner({
    job: "fulfillment_dispatch_evaluation",
    intervalMs: positiveIntegerFromEnv("FULFILLMENT_DISPATCH_EVALUATION_INTERVAL_MS", 300_000),
    run: () => service.evaluateDueDispatches(),
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (result) => {
      if (result.evaluated + result.failed > 0) {
        app.log.info(
          { event: "fulfillment_dispatch_evaluated", ...result },
          "Due corridor dispatch policies evaluated."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Fulfillment dispatch evaluation failed.")
  });
  fulfillmentOutboxRunner = createIntervalRunner({
    job: "fulfillment_outbox_delivery",
    intervalMs: positiveIntegerFromEnv("FULFILLMENT_OUTBOX_INTERVAL_MS", 30_000),
    run: () => service.deliverPendingOutboxEvents(),
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (result) => {
      if (result.delivered + result.failed > 0) {
        app.log.info(
          { event: "fulfillment_outbox_processed", ...result },
          "Fulfillment outbox processed."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "Fulfillment outbox delivery failed.")
  });
}

if (smsGatewayConfig.enabled && smsGatewayConfig.backgroundDispatchEnabled) {
  smsGatewayDispatchRunner = createIntervalRunner({
    job: "sms_gateway_dispatch",
    intervalMs: smsGatewayConfig.dispatchIntervalMs,
    run: () => smsGateway.dispatchDue(),
    timeScheduledJob: metrics.timeScheduledJob,
    // Never log recipients or text: counts only.
    onError: (error) =>
      app.log.error(
        {
          event: "sms_gateway.dispatch_failed",
          name: error instanceof Error ? error.name : "unknown"
        },
        "SMS gateway dispatch failed."
      )
  });
}
if (smsGatewayConfig.enabled) {
  smsGatewayRetentionRunner = createIntervalRunner({
    job: "sms_gateway_retention",
    intervalMs: 60 * 60_000,
    run: () => smsGateway.purgeExpiredPayloads(),
    timeScheduledJob: metrics.timeScheduledJob,
    onError: () =>
      app.log.error({ event: "sms_gateway.retention_failed" }, "SMS retention purge failed.")
  });
}

if (process.env.ENABLE_GROGONI_ID_COOLDOWN_RUNNER !== "false") {
  grogoniIdCooldownRunner = startGrogoniIdCooldownRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    ...(grogoniIdCooldownIntervalMs === undefined
      ? {}
      : { intervalMs: grogoniIdCooldownIntervalMs }),
    ...(grogoniIdCooldownMs === undefined ? {} : { cooldownMs: grogoniIdCooldownMs }),
    onResult: (released) => {
      if (released > 0) {
        app.log.info(
          { event: "grogoni_id_cooldown_released", released },
          "Retired grogoniIds released."
        );
      }
    },
    onError: (error) => app.log.error({ error }, "GrogoniId cooldown run failed.")
  });
}

try {
  await app.listen({
    host: config.apiHost,
    port: config.apiPort
  });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

const shutdownGraceMs = readOptionalPositiveInteger(process.env.SHUTDOWN_GRACE_MS) ?? 25_000;
let shutdownPromise: Promise<void> | undefined;
const shutdown = (signal: NodeJS.Signals) => {
  if (shutdownPromise !== undefined) return;
  app.log.info({ signal, shutdownGraceMs }, "Shutdown signal received; draining API server.");
  const forceExitTimer = setTimeout(() => {
    app.log.error({ signal, shutdownGraceMs }, "Graceful shutdown timed out; exiting.");
    process.exit(1);
  }, shutdownGraceMs);
  forceExitTimer.unref();
  shutdownPromise = app
    .close()
    .then(() => {
      clearTimeout(forceExitTimer);
      app.log.info({ signal }, "API server drained and closed.");
      process.exit(0);
    })
    .catch((error: unknown) => {
      clearTimeout(forceExitTimer);
      app.log.error({ error, signal }, "API server shutdown failed.");
      process.exit(1);
    });
};
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

if (process.env.ENABLE_ACCOUNT_DELETION_RUNNER === "true") {
  accountDeletionRunner = startAccountDeletionRunner({
    store: cp2Store,
    timeScheduledJob: metrics.timeScheduledJob,
    onResult: (result) => app.log.info({ result }, "Account deletion purge completed."),
    onError: (error) => app.log.error({ error }, "Account deletion purge failed."),
    onSmsShopErasureError: (error) =>
      app.log.error({ error }, "SMS erasure for purged shops failed; account purges still ran.")
  });
}

// Structurally, nothing in normalizedCollections (postgres-store.ts) names a retired Execution
// Fabric table any more, so this branch should be unreachable in a correctly built process. It
// exists as a defense-in-depth diagnostic: if a stale or reverted build somehow ships a query
// against one of those tables anyway, this turns an opaque `relation ... does not exist` (42P01)
// into a message that names the real problem instead of one query failure among many. See
// docs/architecture/native-runtime-deployment.md.
async function createCp2StoreOrExplainSchemaFailure() {
  try {
    return shouldUsePostgresStore
      ? await retryDatabaseStartup(
          "cp2_store",
          () =>
            createPostgresCp2Store({
              databaseUrl: config.databaseUrl,
              ...cp2StoreOptions,
              ...(meteredVoiceNoteProvider ? { voiceTranscriber: meteredVoiceNoteProvider } : {})
            }),
          databaseStartupRetry
        )
      : createCp2Store(cp2StoreOptions);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const retiredFabricTable = RETIRED_EXECUTION_FABRIC_TABLES.find((table) =>
      message.includes(table)
    );
    if (retiredFabricTable !== undefined) {
      throw new Error(
        `Native runtime schema compatibility failure: expected cp2_native_runtime_bindings, ` +
          `retired ${retiredFabricTable} must not be used. This process is running a build that is ` +
          `stale relative to the deployed schema (infra/db/migrations/065_retire_execution_fabric.sql); ` +
          `redeploy from a clean build.`,
        { cause: error }
      );
    }
    const retiredBindingTable = RETIRED_LEGACY_BINDING_TABLES.find((table) =>
      message.includes(table)
    );
    if (retiredBindingTable !== undefined) {
      throw new Error(
        `Native runtime schema compatibility failure: expected cp2_native_runtime_bindings, ` +
          `retired ${retiredBindingTable} must not be used. This process is running a build that ` +
          `is stale relative to the deployed schema (infra/db/migrations/` +
          `076_drop_legacy_agent_model_bindings.sql); redeploy from a clean build.`,
        { cause: error }
      );
    }
    throw error;
  }
}

// Wraps every call the adapter can make - canRun/healthCheck never throw (they catch internally
// and return an unavailable result), only generate() can - so "outcome" here means "the request
// completed" rather than "inference succeeded"; that distinction matters when reading the metric.
function instrumentModelAdapter(
  adapter: ModelRuntimeAdapter,
  metrics: Metrics
): ModelRuntimeAdapter {
  const labels = { provider: adapter.provider, executionTarget: adapter.executionTarget };
  return {
    provider: adapter.provider,
    executionTarget: adapter.executionTarget,
    canRun: (context) =>
      metrics.timeModelRequest({ ...labels, model: context.modelId }, () =>
        adapter.canRun(context)
      ),
    healthCheck: (context) =>
      metrics.timeModelRequest({ ...labels, model: context.modelId }, () =>
        adapter.healthCheck(context)
      ),
    generate: (input) =>
      metrics.timeModelRequest({ ...labels, model: input.context.modelId }, () =>
        adapter.generate(input)
      )
  };
}

function isClosableStore(store: unknown): store is { close: () => Promise<void> } {
  return typeof (store as { close?: unknown }).close === "function";
}

function readOptionalPositiveInteger(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error("CONNECTED_MAILBOX_SYNC_INTERVAL_MS must be a positive integer.");
  }
  return parsed;
}

function isHealthyStore(
  store: unknown
): store is { health: () => Promise<Record<string, unknown>> } {
  return typeof (store as { health?: unknown }).health === "function";
}

function isFlushableStore(store: unknown): store is { flush: () => Promise<void> } {
  return typeof (store as { flush?: unknown }).flush === "function";
}

function hasInferenceDiagnostic(): boolean {
  return primaryInferenceAdapter !== undefined;
}

async function runtimeDiagnostic(runInference: boolean) {
  if (primaryInferenceAdapter !== undefined) {
    const context = {
      agentId: "health-check",
      shopId: "health-check",
      modelId: config.platformDefaultRuntime.modelId
    };
    const result = runInference
      ? await primaryInferenceAdapter.healthCheck(context)
      : await primaryInferenceAdapter.canRun(context);
    return {
      provider: primaryInferenceAdapter.provider as RuntimeModelProviderName,
      status: result.available ? ("ready" as const) : ("unavailable" as const),
      model: config.platformDefaultRuntime.modelId,
      modelAvailable: result.available,
      inferenceAvailable: runInference ? result.available : null,
      errorCode: result.errorCode,
      checkedAt: new Date().toISOString()
    };
  }
  return {
    provider: "llama.cpp" as const,
    status: "unavailable" as const,
    model: config.platformDefaultRuntime.modelId,
    modelAvailable: false,
    inferenceAvailable: false,
    errorCode: "INFERENCE_SERVICE_UNCONFIGURED",
    checkedAt: new Date().toISOString()
  };
}
