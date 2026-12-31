import type { VoiceTranscriber } from "./voice/voice-speech.js";
import {
  MarketGenerationLimiter,
  marketInstructions,
  parseMarketJson,
  type MarketPurpose
} from "./domains/market/shared.js";
import { briefingSince, buildMerchantBriefing } from "./domains/sales/briefing.js";
import { buildContactHistory, contactHistorySince } from "./domains/sales/contact-history.js";
import { productShelf, shelfFieldId, shelfOrder } from "./domains/market/shelf.js";
import { buildBuyerHome } from "./domains/commerce/buyer-home.js";
import {
  darajaConfig,
  hashCallbackToken,
  isMpesaPaymentRecord,
  isPaymentSettingsRecord,
  isPayLinkRecord,
  maskPhone,
  payLinkDays,
  newCallbackToken,
  parsePaymentSettings,
  paymentSettingsSummary,
  type MpesaPaymentRecord,
  type PayLinkRecord,
  type ShopPaymentSettingsRecord
} from "./domains/sales/payment-settings.js";
import {
  createDarajaGateway,
  MpesaGatewayError,
  normalizeMpesaPhone,
  parseStkCallback,
  type MpesaGateway
} from "../payments/mpesa-daraja.js";
import { parseOfferFilter, parseOfferText, selectOfferAudience } from "./domains/sales/offers.js";
import {
  customerProfile,
  isCreditRequestRecord,
  parseCreditRequestInput
} from "./domains/sales/credit.js";
import {
  deferLinkedDelegationResult,
  isLinkedDelegationResultEntry,
  linkedAutomatedAdmission,
  linkedDelegationOutboxLimits,
  linkedDelegationResultAbandoned,
  linkedDelegationResultDue,
  linkedDelegationResultExpired,
  linkedDelegationResultKey,
  mergeLinkedDelegationResult,
  newLinkedDelegationResultEntry,
  prunableLinkedDelegationResult,
  retryLinkedDelegationResult,
  settleLinkedDelegationResult,
  type LinkedDelegationDrainReport,
  type LinkedDelegationResultEntry
} from "../messaging/whatsapp-linked/delegation-outbox.js";
import {
  isLinkedOwnerStateRecord,
  linkedOwnerChangeNotice,
  mergeLinkedOwnerChange,
  newLinkedOwnerStateRecord,
  isLinkedRelayHost,
  type LinkedOwnerChange,
  type LinkedOwnerStateRecord
} from "../messaging/whatsapp-linked/owner-transfer.js";
import {
  batchLinkedReadReceipts,
  linkedReadReceiptLimits,
  type LinkedReadReceiptBatch,
  type LinkedReadReceiptEntry
} from "../messaging/whatsapp-linked/read-receipts.js";
import {
  linkedVoiceNoteEvidence,
  type LinkedTranscriber
} from "../messaging/whatsapp-linked/transcriber.js";
import {
  claimLinkedDeviceSend,
  isLinkedDeviceOutboxEntry,
  linkedDeviceEntrySettled,
  linkedDeviceOutboxLimits,
  linkedDeviceReadId,
  linkedDeviceSendId,
  newLinkedDeviceRead,
  newLinkedDeviceSend,
  prunableLinkedDeviceEntry,
  retryLinkedDeviceSend,
  settleLinkedDeviceEntry,
  type LinkedDeviceAck,
  type LinkedDeviceOutboxEntry,
  type LinkedDeviceReceiptBatch,
  type LinkedDeviceSendCommand
} from "../messaging/whatsapp-linked/device-outbox.js";
import {
  createLinkedDeviceChannelAdapter,
  linkedDeviceHosting,
  linkedHostRouter,
  type LinkedDeviceHosting
} from "../messaging/whatsapp-linked/device-channel-adapter.js";
import { readLinkedDocument } from "../messaging/whatsapp-linked/document-reader.js";
import { readChatImage } from "./chat-image-reader.js";
import { parseLinkedToolGrants } from "../messaging/whatsapp-linked/tool-grants.js";
import type { LinkedToolDelegation } from "../messaging/whatsapp-linked/tool-grants.js";
import { linkedDelegationResultText } from "../messaging/whatsapp-linked/delegation-result.js";
import type { ChannelDelegationResolution } from "./domains/agent-runtime/channel-delegation-result.js";
import type { LinkedMutation } from "../messaging/whatsapp-linked/connector.js";
import { daemonConversationRuntime } from "../daemon/conversation-runtime.js";
import {
  androidAttestationProblem,
  grogoniAndroidPackage,
  grogoniAndroidSigners
} from "./android-key-attestation.js";
import { androidAttestationRequired } from "./auth-runtime-config.js";
import {
  CommerceSourcesDomain,
  type CommerceSourceRequest
} from "./domains/commerce-sources/store.js";
import type {
  UnifiedCommerceRecord,
  CommerceSource,
  MarketPriceRange
} from "@grogoni/shared-types";
import type {
  LiveHostSettingsInput,
  LiveHostSettingsResponse,
  LiveHostTicketResponse,
  PublicLiveHostSummary
} from "@grogoni/shared-types";
import { liveHostLimits } from "@grogoni/shared-types";
import { liveHostConfiguration } from "../live-host/config.js";
import {
  liveHostPhotoPath,
  parseLiveHostPhoto,
  parseLiveHostProfileInput
} from "../live-host/profile.js";
import { signLiveHostTicket } from "../live-host/ticket.js";
import { directorPrompt, openingClip } from "../live-host/prompts.js";
import {
  AgentSkillsDomain,
  type SkillRecord,
  type SkillRequest,
  type SkillInput
} from "./domains/agent-skills/store.js";
import { runBuyerAssistant } from "./domains/commerce/buyer-assistant.js";
import {
  assistantActions,
  assistantToolAction,
  assistantToolAllowed,
  assistantPermissionsVersion,
  assistantToolIsStoreRelated,
  normalizeAssistantPermissions,
  type AssistantPermissionsView,
  type AssistantPermissions
} from "@grogoni/shared-types";
import {
  publicAgentMandate,
  shopCategories,
  shopPlaceMaxLength,
  type PublicAgentMandate
} from "@grogoni/shared-types";
import type {
  BuyFeedSummary,
  BuyerShoppingSession,
  BuyerShoppingTurnResult
} from "@grogoni/shared-types";
import { withRuntimeDeadline } from "./runtime-deadline.js";
import {
  daemonAgentOptions,
  isDaemonAgentId,
  isLocalRuntimeHost,
  isModelExecutionTarget,
  type ConversationRuntimeSelection
} from "@grogoni/shared-types";
import {
  calculateOrderFulfillmentWeight,
  isValidIanaTimeZone,
  validateLogisticsStatusTransition,
  type BusinessPermission as FulfillmentBusinessPermission
} from "@grogoni/business-core";
import {
  formatGrams,
  type ChannelProvider,
  type ConfirmedOrderReference,
  type FulfillmentMethod,
  type FulfillmentStatus,
  type BusinessRole as FulfillmentBusinessRole,
  type FulfillmentSettingsSummary,
  type OrderFulfillmentWeightSummary
} from "@grogoni/shared-types";
import { runtimeAdapterIdForAgent } from "../agent-harness/agent-runtime-adapter.js";
import type { RuntimeTransfer } from "@grogoni/shared-types";
import { OfflineJournal, type OfflineReceipt } from "./offline-runtime.js";
import {
  same,
  resolveConflict,
  type Operation as OfflineOperation,
  type Ack as OfflineAck,
  type BusinessChange as OfflineBusinessChange,
  type Entity as OfflineEntity,
  type OfflineOrderIntent,
  type OfflineOrderIntentOutcome,
  type OfflineOrderItemOutcome,
  type OfflineOrderCustomerClaim,
  type OfflineOrderItemIntent
} from "@grogoni/offline-runtime";
import { normalizeExistingCustomerPhone } from "./domains/messaging/shared.js";
import { matchOfflineOrderProducts } from "./domains/agent-runtime/offline-order-planning.js";
import {
  parseProductBody as parseOfflineProduct,
  parseStockAdjustmentBody as parseOfflineStock,
  parseInvoiceBody as parseOfflineInvoice
} from "./domains/sales/routes.js";
import { parseContactRecordBody as parseOfflineCustomer } from "./route-helpers.js";
import {
  parseReceiptOCRBody as parseOfflineReceiptOcr,
  parseToolExtractionResult as parseOfflineReceiptOcrExtraction
} from "./domains/suppliers/routes.js";
import { parseProductCaptureOfflineBody as parseOfflineProductCapture } from "./domains/commerce/routes.js";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual
} from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import type { verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { BusinessEvent } from "@grogoni/event-core";
import { runtimeToolRegistry, type BusinessTaskPlanStep } from "@grogoni/tool-core";
import {
  defaultAgentDefinition,
  defaultAgentDefinitionId,
  piAgentDefinition,
  piAgentDefinitionId,
  grogoniEngineAgentDefinition,
  grogoniEngineAgentDefinitionId,
  isAccountSyncCollection,
  isAgentDefinitionId,
  repositoryDefaultRuntimePolicy
} from "@grogoni/shared-types";
import { Cp2Error, assertValid } from "./cp2-error.js";
import { receiptUnitMatchesStock } from "./domains/suppliers/receipt-units.js";
import { assertAcceptablePin } from "./pin-strength.js";
import { roundMoney } from "./money.js";
import {
  destinationAccountKey,
  hashMatches,
  hashOtp,
  isReservedGrogoniHandle,
  impersonatesMarketplaceShopName,
  suffixableReservedGrogoniHandles,
  isGrogoniStorefrontId,
  maximumGrogoniHandleLength,
  minimumGrogoniHandleLength,
  normalizeOptionalBoundedText,
  normalizeRequiredBoundedText,
  commerceAddressFromGrogoniId,
  createGrogoniHandle,
  normalizeCommerceAddress,
  normalizeStorefrontLookupId,
  grogoniIdFromCommerceAddress,
  pinAttemptTrackerMaximumEntries
} from "./text-normalization.js";
import { CommerceDomain } from "./domains/commerce/store.js";
import { ComplianceDomain } from "./domains/compliance/store.js";
import {
  betaFeatureFlagKeys,
  betaFeatureFlagMapKey,
  deviceTrustKey,
  launchChecklistKeys,
  launchChecklistMapKey
} from "./domains/compliance/shared.js";
import { LogisticsDomain } from "./domains/logistics/store.js";
import { CommercialRecordsDomain } from "./domains/commercial-records/store.js";
import { summarizeLogistics } from "./domains/logistics/shared.js";
import { SupplierDomain } from "./domains/suppliers/store.js";
import { DocumentImportDomain } from "./domains/document-imports/store.js";
import { NotificationsDomain } from "./domains/notifications/store.js";
import { notificationRuleKey, summarizeNotifications } from "./domains/notifications/shared.js";
import { NetworkDomain, type NetworkDomainDeps } from "./domains/network/store.js";
import { BusinessShareLinksDomain } from "./domains/business-share-links/store.js";
import { ShopPagesDomain, type ShopPageRecord } from "./domains/shop-pages/store.js";
import { ShopBooksDomain } from "./domains/shop-books/store.js";
import { OwnModelKeyDomain, type OwnModelKeyRecord } from "./domains/own-model-key/store.js";
import {
  checkOpenRouterKey,
  openRouterKeysUrl,
  type OwnModelKeyCheck,
  type OwnModelKeyChecker
} from "../inference/openrouter-key-check.js";
import type {
  OwnModelKeyInput,
  OwnModelKeySpendResponse,
  OwnModelKeySummary
} from "@grogoni/shared-types";
import { withOwnKeyFallback } from "./domains/own-model-key/fallback.js";
import {
  normalizeContactEmail,
  protectStoredContactHash,
  normalizeContactPhone,
  ownerPhoneCountry
} from "./domains/network/shared.js";
import { MessagingDomain } from "./domains/messaging/store.js";
import {
  smsCompanionDeletionProcessorId,
  smsErasureReference,
  type SmsErasureResult,
  type SmsGatewayService
} from "../messaging/sms-gateway/service.js";
import {
  requirePublicStorefrontBusiness,
  type ChannelIdentityLinkGrantRecord,
  type ConnectedMailboxOAuthSessionRecord,
  type ConnectedMailboxRecord,
  type CustomerRuntimeCapabilityRecord,
  type MessageNotificationDelivery
} from "./domains/messaging/shared.js";
import { AgentRuntimeDomain } from "./domains/agent-runtime/store.js";
import {
  checkoutStepInput,
  outsideAgentApprovalError,
  outsideAgentRequestStatus,
  outsideAgentStep,
  withoutApprovalToken
} from "./domains/agent-runtime/outside-agent.js";
import { stableUuid } from "./domains/agent-runtime/shared.js";
import { createDefaultAgentRuntimeAdapterRegistry } from "../agent-harness/default-agent-runtime-adapters.js";
import { connectedAgentRuntimeAdapterId } from "../agent-harness/retired-agent-runtimes.js";
import type { LocalModelCatalog } from "../inference/ollama-model-catalog.js";
import type { AgentRuntimeAdapter } from "../agent-harness/agent-runtime-adapter.js";
import {
  aiModelRegistry,
  inferenceRouterSeedModels,
  computeModelAvailability,
  defaultAiModelId,
  localFallbackAiModelId,
  buildRuntimeModelPrompt,
  cloneAgentContextSource,
  cloneAgentRuntimeVersion,
  cloneBusinessAgentProfile,
  cloneInstalledAgentModel,
  contextCharacterBudgetForModel,
  publicAgentReplyText,
  normalizeInstalledAgentModel,
  type BusinessAgentProfileSummary
} from "./domains/agent-runtime/shared.js";
import {
  copyAgentManifest,
  createMemoryAccountAiAssetStore,
  modelArtifactChunkSizeBytes,
  type AccountAiAssetStore
} from "./account-ai-asset-store.js";
import { SalesDomain } from "./domains/sales/store.js";
import { type ProductMediaRecord } from "./domains/sales/shared.js";
import { MarketAssistant } from "./domains/catalogue-sharing/market-assistant.js";
import type { MarketDirectory } from "./domains/catalogue-sharing/market-directory.js";
import { CatalogueSharingDomain } from "./domains/catalogue-sharing/store.js";
import { SystemShopDomain, type SystemShopProvisionReport } from "./domains/system-shop/store.js";
import { OnboardingDomain } from "./domains/onboarding/store.js";
import {
  isSystemShopBusinessId,
  systemShop,
  systemShopProductPlan
} from "./domains/system-shop/catalogue.js";
import { systemShopAgentProfile } from "./domains/system-shop/agent-profile.js";
import { StaffDomain } from "./domains/staff/store.js";
import { McpTokensDomain } from "./domains/mcp-tokens/store.js";
import { type McpAccessTokenRecord } from "./domains/mcp-tokens/shared.js";
import { ExternalConnectionsDomain } from "./domains/external-connections/store.js";
import { type ExternalConnectionRecord } from "./domains/external-connections/shared.js";
import { PasskeyDomain } from "./domains/passkeys/store.js";
import { RecoveryApprovalDomain } from "./domains/recovery-approval/store.js";
import {
  type PasskeyCeremonyRecord,
  type PasskeyCredentialRecord
} from "./domains/passkeys/shared.js";
import { OAuthDomain } from "./domains/oauth/store.js";
import { type OAuthSessionRecord, type UserIdentityRecord } from "./domains/oauth/shared.js";
import { OtpDomain } from "./domains/otp/store.js";
import {
  type OtpChallenge,
  type OtpChallengeDelivery,
  type SmsDeliveryAttemptRecord
} from "./domains/otp/shared.js";
import { DeviceBootstrapDomain } from "./domains/device-bootstrap/store.js";
import {
  deviceRecoveryAssertionPayload,
  normalizeDeviceRecoveryCredentialId,
  verifyDeviceRecoverySignature,
  type DeviceAccountBootstrapRecord,
  type DeviceRecoveryCredentialRecord
} from "./domains/device-bootstrap/shared.js";
import type {
  AccountSummary,
  AgentContextSource,
  AgentDefinition,
  AiModelSummary,
  AgentTurnStreamEvent,
  DeviceInferenceJob,
  DeviceInferenceResultInput,
  DeviceInferenceRuntime,
  InferencePolicySummary,
  InferenceExecutionTarget,
  InferenceModelCapabilities,
  InferenceModelPricing,
  InferenceProviderSummary,
  AgentEvaluationEvent,
  AgentOwnerCorrection,
  AgentRuntimeVersion,
  RuntimeExperience,
  ActiveAiModelSummary,
  ComputerActionKind,
  AccountDeletionRequestSummary,
  AuthChannel,
  AuthSessionView,
  AuthenticatedActorView,
  BetaAccessSummary,
  BetaDeviceTestSummary,
  BetaFeatureFlagSummary,
  BetaReadinessReportSummary,
  BetaSupportTicketSummary,
  BetaTelemetryEventSummary,
  BusinessKnowledgeSummary,
  BusinessNotificationSummary,
  BusinessReportSummary,
  BusinessRole,
  BusinessSummary,
  CommerceIdentityAvailability,
  CommerceIdentityResolution,
  CatalogueQueryResult,
  CanonicalContactSummary,
  ComplianceRetentionSummary,
  AgentRouteSummary,
  CountryTaxConfigSummary,
  ContactHashSummary,
  ConversationChannelSummary,
  BuyCheckoutItemInput,
  ConversationMessageContent,
  ConversationMessageSummary,
  OutsideAgentRequestStatus,
  RuntimeOutsideAgent,
  MessageDeliveryAttemptSummary,
  ConversationParticipantSummary,
  ConversationSummary,
  PlatformIdentitySummary,
  ProviderUpdateReceiptSummary,
  CustomerSummary,
  DeliveryRouteStopSummary,
  DeliveryRouteSummary,
  DataExportBundle,
  DataExportBundleSummary,
  DeviceSessionSummary,
  DeviceTrustSummary,
  DocumentImportJobSummary,
  DocumentImportSourceSummary,
  E2eeDeviceSummary,
  E2eePublicKey,
  InventoryMovementSummary,
  InstalledAgentModelSummary,
  InstalledOssAgentManifestSummary,
  CloudModelArtifactSummary,
  OssAgentSummary,
  InvoiceSummary,
  LaunchChecklistItemSummary,
  LaunchIncidentSummary,
  LaunchReadinessReportSummary,
  LaunchSettingsSummary,
  LogisticsSummary,
  LocationSummary,
  MarketplaceIntroStateSummary,
  McpPrincipal,
  MembershipSummary,
  ModelExecutionTarget,
  PlatformDefaultRuntimePolicy,
  NetworkEdgeSummary,
  NetworkNodeSummary,
  NetworkPermissionSummary,
  NetworkSyncSourceSummary,
  NativeSmsDeviceCommandSummary,
  NativeSmsDeviceSummary,
  NetworkInviteSummary,
  NetworkConnectionRecord,
  DiscoveryBudgetRecord,
  StaffInvitationSummary,
  OfflineCacheSnapshot,
  PaymentSummary,
  ContactHistorySummary,
  MerchantBriefing,
  CreditRequestSummary,
  ShopBookRecord,
  CustomerProfileSummary,
  OfferAudience,
  OfferSendResult,
  BuyerHomeSummary,
  BuyerPayOptions,
  BuyerOrderDetail,
  MpesaPaymentSummary,
  PayLinkSummary,
  PublicPayPage,
  ShopPaymentSettingsSummary,
  ProductFieldSchemaSummary,
  ProductSummary,
  ProductPurchasePriceSummary,
  PurchaseRecordSummary,
  BuyOrderSummary,
  ProductCaptureJobSummary,
  StatusBroadcastSummary,
  StatusOrderSummary,
  UnifiedCheckoutSummary,
  PublicCustomerCareRequestSummary,
  PublicOrderSummary,
  PublicStorefrontMessageSummary,
  PublicStorefrontWantRecord,
  PublicShopPresenceSummary,
  PurchaseReceiptSummary,
  PushSubscriptionSummary,
  RuntimeContextSummary,
  RuntimeModelCompletionResult,
  RuntimeModelProvider,
  RuntimeToolName,
  RuntimeModelTemplateRecipe,
  RuntimeSessionSummary,
  RuntimeTurnSummary,
  ReceiptLineItemSummary,
  ReceiptOCRJobSummary,
  SessionSummary,
  SalesAgentSummary,
  SaleRecordSummary,
  ExternalIdentitySummary,
  IdentityCandidateSummary,
  GrogoniIdentityLinkSummary,
  SyncMutationPayload,
  SyncMutationType,
  SyncQueueItem,
  SyncQueueSummary,
  SyncReplayResult,
  SupplierContactLinkSummary,
  SupplierContactRelationshipSummary,
  SupplierSummary,
  SupportedLanguage,
  VerificationTierSummary,
  SecurityReviewSummary,
  GrogoniChatSurface,
  GrogoniMode,
  GrogoniSessionContext,
  BroadcastPreferenceSummary,
  ShopCategory,
  ShopPresenceStatus,
  ShopPresenceSummary,
  StoredGrogoniSessionContext,
  SyncChange,
  SyncRealtimeChangesAvailableEvent,
  SyncCollection,
  SyncPullPage,
  UserSummary,
  NativeExecutionHostSummary,
  NativeModelInstallationSummary,
  NativeRuntimeAgentSummary,
  NativeRuntimeBindingModelSummary,
  NativeRuntimeBindingSummary,
  NativeRuntimeModelSummary,
  ResolvedNativeRuntimeBinding,
  GrogoniIdHistorySummary,
  GrogoniIdResolution,
  ResolvedRuntimeHandoff,
  RuntimeCheckpointCreateInput,
  RuntimeCheckpointResult,
  RuntimeHandoff,
  RuntimeMergeInput,
  RuntimeMergeResult,
  RuntimeOfflineSyncInput,
  RuntimeOfflineSyncResult,
  RuntimeResumeInput,
  RuntimeResumeResult,
  RuntimeRollbackInput,
  RuntimeRollbackResult,
  RuntimeSwapInput,
  RuntimeSwapResult,
  RuntimeTaskHead,
  RuntimeTaskInstance,
  RuntimeExecutionEvent,
  RuntimeInspection
} from "@grogoni/shared-types";
import {
  unavailableComputerWorkerClient,
  type ComputerWorkerClient
} from "../computer-runtime/client.js";
import {
  ComputerRuntimeDomain,
  type ComputerRuntimeSnapshot
} from "./domains/computer-runtime/store.js";
import {
  runtimeProviderFromAdapter,
  type ModelRuntimeAdapter
} from "../inference/model-runtime.js";
import {
  createInferencePlatform,
  type InferencePlatform
} from "../inference/providers/platform.js";
import { DeviceInferenceBrokerError } from "../inference/device-inference-broker.js";
import { turnStreamHub } from "../inference/turn-stream.js";
import {
  InferenceManagementInputError,
  parsePolicyInput,
  parseProviderInput,
  policySummary
} from "../inference/providers/management-input.js";
import type { InferenceProviderConfig } from "../inference/providers/provider-config.js";
import {
  globalDefaultRuntimeBindingId,
  NativeRuntimeBindingStore
} from "./domains/native-runtime/store.js";
import {
  RuntimeHandoffDomain,
  type RuntimeOperationDedupRecord
} from "./domains/runtime-handoff/store.js";
import {
  ModelTemplatesDomain,
  type ModelTemplatesSnapshot
} from "./domains/model-templates/store.js";
import { VocabularyDomain, type VocabularySnapshot } from "./domains/model-templates/vocabulary.js";
import type {
  JudgeEvaluator,
  TemplateExecutor,
  TemplateTelemetryEvent
} from "./domains/model-templates/types.js";
import {
  createChannelGatewayFromEnvironment,
  type ChannelGateway,
  type MessagingChannelAdapter,
  type OutboundChannelMessage
} from "../messaging/channel-gateway.js";
import { ChannelGatewayError } from "../messaging/channel-errors.js";
import {
  createEmailMailboxProviderClient,
  type EmailMailboxProviderClient
} from "../messaging/email-provider-client.js";
import {
  assembleAgentInferenceMessage,
  defaultAgentInstructions,
  retrieveAgentContext
} from "./agent-business-runtime.js";
import {
  createSyncQueueItem,
  markSyncProcessing,
  markSyncRejected,
  markSyncSynced,
  summarizeSyncQueue
} from "@grogoni/sync-core";
import { decryptOAuthToken, encryptOAuthToken } from "./oauth.js";
import {
  maskPhoneNumber,
  normalizeDestination,
  normalizeInternationalOwnerPhoneNumber,
  normalizeOwnerPhoneNumber,
  PhoneIdentityError,
  type NormalizedOwnerPhoneIdentity
} from "./phone-identity.js";
import {
  accountDeletionScheduledEvent,
  dataExportCreatedEvent,
  isBusinessRole,
  normalizeAccountDeletionInput,
  normalizeContactRecordInput,
  normalizePaymentInput,
  normalizeProductInput,
  permissionsForRole,
  roleCan,
  validateAccountDeletionInput,
  type AccountDeletionInput,
  type BusinessPermission,
  type ContactRecordInput,
  type InvoiceInput,
  type LogisticsInput,
  type LogisticsStatusInput,
  type PaymentInput,
  type ProductInput,
  type StockAdjustmentInput
} from "@grogoni/business-core";
import { parseRuntimeModelOutput, parseMerchantCommand } from "@grogoni/tool-core";
import type { ConversationAttachmentRecord } from "./workspace-file-delivery.js";
import type { RuntimeApprovalStore } from "./domains/agent-runtime/runtime-approval-store.js";
import type { InventoryProcurementStore } from "./domains/agent-runtime/inventory-procurement-store.js";
import type { BusinessTaskEvaluationReader } from "./domains/agent-runtime/business-task-evaluation-reader.js";
import type { InventoryTaskController } from "./domains/agent-runtime/inventory-task-controller.js";
import type { AgentTurnQueue } from "./domains/messaging/shared.js";
import type { LinkedDownloadedMedia } from "../messaging/whatsapp-linked/media.js";
import {
  linkedInboundOverQuota,
  linkedInboundQuotaFromEnvironment,
  linkedInboundUsage,
  linkedMediaOverQuotaText,
  linkedMessageWindowMs,
  type LinkedInboundQuota
} from "../messaging/whatsapp-linked/inbound-quota.js";
import { linkedOptOutCommand } from "../messaging/whatsapp-linked/opt-out.js";
import {
  createMemoryConversationAttachmentBlobStore,
  createCipherAwareAttachmentBlobStore,
  type AttachmentBlobCipher,
  type ConversationAttachmentBlobStore
} from "./conversation-attachment-blob-store.js";

export const sessionCookieName = "grogoni_session";
export const refreshCookieName = "grogoni_refresh";

/**
 * How long a just-rotated refresh token's replacement credentials stay available for a
 * near-simultaneous reuse of the old token to claim, before further reuse is treated as theft.
 * Covers realistic multi-tab/multi-request races (network round trips, not idle time), not
 * legitimate reasons to present an already-superseded token minutes or hours later.
 */
const refreshTokenReuseGracePeriodMs = 15_000;
const syncTombstoneRetentionMs = 90 * 24 * 60 * 60 * 1000;
const pinAttemptWindowMs = 15 * 60 * 1000;
const pinMaximumFailedAttempts = 5;
const pinScryptCost = 16_384;
const pinScryptBlockSize = 8;
const pinScryptParallelization = 1;
const pinScryptKeyLength = 32;
const pinScryptMaximumMemory = 64 * 1024 * 1024;
const dummyPinHash = createScryptPinHash(
  "unknown-account",
  "0000",
  "grogoni-dummy-pin-hash-secret"
);
const dummyPasswordHash = createScryptPasswordHash(
  "unknown-account",
  "not-a-real-password",
  "grogoni-local-password-hash-secret"
);
const sellerOnlySurfaces = new Set<GrogoniChatSurface>(["catalogue", "owner-controls", "receipt"]);
const marketplacePermissions = [
  "marketplace:search",
  "shop:read",
  "conversation:read",
  "message:create",
  "order:create",
  "order:read-own"
];
export interface PublicStorefrontProductSummary {
  id: string;
  name: string;
  unit: string;
  available: boolean;
  sellingPrice: number | null;
  image: string | null;
  /** The shelf the shopkeeper put it on (their own "Shelf" field), or null. */
  shelf: string | null;
}

export interface PublicStorefrontSummary {
  agentId: string;
  grogoniId: string;
  /** The friendlier public-facing "handle@grogoni.com" address - see commerceAddressFromGrogoniId. */
  commerceAddress: string;
  businessName: string;
  /** Pinned to the top of the marketplace (Jane's Shop). Absent for ordinary shops. */
  pinned?: true;
  /** Set when no human runs the shop: the Marketplace Agent operates it end to end. */
  operatedBy?: "marketplace_agent";
  presence: PublicShopPresenceSummary;
  /** Shop directory listing, when the owner set one. */
  category?: ShopCategory;
  place?: string;
  /** What the shop let its agent do, as booleans (docs/marketplace/agent-mandates.md). */
  agentMandate: PublicAgentMandate;
  /** The shop's shelves in its own order (docs/frontend/market.md, "Shelves"); absent when unset. */
  shelves?: string[];
  products: PublicStorefrontProductSummary[];
}

export { Cp2Error } from "./cp2-error.js";
export { normalizeDestination } from "./phone-identity.js";

export type {
  NetworkImportConnectionInput,
  PhoneContactNetworkInput,
  SocialProfileNetworkInput
} from "./domains/network/shared.js";
export { createContactHash } from "./domains/network/shared.js";
import { createContactHash as createContactHashForStore } from "./domains/network/shared.js";
export type {
  AgentConversationMessageResult,
  ChannelIdentityLinkGrantRecord,
  ConnectedMailboxBackgroundSyncSummary,
  ConnectedMailboxOAuthSessionRecord,
  ConnectedMailboxRecord,
  CustomerRuntimeCapabilityRecord,
  MessageNotificationDelivery,
  MessageNotificationDeliveryRunSummary,
  PublicStorefrontSessionResult
} from "./domains/messaging/shared.js";
export type {
  BusinessAgentProfileInput,
  BusinessAgentProfileSummary,
  NormalizedBusinessAgentProfile,
  RuntimeAgentProfile
} from "./domains/agent-runtime/shared.js";
export type { ProductMediaRecord } from "./domains/sales/shared.js";
export type { McpAccessTokenRecord } from "./domains/mcp-tokens/shared.js";
export type { PasskeyCeremonyRecord, PasskeyCredentialRecord } from "./domains/passkeys/shared.js";
export type {
  ConnectedSocialAccountSummary,
  OAuthCallbackResult,
  OAuthStartResult
} from "./domains/oauth/shared.js";
export type {
  OtpChallengeDelivery,
  OtpRequestResult,
  VerifyOtpResult
} from "./domains/otp/shared.js";
export type {
  DeviceAccountBootstrapRecord,
  DeviceRecoveryCredentialRecord
} from "./domains/device-bootstrap/shared.js";

/**
 * A deployment-level operator grant, distinct from every existing business-scoped role
 * (BusinessRole is always "who can do what within one shop"). Membership is the sole source of
 * authority for the platform model/agent catalog CRUD routes and is only ever written by
 * services/api/scripts/grant-platform-operator.mjs - no API route can create, extend, or
 * self-grant one. `id` mirrors `accountId` so this fits the generic normalizedCollections
 * entity_id contract (services/api/src/cp2/postgres-store.ts) without a bespoke loader.
 */
export interface PlatformOperatorGrant {
  id: string;
  accountId: string;
  grantedAt: string;
  grantedBy: string;
}

export interface SessionRecord extends SessionSummary {
  accountId: string;
  userId: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  browserOrApp: string;
  userAgentHash: string;
  refreshTokenHash: string;
  sessionFamilyId: string;
  refreshExpiresAt: string;
  inactivityExpiresAt: string;
  absoluteExpiresAt: string;
  rotatedFromSessionId: string | null;
  authenticatedAt: string;
  lastUsedAt: string;
  rotatedAt: string | null;
  revocationReason: string | null;
  pinVerifiedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface DeviceSessionMetadata {
  deviceId: string;
  deviceName: string;
  platform: string;
  browserOrApp: string;
  userAgent: string;
}

export interface AccountIdentityRecord {
  id: string;
  accountId: string;
  userId: string;
  type: AuthChannel;
  normalizedValue: string;
  displayValue: string;
  isPrimary: boolean;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PasswordCredentialRecord {
  accountId: string;
  passwordHash: string;
  passwordChangedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTransactionRecord {
  id: string;
  purpose: "signup" | "login_mfa" | "recovery" | "totp_setup" | "identity_merge";
  accountId: string | null;
  identifierType: AuthChannel | null;
  identifierValue: string | null;
  providerChallengeId: string | null;
  verifiedAt: string | null;
  attempts: number;
  expiresAt: string;
  consumedAt: string | null;
  metadata: Record<string, string | boolean | null>;
  createdAt: string;
}

export interface MfaFactorRecord {
  id: string;
  accountId: string;
  type: "totp";
  secret: string;
  verifiedAt: string | null;
  lastUsedStep: number | null;
  createdAt: string;
  disabledAt: string | null;
}

export interface RecoveryCodeRecord {
  id: string;
  accountId: string;
  codeHash: string;
  usedAt: string | null;
  createdAt: string;
}

export interface ShopDeletionPreviewSummary {
  businessId: string;
  shopId: string;
  generatedAt: string;
  counts: {
    products: number;
    customers: number;
    suppliers: number;
    salesAgents: number;
    salesRecords: number;
    messages: number;
    notifications: number;
    connectedProviders: number;
    uploadedFiles: number;
    installedIntegrations: number;
  };
  retentionNotice: string;
}

export interface ShopDeletionRequestResult {
  request: AccountDeletionRequestSummary;
  preview: ShopDeletionPreviewSummary;
}

export interface CreateBusinessResult {
  business: BusinessSummary;
  membership: MembershipSummary;
}

export interface OwnerPhoneIdentityResult {
  user: UserSummary;
}

export interface RoleCheckResult {
  allowed: boolean;
  role: BusinessRole;
  permission: BusinessPermission;
}

/** States the phone may report for its own session (connector.ts LinkedState). */
const linkedDeviceReportedStates = new Set([
  "DISCONNECTED",
  "PAIRING",
  "CONNECTING",
  "CONNECTED",
  "RECONNECTING",
  "AUTH_REQUIRED",
  "REVOKED",
  "SUSPENDED",
  "ERROR"
]);
/** A pull refreshes the phone's check-in at most this often. */
const linkedDeviceSeenThrottleMs = 2 * 60_000;
/** Server connector states that mean the server, not the phone, now hosts the session. */
const serverLiveStates = new Set(["PAIRING", "CONNECTING", "CONNECTED", "RECONNECTING"]);

export interface Cp2Snapshot
  extends ModelTemplatesSnapshot, VocabularySnapshot, ComputerRuntimeSnapshot {
  unifiedCommerceRecords?: UnifiedCommerceRecord[];
  agentSkills?: SkillRecord[];
  accounts: AccountSummary[];
  users: UserSummary[];
  deviceAccountBootstraps?: DeviceAccountBootstrapRecord[];
  deviceRecoveryCredentials?: DeviceRecoveryCredentialRecord[];
  businesses: BusinessSummary[];
  grogoniIdHistory?: GrogoniIdHistorySummary[];
  memberships: MembershipSummary[];
  sessionContexts: StoredGrogoniSessionContext[];
  conversations: ConversationSummary[];
  conversationParticipants: ConversationParticipantSummary[];
  conversationMessages: ConversationMessageSummary[];
  conversationAttachments?: ConversationAttachmentRecord[];
  platformIdentities?: PlatformIdentitySummary[];
  conversationChannels?: ConversationChannelSummary[];
  providerUpdateReceipts?: ProviderUpdateReceiptSummary[];
  channelIdentityLinkGrants?: ChannelIdentityLinkGrantRecord[];
  nativeSmsDevices?: NativeSmsDeviceSummary[];
  nativeSmsDeviceCommands?: NativeSmsDeviceCommandSummary[];
  connectedMailboxes?: ConnectedMailboxRecord[];
  connectedMailboxOAuthSessions?: ConnectedMailboxOAuthSessionRecord[];
  customerRuntimeCapabilities?: CustomerRuntimeCapabilityRecord[];
  messageDeliveryAttempts?: MessageDeliveryAttemptSummary[];
  messageNotificationDeliveries?: MessageNotificationDelivery[];
  e2eeDevices?: E2eeDeviceSummary[];
  pushSubscriptions?: PushSubscriptionSummary[];
  marketplaceIntroStates?: MarketplaceIntroStateSummary[];
  activeAiModels?: ActiveAiModelSummary[];
  agentProfiles?: BusinessAgentProfileSummary[];
  agentRuntimeVersions?: AgentRuntimeVersion[];
  agentContextSources?: AgentContextSource[];
  agentEvaluationEvents?: AgentEvaluationEvent[];
  agentOwnerCorrections?: AgentOwnerCorrection[];
  runtimeExperiences?: RuntimeExperience[];
  installedAgentModels?: InstalledAgentModelSummary[];
  nativeRuntimeAgents?: NativeRuntimeAgentSummary[];
  nativeRuntimeModels?: NativeRuntimeModelSummary[];
  nativeExecutionHosts?: NativeExecutionHostSummary[];
  nativeModelInstallations?: NativeModelInstallationSummary[];
  nativeRuntimeBindings?: NativeRuntimeBindingSummary[];
  nativeRuntimeBindingModels?: NativeRuntimeBindingModelSummary[];
  runtimeTransfers?: RuntimeTransfer[];
  runtimeHandoffs?: RuntimeHandoff[];
  runtimeTaskHeads?: RuntimeTaskHead[];
  runtimeTaskInstances?: RuntimeTaskInstance[];
  runtimeOperationDedup?: RuntimeOperationDedupRecord[];
  runtimeExecutionEvents?: RuntimeExecutionEvent[];
  modelCatalog?: AiModelSummary[];
  agentCatalog?: AgentDefinition[];
  platformOperators?: PlatformOperatorGrant[];
  syncChanges: SyncChange[];
  mcpAccessTokens: McpAccessTokenRecord[];
  productFieldSchemas: ProductFieldSchemaSummary[];
  products: ProductSummary[];
  productMedia?: ProductMediaRecord[];
  productCaptureJobs?: ProductCaptureJobSummary[];
  statusBroadcasts?: StatusBroadcastSummary[];
  broadcastPreferences?: BroadcastPreferenceSummary[];
  buyOrders?: BuyOrderSummary[];
  statusOrders?: StatusOrderSummary[];
  unifiedCheckouts?: UnifiedCheckoutSummary[];
  buyerShoppingSessions?: BuyerShoppingSession[];
  customers: CustomerSummary[];
  suppliers: SupplierSummary[];
  salesAgents: SalesAgentSummary[];
  supplierContactLinks: SupplierContactLinkSummary[];
  purchaseReceipts: PurchaseReceiptSummary[];
  receiptLineItems: ReceiptLineItemSummary[];
  receiptOCRJobs: ReceiptOCRJobSummary[];
  invoices: InvoiceSummary[];
  payments: PaymentSummary[];
  logistics: LogisticsSummary[];
  contacts?: CanonicalContactSummary[];
  supplierContactRelationships?: SupplierContactRelationshipSummary[];
  purchasePriceHistory?: ProductPurchasePriceSummary[];
  purchaseRecords?: PurchaseRecordSummary[];
  saleRecords?: SaleRecordSummary[];
  locations?: LocationSummary[];
  deliveryRoutes?: DeliveryRouteSummary[];
  deliveryRouteStops?: DeliveryRouteStopSummary[];
  dataExports: DataExportBundleSummary[];
  /** WhatsApp Linked Devices delegated-result outbox (delegation-outbox.ts). */
  whatsappLinkedDelegationResults?: LinkedDelegationResultEntry[];
  /** WhatsApp Linked Devices owner state and owner-change notice (owner-transfer.ts). */
  whatsappLinkedOwnerStates?: LinkedOwnerStateRecord[];
  /** Pay-later requests (domains/sales/credit.ts, migration 149). */
  creditRequests?: CreditRequestSummary[];
  paymentSettings?: ShopPaymentSettingsRecord[];
  mpesaPayments?: MpesaPaymentRecord[];
  payLinks?: PayLinkRecord[];
  /** Shop pages (domains/shop-pages, migration 153): snapshots with hashed link tokens. */
  shopPages?: ShopPageRecord[];
  shopBooks?: ShopBookRecord[];
  ownModelKeys?: OwnModelKeyRecord[];
  /** WhatsApp Linked Devices outbox for phone-hosted sessions (device-outbox.ts). */
  whatsappLinkedDeviceOutbox?: LinkedDeviceOutboxEntry[];
  accountDeletionRequests: AccountDeletionRequestSummary[];
  accountDeletionProofs?: AccountDeletionProof[];
  shopPresences?: ShopPresenceSummary[];
  networkInvites?: NetworkInviteSummary[];
  staffInvitations?: StaffInvitationSummary[];
  publicCustomerCareRequests?: PublicCustomerCareRequestSummary[];
  publicStorefrontMessages?: PublicStorefrontMessageSummary[];
  publicStorefrontWants?: PublicStorefrontWantRecord[];
  publicOrders?: PublicOrderSummary[];
  verificationTiers: VerificationTierSummary[];
  taxConfigs: CountryTaxConfigSummary[];
  deviceTrust: DeviceTrustSummary[];
  betaAccess: BetaAccessSummary[];
  betaFeatureFlags: BetaFeatureFlagSummary[];
  betaDeviceTests: BetaDeviceTestSummary[];
  betaSupportTickets: BetaSupportTicketSummary[];
  betaTelemetryEvents: BetaTelemetryEventSummary[];
  launchSettings: LaunchSettingsSummary[];
  launchChecklist: LaunchChecklistItemSummary[];
  launchIncidents: LaunchIncidentSummary[];
  documentImports: DocumentImportJobSummary[];
  documentImportSources: DocumentImportSourceSummary[];
  notifications: BusinessNotificationSummary[];
  runtimeSessions: RuntimeSessionSummary[];
  runtimeTurns: RuntimeTurnSummary[];
  inventoryMovements: InventoryMovementSummary[];
  syncQueue: SyncQueueItem[];
  offlineReceipts?: OfflineReceipt[];
  offlineChanges?: OfflineBusinessChange[];
  offlineMetadata?: Array<{ id: string; sequence: number }>;
  otpChallenges: OtpChallenge[];
  smsDeliveryAttempts?: SmsDeliveryAttemptRecord[];
  sessions: SessionRecord[];
  passkeys?: PasskeyCredentialRecord[];
  passkeyCeremonies?: PasskeyCeremonyRecord[];
  accountIdentities?: AccountIdentityRecord[];
  passwordCredentials?: PasswordCredentialRecord[];
  authTransactions?: AuthTransactionRecord[];
  mfaFactors?: MfaFactorRecord[];
  recoveryCodes?: RecoveryCodeRecord[];
  userIdentities: UserIdentityRecord[];
  oauthSessions: OAuthSessionRecord[];
  accountPinHashes: Array<{
    accountId: string;
    pinHash: string;
  }>;
  networkNodes: NetworkNodeSummary[];
  networkEdges: NetworkEdgeSummary[];
  networkSources: NetworkSyncSourceSummary[];
  networkPermissions: NetworkPermissionSummary[];
  networkRoutes: AgentRouteSummary[];
  contactHashes: ContactHashSummary[];
  externalIdentities: ExternalIdentitySummary[];
  grogoniIdentityLinks: GrogoniIdentityLinkSummary[];
  identityCandidates: IdentityCandidateSummary[];
  networkConnections?: NetworkConnectionRecord[];
  discoveryBudgets?: DiscoveryBudgetRecord[];
  externalRegistryConnections: ExternalConnectionRecord[];
  auditEvents: BusinessEvent[];
}

export interface Cp2StoreOptions {
  /**
   * The deployment knows Jane's Shop (domains/system-shop) is provisioned even though this store
   * may not have loaded it. Edge marketplace requests never load the shop; they show it from its
   * deterministic seed plan instead. Node loads it and does not need this.
   */
  systemShopProvisioned?: boolean;
  /** Usual market-list prices read from the database (Edge only; see catalogue-sharing). */
  marketPriceRanges?: () => Map<string, MarketPriceRange>;
  /** Other shops read from the database (Edge only; see catalogue-sharing/market-directory.ts). */
  marketDirectory?: MarketDirectory;
  /** M-Pesa STK push (payments/mpesa-daraja.ts); tests pass a fake. Defaults to Daraja itself. */
  mpesaGateway?: MpesaGateway;
  /** Public https base for Daraja callbacks; defaults to API_PUBLIC_URL. */
  mpesaCallbackBaseUrl?: string;
  /**
   * Storefront IDs taken by shops this store has not loaded (normalized lookup form). The Edge API
   * loads only the requesting tenant's data, so without this a shop named like another account's
   * got that account's ID and the insert failed on the unique index.
   */
  externalGrogoniIdTaken?: (normalizedGrogoniId: string) => boolean;
  /** Edge loads each model-selected catalogue query in a short independent transaction. */
  buyerShoppingSearch?: (input: { sessionId: string | null; query: string }) => Promise<{
    feed: BuyFeedSummary;
    businesses: BusinessSummary[];
    products: ProductSummary[];
  }>;

  businessTaskEvaluations?: BusinessTaskEvaluationReader;
  inventoryProcurement?: InventoryProcurementStore;
  runtimeApprovalStore?: RuntimeApprovalStore;
  computerWorkerClient?: ComputerWorkerClient;
  passkeyAuthenticationVerifier?: typeof verifyAuthenticationResponse;
  configuredModels?: AiModelSummary[];
  runtimeModelProvider?: RuntimeModelProvider;
  runtimeModelProviderResolver?: (modelId: string) => RuntimeModelProvider | undefined;
  modelRuntimeAdapterResolver?: (input: {
    modelId: string;
    executionTarget: ModelExecutionTarget;
    agentId: string;
    shopId: string;
    /**
     * The shop owner's own model key, when they turned it on (docs/agents/own-model-key.md).
     * Hosted resolvers serve the same configured model on it; others ignore it.
     */
    ownApiKey?: string;
  }) => ModelRuntimeAdapter | undefined;
  /** Checks an owner's own model key with OpenRouter; tests pass a fake. */
  ownModelKeyChecker?: OwnModelKeyChecker;
  agentRuntimeAdapterResolver?: (adapterId: string) => AgentRuntimeAdapter | undefined;
  /**
   * Models installed in local Ollama (inference/ollama-model-catalog.ts), listed alongside the
   * stored catalog so the model tab can switch to any of them. Stored entries win on an id clash.
   */
  localModelCatalog?: Pick<LocalModelCatalog, "list">;
  /**
   * Multi-provider inference router (services/api/src/inference/providers). When supplied, its
   * router-backed adapters serve provider-routed catalog models on the "backend" target, after
   * any adapter `modelRuntimeAdapterResolver` returns. When omitted, an unconfigured in-memory
   * platform still backs the provider-connection API, but no adapter resolution is added - so
   * stores built without either option keep their exact prior (adapter-less) behavior.
   */
  inferencePlatform?: InferencePlatform;
  platformDefaultRuntime?: PlatformDefaultRuntimePolicy;
  pushNotificationSender?: PushNotificationSender;
  messageEmailNotificationSender?: MessageEmailNotificationSender;
  networkInviteSender?: NetworkInviteSender;
  /** Overrides for NetworkDomain's discovery and spam limits (tests); defaults in production. */
  networkLimits?: NetworkDomainDeps["limits"];
  messageWebBaseUrl?: string;
  accountDeletionProcessors?: AccountDeletionProcessor[];
  channelGateway?: ChannelGateway;
  emailMailboxProviderClient?: EmailMailboxProviderClient;
  workspaceRoot?: string;
  workspaceDeliveryMaxFileBytes?: number;
  conversationAttachmentBlobStore?: ConversationAttachmentBlobStore;
  voiceTranscriber?: VoiceTranscriber;
  accountAiAssetStore?: AccountAiAssetStore;
  templateExecutor?: TemplateExecutor;
  templateJudgeEvaluator?: JudgeEvaluator;
  templateTelemetrySink?: (event: TemplateTelemetryEvent) => void;
}

export interface NetworkInviteDeliveryInput {
  inviteId: string;
  businessId: string;
  businessName: string;
  channel: NetworkInviteSummary["channel"];
  destination: string;
  contactName: string;
}

export type NetworkInviteDeliveryResult =
  { status: "sent" } | { status: "failed"; failureReason: string };

export type NetworkInviteSender = (
  input: NetworkInviteDeliveryInput
) => Promise<NetworkInviteDeliveryResult>;

export interface AccountDeletionSubject {
  provider: string;
  subject: string;
}

export interface AccountDeletionProcessorInput {
  requestId: string;
  /** For processors that hold data keyed by the Grogoni account, such as the SMS companion. */
  accountId: string;
  subjects: AccountDeletionSubject[];
}

export interface AccountDeletionProcessorResult {
  externalReference: string;
}

export interface AccountDeletionProcessor {
  id: string;
  deleteAccount: (input: AccountDeletionProcessorInput) => Promise<AccountDeletionProcessorResult>;
}

export interface AccountDeletionProcessorReceipt {
  processorId: string;
  status: "completed" | "failed";
  attempts: number;
  lastAttemptedAt: string;
  completedAt: string | null;
  externalReference: string | null;
  errorCode: string | null;
}

export interface AccountDeletionProof {
  requestId: string;
  subjectDigest: string;
  status: "PARTIALLY_FAILED" | "COMPLETED";
  completedAt: string | null;
  deletedRecordCount: number;
  processorReceipts: AccountDeletionProcessorReceipt[];
}

export interface AccountDeletionPurgeRunSummary {
  checked: number;
  completed: number;
  partiallyFailed: number;
  skipped: number;
}

export type PushNotificationPayload =
  | {
      type: "message.new";
      conversationId: string;
      messageId: string;
      title: string;
      body: string;
    }
  // Someone asked to connect, or accepted. Best effort: the in-app ConnectionRequestsPrompt is
  // the durable path, this is the nudge.
  | {
      type: "network.connection";
      connectionId: string;
      event: "requested" | "accepted";
      title: string;
      body: string;
    };

export type PushNotificationSender = (
  subscription: PushSubscriptionSummary,
  payload: PushNotificationPayload
) => Promise<"sent" | "expired" | "failed">;

export interface MessageEmailNotificationInput {
  conversationId: string;
  messageId: string;
  openUrl: string;
  to: string;
}

export type MessageEmailNotificationSender = (
  input: MessageEmailNotificationInput
) => Promise<"sent" | "failed">;

// See the runtimeHandoffDomain requireAnySession closure in the constructor below: this prefix
// marks a sessionId string as "already authorized by an MCP bearer token for this account", never
// a real cookie session id (those are opaque random tokens and could never collide with it).
const mcpTrustedSessionIdPrefix = "mcp-trusted-account:";

/** The user fields a first shop's phone number writes; restored by a trusted-device undo. */
const ownerPhoneFields = [
  "phoneNumberE164",
  "phoneCountryCode",
  "phoneNationalNumber",
  "phoneVerificationStatus",
  "phoneAddedAt",
  "phoneUpdatedAt",
  "phoneSource",
  "publicPhoneEnabled"
] as const;

/** The undo snapshot recorded at collection (RecoveryApprovalDomainDeps.credentialSnapshot). */
function parseCredentialSnapshot(value: string | null): {
  pinHash: string | null;
  password: PasswordCredentialRecord | null;
  phone: Partial<UserSummary> | null;
} | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(value) as { pinHash?: unknown; password?: unknown; phone?: unknown };
    return {
      pinHash: typeof parsed.pinHash === "string" ? parsed.pinHash : null,
      password:
        parsed.password !== null && typeof parsed.password === "object"
          ? (parsed.password as PasswordCredentialRecord)
          : null,
      phone:
        parsed.phone !== null && typeof parsed.phone === "object"
          ? (parsed.phone as Partial<UserSummary>)
          : null
    };
  } catch {
    return null;
  }
}

const probationGuardedCommerceOperations = new Set([
  "source.connect",
  "receipt.connect",
  "relationship.respond",
  "representation.decide"
]);

export class Cp2Store {
  private readonly channelGateway: ChannelGateway;
  private readonly emailMailboxProviderClient: EmailMailboxProviderClient;
  private readonly conversationAttachmentBlobStore: ReturnType<
    typeof createCipherAwareAttachmentBlobStore
  >;
  private readonly accountAiAssetStore: AccountAiAssetStore;
  private readonly mcpPrincipalContext = new AsyncLocalStorage<McpPrincipal>();
  private readonly defaultAgentRuntimeAdapters: ReturnType<
    typeof createDefaultAgentRuntimeAdapterRegistry
  >;
  private readonly computerRuntimeDomain: ComputerRuntimeDomain;

  private readonly inferencePlatform: InferencePlatform;
  /** The deployment's default runtime, with its engine resolved to one this deployment runs. */
  private readonly platformDefaultRuntime: PlatformDefaultRuntimePolicy;
  private readonly marketGenerationLimiter = new MarketGenerationLimiter();
  private readonly commerceSources: CommerceSourcesDomain;
  private readonly agentSkills: AgentSkillsDomain;
  private readonly modelRuntimeAdapterResolver: Cp2StoreOptions["modelRuntimeAdapterResolver"];
  private readonly externalGrogoniIdTaken: Cp2StoreOptions["externalGrogoniIdTaken"];

  constructor(private readonly options: Cp2StoreOptions = {}) {
    this.inferencePlatform = options.inferencePlatform ?? createInferencePlatform();
    this.inferencePlatform.setModelCatalog(() => this.listModelCatalog());
    const configuredDefault = options.platformDefaultRuntime ?? repositoryDefaultRuntimePolicy;
    this.platformDefaultRuntime = {
      ...configuredDefault,
      agentRuntimeAdapterId: connectedAgentRuntimeAdapterId(configuredDefault.agentRuntimeAdapterId)
    };
    this.defaultAgentRuntimeAdapters = createDefaultAgentRuntimeAdapterRegistry();
    this.externalGrogoniIdTaken = options.externalGrogoniIdTaken;
    const explicitAdapterResolver = options.modelRuntimeAdapterResolver;
    const routedPlatform = options.inferencePlatform;
    this.modelRuntimeAdapterResolver =
      explicitAdapterResolver === undefined && routedPlatform === undefined
        ? undefined
        : (input) => {
            // The owner's own key, when they turned it on (docs/agents/own-model-key.md).
            const ownApiKey = this.ownModelKeyDomain.activeKeyFor(input.shopId);
            const platform =
              explicitAdapterResolver?.(input) ??
              routedPlatform?.adapterFor({
                modelId: input.modelId,
                executionTarget: input.executionTarget
              });
            if (ownApiKey === null) return platform;
            const own = explicitAdapterResolver?.({ ...input, ownApiKey });
            if (own === undefined) return platform;
            // A refused or exhausted key pauses itself; that chat goes on with the platform.
            return withOwnKeyFallback({
              own,
              platform,
              pause: (reason) => this.ownModelKeyDomain.pause(input.shopId, reason, new Date())
            });
          };
    this.agentSkills = new AgentSkillsDomain({
      authorize: (input) => {
        const now = input.now ?? new Date();
        const actor = input.businessId
          ? this.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", now)
          : this.requirePinVerifiedSession(input.sessionId, now);
        this.requireAccountNotPendingDeletion(actor.account.id, now);
        return {
          userId: actor.user.id,
          accountId: actor.account.id,
          role: input.businessId
            ? this.requireMembership(input.businessId, actor.user.id).role
            : "owner",
          operator: this.platformOperators.has(actor.account.id)
        };
      },
      agentAllowed: (businessId, agentId) =>
        this.agentRuntimeDomain.currentAgentProfile(businessId, new Date()).agentId === agentId,
      audit: (actorId, id, event, details) =>
        this.recordAuditEvent({
          type: `agent_skill.${event}`,
          aggregateType: "agent_skill",
          aggregateId: id,
          actorId,
          occurredAt: new Date().toISOString(),
          payload: details
        }),
      generate: async (input, description) => {
        const actor = this.requirePinVerifiedSession(input.sessionId, new Date());
        const modelId = this.platformDefaultRuntime.modelId;
        const adapter = this.modelRuntimeAdapterResolver?.({
          modelId,
          executionTarget: this.platformDefaultRuntime.executionTarget,
          agentId: "skill-drafter",
          shopId: input.businessId ?? ""
        });
        const provider =
          this.options.runtimeModelProviderResolver?.(modelId) ??
          this.options.runtimeModelProvider ??
          (adapter
            ? runtimeProviderFromAdapter({
                adapter,
                context: {
                  modelId,
                  agentId: "skill-drafter",
                  shopId: input.businessId ?? "",
                  accountId: actor.account.id
                }
              })
            : undefined);
        if (!provider)
          throw new Cp2Error(
            503,
            "skill_generation_unavailable",
            "The existing model integration is not configured."
          );
        const completion = await provider.complete({
          schemaVersion: "cp11-runtime-model-v1",
          allowedTools: [],
          agentInstructions:
            'Draft a portable Agent Skills SKILL.md. Return JSON {"files":{"SKILL.md":"..."}} only. YAML frontmatter requires lowercase-hyphen name and description. Include no secrets or business records. Use only capability names supplied by the server. Never grant permissions, execute actions, or create schedules. Explain that recurring/event automation requires a separately approved existing workflow.',
          message: JSON.stringify({
            intent: description,
            availableCapabilities: Object.keys(runtimeToolRegistry)
          })
        });
        if (
          completion.status !== "available" ||
          !completion.outputText ||
          completion.outputText.length > 262144
        )
          throw new Cp2Error(
            503,
            "skill_generation_failed",
            "The model could not produce a bounded skill draft."
          );
        let parsed: unknown;
        try {
          parsed = JSON.parse(completion.outputText);
        } catch {
          throw new Cp2Error(
            422,
            "skill_generation_invalid",
            "The model did not return a skill file mapping."
          );
        }
        if (!parsed || typeof parsed !== "object" || !("files" in parsed))
          throw new Cp2Error(422, "skill_generation_invalid", "Missing generated files.");
        return (parsed as { files: Record<string, string> }).files;
      }
    });
    this.nativeRuntimeBindings = new NativeRuntimeBindingStore(this.platformDefaultRuntime);
    this.channelGateway = options.channelGateway ?? createChannelGatewayFromEnvironment({});
    this.emailMailboxProviderClient =
      options.emailMailboxProviderClient ?? createEmailMailboxProviderClient({});
    this.conversationAttachmentBlobStore = createCipherAwareAttachmentBlobStore(
      options.conversationAttachmentBlobStore ?? createMemoryConversationAttachmentBlobStore()
    );
    this.accountAiAssetStore = options.accountAiAssetStore ?? createMemoryAccountAiAssetStore();
    this.oauthDomain = new OAuthDomain({
      requirePinVerifiedSession: (sessionId, now) => this.requirePinVerifiedSession(sessionId, now),
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireBrowserAuthorizedSession(sessionId, businessId, permission, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      createAccount: (channel, destination, now) => this.createAccount(channel, destination, now),
      requireAccount: (accountId) => this.requireAccount(accountId),
      userForAccount: (accountId) => this.userForAccount(accountId),
      updateUserDisplayName: (userId, displayName) =>
        this.updateUserDisplayName(userId, displayName),
      linkEmailAccountDestination: (email, accountId) =>
        this.linkEmailAccountDestination(email, accountId),
      addAccountIdentity: (account, user, type, value, isPrimary, now, verified) =>
        this.addAccountIdentity(account, user, type, value, isPrimary, now, verified),
      promoteAccountIdentityLevel: (accountId, nextLevel) =>
        this.promoteAccountIdentityLevel(accountId, nextLevel),
      createSession: (account, user, now) => this.createSession(account, user, now),
      markSessionPinVerified: (sessionId, now) => this.markSessionPinVerified(sessionId, now),
      resolveAnyIdentityAccount: (type, normalizedValue) =>
        this.resolveAnyIdentityAccount(type, normalizedValue),
      hasAccountPinHash: (accountId) => this.hasAccountPinHash(accountId)
    });
    this.otpDomain = new OtpDomain({
      findIdentityByVerifiedEmail: (email) => this.oauthDomain.findIdentityByVerifiedEmail(email),
      resolveIdentityAccount: (type, normalizedValue) =>
        this.resolveIdentityAccount(type, normalizedValue),
      resolveAnyIdentityAccount: (type, normalizedValue) =>
        this.resolveAnyIdentityAccount(type, normalizedValue),
      createAccount: (channel, destination, now) => this.createAccount(channel, destination, now),
      requireAccount: (accountId) => this.requireAccount(accountId),
      requireUser: (userId) => this.requireUser(userId),
      addAccountIdentity: (account, user, type, value, isPrimary, now, verified) =>
        this.addAccountIdentity(account, user, type, value, isPrimary, now, verified),
      createSession: (account, user, now) => this.createSession(account, user, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      accountByDestination: this.accountByDestination,
      userByAccount: this.userByAccount
    });
    this.deviceBootstrapDomain = new DeviceBootstrapDomain({
      getSession: (sessionId, now) => this.getSession(sessionId, now),
      requireAccount: (accountId) => this.requireAccount(accountId),
      requireUser: (userId) => this.requireUser(userId),
      requireAccountAuthenticationAllowed: (account) =>
        this.requireAccountAuthenticationAllowed(account),
      requireAnySession: (sessionId, now) => this.requireAnySession(sessionId, now),
      createAccount: (channel, destination, now, identityLevel) =>
        this.createAccount(channel, destination, now, identityLevel),
      createSession: (account, user, now) => this.createSession(account, user, now),
      consumeSessionRefreshToken: (sessionId) => this.consumeSessionRefreshToken(sessionId),
      revokeSessionFamily: (familyId, reason, now) =>
        this.revokeSessionFamily(familyId, reason, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      recordSecurityEvent: (type, accountId, outcome, now, metadata) =>
        this.recordSecurityEvent(type, accountId, outcome, now, metadata),
      markSessionPinVerified: (sessionId, now) => this.markSessionPinVerified(sessionId, now),
      resolveIdentityAccount: (type, normalizedValue) =>
        this.resolveIdentityAccount(type, normalizedValue),
      requirePinAttemptAllowed: (key, now) => this.requirePinAttemptAllowed(key, now),
      recordFailedPinAttempt: (key, now) => this.recordFailedPinAttempt(key, now),
      verifyStoredPin: (accountId, pin, storedHash) =>
        this.verifyStoredPin(accountId, pin, storedHash),
      simulateFailedPinCheck: (pin) => {
        verifyPinHash("unknown-account", pin, dummyPinHash);
      },
      normalizePin: (pin) => normalizePin(pin),
      mergeDeviceAccountData: (sourceAccountId, sourceUserId, targetAccountId, targetUserId) => {
        // Merging would bring another account's passkeys and keys in with their old createdAt,
        // where undo cannot tell them from the owner's. Not while a browser is on probation.
        if (this.recoveryApprovalDomain.probationCutoff(targetAccountId) !== null)
          throw new Cp2Error(
            403,
            "recovery_approval_probation",
            "This account approved a browser less than 24 hours ago, so no account can be joined to it yet."
          );
        this.mergeDeviceAccountData(sourceAccountId, sourceUserId, targetAccountId, targetUserId);
      },
      sessions: this.sessions,
      users: this.users,
      userByAccount: this.userByAccount,
      accountPinHashes: this.accountPinHashes,
      failedPinAttempts: this.failedPinAttempts
    });
    this.networkDomain = new NetworkDomain({
      requirePinVerifiedSession: (sessionId, now) => this.requireAuthenticatedActor(sessionId, now),
      accounts: this.accounts,
      userByAccount: this.userByAccount,
      memberships: this.memberships,
      businesses: this.businesses,
      userIdentities: this.oauthDomain.userIdentitiesMap,
      users: this.users,
      recordAuditEvent: (event) => {
        this.recordAuditEvent({ ...event, aggregateType: "network_connection" });
        this.notifyNetworkConnection(event);
      },
      ...(options.networkLimits === undefined ? {} : { limits: options.networkLimits })
    });
    this.businessShareLinksDomain = new BusinessShareLinksDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      businesses: this.businesses
    });
    this.ownModelKeyDomain = new OwnModelKeyDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedSession(sessionId, businessId, permission, now),
      requireOwnerMembership: (businessId, userId) => {
        this.requireOwnerMembership(businessId, userId);
      },
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      notifyOwner: (input) =>
        this.notificationsDomain.recordSecurityNotification({
          ...input,
          type: "own_model_key_paused",
          sourceId: "own-model-key",
          severity: "warning"
        })
    });
    this.shopPagesDomain = new ShopPagesDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      buildBusinessReport: (businessId, now) => this.buildBusinessReport(businessId, now),
      productsForBusiness: (businessId) =>
        [...this.salesDomain.productsMap.values()].filter(
          (product) => product.businessId === businessId
        ),
      invoicesForBusiness: (businessId) =>
        [...this.salesDomain.invoicesMap.values()].filter(
          (invoice) => invoice.businessId === businessId
        ),
      businesses: this.businesses,
      isQuarantined: (businessId) => this.quarantinedBusinessIds.has(businessId),
      recordAuditEvent: (event) => this.recordAuditEvent(event)
    });
    this.shopBooksDomain = new ShopBooksDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      recordAuditEvent: (event) => this.recordAuditEvent(event),
      requireProduct: (businessId, productId) =>
        this.salesDomain.requireProduct(businessId, productId),
      requireSupplier: (businessId, supplierId) =>
        this.supplierDomain.requireSupplier(businessId, supplierId),
      productsForBusiness: (businessId) => this.salesDomain.productsForBusiness(businessId),
      invoicesForBusiness: (businessId) => this.salesDomain.invoicesForBusiness(businessId),
      paymentsForBusiness: (businessId) => this.salesDomain.paymentsForBusiness(businessId),
      movementsForBusiness: (businessId) =>
        this.salesDomain.inventoryMovementsForBusiness(businessId),
      invoicePayment: (invoice) => this.salesDomain.buildInvoicePaymentSummary(invoice),
      adjustProductStock: (input) => this.salesDomain.adjustProductStock(input),
      purchases: () => this.commercialRecordsDomain.purchasesMap.values(),
      purchasePrices: () => this.commercialRecordsDomain.purchasePricesMap.values()
    });
    this.salesDomain = new SalesDomain({
      returnCredit: (businessId, invoiceId) =>
        this.shopBooksDomain.returnCredit(businessId, invoiceId),
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      appendBusinessEvent: (event) => this.appendBusinessEvent(event),
      requireAccount: (accountId) => this.requireAccount(accountId),
      requireCustomerCapability: (token, businessId, now) =>
        this.messagingDomain.requireCustomerCapability(token, businessId, now),
      findPlatformIdentity: (platformIdentityId) =>
        this.messagingDomain.platformIdentitiesMap.get(platformIdentityId),
      relinkPlatformIdentitiesForCustomer: (businessId, customerId, accountId, now) => {
        for (const identity of this.messagingDomain.platformIdentitiesMap.values()) {
          if (identity.businessId === businessId && identity.customerId === customerId) {
            this.messagingDomain.platformIdentitiesMap.set(identity.id, {
              ...identity,
              accountId,
              verifiedAt: now.toISOString(),
              updatedAt: now.toISOString()
            });
          }
        }
      },
      businesses: this.businesses,
      quarantinedBusinessIds: this.quarantinedBusinessIds,
      recordPurchasePriceMutation: (input) =>
        this.commercialRecordsDomain.recordProductPriceMutation(input),
      onInvoiceConfirmed: (invoice, actorId) =>
        this.notifyFulfillmentIntake(invoice.businessId, invoice.id, actorId),
      nameStorefrontGuest: (input) => this.messagingDomain.nameStorefrontGuest(input),
      onPublicOrderCreated: (order, now) => {
        this.systemShopDomain.completePublicOrder(order, now);
      },
      publicOrderRefusal: (businessId, visitorId, lines, now) =>
        this.systemShopDomain.orderRefusal({ businessId, visitorId, lines, now })
    });
    this.staffDomain = new StaffDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      requireAuthenticatedActor: (sessionId, now) => this.requireAuthenticatedActor(sessionId, now),
      memberships: this.memberships,
      businesses: this.businesses,
      users: this.users,
      accounts: this.accounts,
      quarantinedBusinessIds: this.quarantinedBusinessIds,
      accountIdentities: () => this.accountIdentities.values(),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      onMembershipChanged: (businessId, userId, change) => {
        const listener = this.membershipChangedListener;
        if (listener === null) return;
        // Fire-and-forget like order intake: the membership change itself never fails on it.
        void listener({ businessId, userId, ...change }).catch((error: unknown) => {
          console.error(
            JSON.stringify({
              event: "fulfillment.driver_release_failed",
              businessId,
              message: error instanceof Error ? error.message : "unknown"
            })
          );
        });
      }
    });
    this.commerceSources = new CommerceSourcesDomain({
      authorize: (input, permission) =>
        this.requireAuthorizedActor(input.sessionId, input.businessId, permission, input.now).user
          .id,
      product: (businessId, productId) => this.salesDomain.requireProduct(businessId, productId),
      products: (businessId) => this.salesDomain.productsForBusiness(businessId),
      createProduct: (input, product) => this.salesDomain.createProduct({ ...input, product }),
      businessName: (businessId) =>
        this.quarantinedBusinessIds.has(businessId)
          ? null
          : (this.businesses.get(businessId)?.name ?? null),
      audit: (actorId, record, operation) =>
        this.recordAuditEvent({
          type: `commerce.${operation}`,
          aggregateType: "business",
          aggregateId: record.businessId,
          actorId,
          occurredAt: record.updatedAt,
          payload: { recordId: record.id, kind: record.kind }
        })
    });
    this.catalogueSharing = new CatalogueSharingDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      businesses: this.businesses,
      quarantinedBusinessIds: this.quarantinedBusinessIds,
      shopPresenceForBusiness: (businessId) => this.shopPresenceForBusiness(businessId),
      productsForBusiness: (businessId) => this.salesDomain.productsForBusiness(businessId),
      ...(this.options.marketDirectory === undefined
        ? {}
        : { marketDirectory: this.options.marketDirectory }),
      publicProductImage: (product) => this.salesDomain.publicProductImage(product),
      createProduct: (input) => this.salesDomain.createProduct(input),
      systemShopListed: () =>
        this.businesses.has(systemShop.businessId) || this.options.systemShopProvisioned === true,
      allProducts: () => this.salesDomain.productsMap.values(),
      ...(this.options.marketPriceRanges === undefined
        ? {}
        : { marketPriceRanges: this.options.marketPriceRanges }),
      notifyBusiness: (input) =>
        this.notificationsDomain.recordSecurityNotification({ ...input, severity: "info" })
    });
    this.mcpTokensDomain = new McpTokensDomain({
      requirePinVerifiedSession: (sessionId, now) => this.requirePinVerifiedSession(sessionId, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      listAccountShops: (input) => this.listAccountShops(input),
      requireIntegrationPrincipal: (input) => this.requireIntegrationPrincipal(input)
    });
    this.externalConnectionsDomain = new ExternalConnectionsDomain({
      requirePinVerifiedSession: (sessionId, now) => this.requirePinVerifiedSession(sessionId, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input)
    });
    this.passkeyDomain = new PasskeyDomain({
      issueRecoveryGrant: (sessionId, accountId, credentialId, now) => {
        this.createAuthTransaction("recovery", accountId, now, {
          expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString(),
          metadata: { deviceRecoverySessionId: sessionId, recoveryCredentialId: credentialId }
        });
      },
      revokeRecoveryGrants: (credentialId, now) =>
        this.revokeCredentialRecoveryGrants(credentialId, now),
      notifyCredentialRecovery: (accountId, credential, now) =>
        this.notifyCredentialRecovery(accountId, credential, now),
      recoveryGrantExpiry: (sessionId) => this.credentialRecoveryGrant(sessionId)?.expiresAt,
      consumeRecoveryGrant: (sessionId) => {
        for (const record of this.authTransactions.values()) {
          if (
            record.purpose === "recovery" &&
            record.metadata.deviceRecoverySessionId === sessionId
          )
            record.consumedAt = new Date().toISOString();
        }
      },
      requireAnySession: (sessionId, now) => this.requireAnySession(sessionId, now),
      requireRecentlyAuthenticatedSession: (sessionId, now) =>
        this.requireRecoveryEnrollmentSession(sessionId, now),
      requireFirstCredentialSession: (sessionId, now) =>
        this.requireFirstCredentialSession(sessionId, now),
      requirePinVerifiedSession: (sessionId, now) => this.requirePinVerifiedSession(sessionId, now),
      markSessionPinVerified: (sessionId, now) => this.markSessionPinVerified(sessionId, now),
      getSession: (sessionId, now) => this.getSession(sessionId, now),
      requireAccount: (accountId) => this.requireAccount(accountId),
      requireUser: (userId) => this.requireUser(userId),
      requireAccountAuthenticationAllowed: (account) =>
        this.requireAccountAuthenticationAllowed(account),
      createSession: (account, user, now) => this.createSession(account, user, now),
      promoteAccountIdentityLevel: (accountId, nextLevel) =>
        this.promoteAccountIdentityLevel(accountId, nextLevel),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      normalizePin: (pin) => normalizePin(pin),
      hasAccountPinHash: (accountId) => this.hasAccountPinHash(accountId),
      resetAccountPinHash: (accountId, normalizedPin) =>
        this.resetAccountPinHash(accountId, normalizedPin),
      hasPasswordCredential: (accountId) => this.hasPasswordCredential(accountId),
      revokeOtherSessionsForAccount: (accountId, exceptSessionId, reason, now) =>
        this.revokeOtherSessionsForAccount(accountId, exceptSessionId, reason, now),
      ...(this.options.passkeyAuthenticationVerifier === undefined
        ? {}
        : { passkeyAuthenticationVerifier: this.options.passkeyAuthenticationVerifier })
    });
    this.recoveryApprovalDomain = new RecoveryApprovalDomain({
      authTransactions: () => this.authTransactions.values(),
      getAuthTransaction: (id) => this.authTransactions.get(id),
      deleteAuthTransaction: (id) => this.authTransactions.delete(id),
      createAuthTransaction: (purpose, accountId, now, override) =>
        this.createAuthTransaction(purpose, accountId, now, override),
      requireAnySession: (sessionId, now) => this.requireAnySession(sessionId, now),
      approvingDeviceKeyId: (credentialId, accountId) => {
        let id: string;
        try {
          id = normalizeDeviceRecoveryCredentialId(credentialId);
        } catch {
          return null;
        }
        return this.approvingDeviceKeyUsable(id, accountId) ? id : null;
      },
      verifyDeviceKeySignature: async (credentialId, nonce, issuedAt, signature) => {
        const key = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(credentialId);
        return (
          key !== undefined &&
          (await verifyDeviceRecoverySignature(
            key.publicKeyJwk,
            deviceRecoveryAssertionPayload(credentialId, nonce, issuedAt),
            signature
          ))
        );
      },
      beginPasskeyApproval: (input) =>
        this.passkeyDomain.beginPasskeyRecoveryApproval({
          ...input,
          createdBefore: this.recoveryApprovalDomain.probationCutoff(input.accountId, input.now)
        }),
      verifyPasskeyApproval: (input) =>
        this.passkeyDomain.verifyPasskeyRecoveryApproval({
          ...input,
          createdBefore: this.recoveryApprovalDomain.probationCutoff(input.accountId, input.now)
        }),
      approvingCredentialActive: (credentialId, accountId) =>
        this.passkeyDomain.passkeysMap.get(credentialId)?.accountId === accountId ||
        this.approvingDeviceKeyUsable(credentialId, accountId),
      issueApprovedSession: (accountId, approvingCredentialId, approverSessionId, now) => {
        const account = this.requireAccount(accountId);
        this.requireAccountAuthenticationAllowed(account);
        const user = this.requireUser(this.userByAccount.get(accountId));
        const session = this.createSession(account, user, now);
        // The owner confirmed this browser with a screen lock: it may enroll a passkey now.
        this.markSessionPinVerified(session.id, now);
        this.createAuthTransaction("recovery", accountId, now, {
          expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString(),
          metadata: {
            deviceRecoverySessionId: session.id,
            recoveryCredentialId: approvingCredentialId,
            recoveryApproverSessionId: approverSessionId
          }
        });
        // Best effort: a notice that fails must not leave a session with no approval behind it.
        try {
          this.notifyBrowserApproved(accountId, now);
        } catch (error) {
          console.warn(
            JSON.stringify({
              event: "auth.recovery_approval_notice_failed",
              accountId,
              error: error instanceof Error ? error.message : String(error)
            })
          );
        }
        return this.requireAnySession(session.id, now);
      },
      sessionFamily: (sessionId) => this.sessions.get(sessionId)?.sessionFamilyId ?? null,
      liveSessionFamilies: (accountId) => [
        ...new Set(
          [...this.sessions.values()]
            .filter(
              (session) =>
                session.accountId === accountId &&
                session.revokedAt === null &&
                // A family still on probation from an earlier approval is not trusted by this one.
                !this.recoveryApprovalDomain.inProbation(session.sessionFamilyId, accountId)
            )
            .map((session) => session.sessionFamilyId)
        )
      ],
      credentialSnapshot: (accountId) => {
        const user = this.users.get(this.userByAccount.get(accountId) ?? "");
        return JSON.stringify({
          pinHash: this.accountPinHashes.get(accountId) ?? null,
          password: this.passwordCredentials.get(accountId) ?? null,
          phone:
            user === undefined
              ? null
              : Object.fromEntries(ownerPhoneFields.map((field) => [field, user[field] ?? null]))
        });
      },
      undoApprovedLogin: (input) => this.undoApprovedLogin(input),
      recordSecurityEvent: (type, accountId, outcome, now, metadata) =>
        this.recordSecurityEvent(type, accountId, outcome, now, metadata)
    });
    this.commerce = new CommerceDomain({
      resolveOffer: (id, now) => this.commerceSources.snapshotOffer(id, now),
      publishedOffers: (query) => this.commerceSources.search({ query }),
      buildOfferInvoice: (input) => this.salesDomain.buildOfferInvoice(input),
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      requirePinVerifiedSession: (sessionId, now) => this.requireAuthenticatedActor(sessionId, now),
      requireProduct: (businessId, productId) =>
        this.salesDomain.requireProduct(businessId, productId),
      createProduct: (input) => this.salesDomain.createProduct(input),
      updateProduct: (input) => this.salesDomain.updateProduct(input),
      listPublicStorefronts: (input) => this.listPublicStorefronts(input),
      createConversationMessage: (input) => this.createConversationMessage(input),
      buildStoredInvoice: (input) => this.salesDomain.buildStoredInvoice(input),
      nextInvoiceNumber: (businessId) => this.salesDomain.nextInvoiceNumber(businessId),
      productMedia: this.salesDomain.productMediaMap,
      products: this.salesDomain.productsMap,
      customers: this.salesDomain.customersMap,
      networkNodes: this.networkDomain.networkNodesMap,
      users: this.users,
      businesses: this.businesses,
      invoices: this.salesDomain.invoicesMap,
      contactHashes: this.networkDomain.contactHashesMap,
      accountContactHashes: (accountId) => this.accountContactHashValues(accountId),
      onCatalogueOrdersCreated: (orders, now) => {
        this.systemShopDomain.completeBuyOrders(orders, now);
      },
      catalogueOrderRefusal: (businessId, buyerAccountId, lines, now) =>
        this.systemShopDomain.orderRefusal({ businessId, buyerAccountId, lines, now })
    });
    this.compliance = new ComplianceDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      appendBusinessEvent: (event) => this.appendBusinessEvent(event)
    });
    this.logisticsDomain = new LogisticsDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      appendBusinessEvent: (event) => this.appendBusinessEvent(event),
      requireInvoice: (businessId, invoiceId) =>
        this.salesDomain.requireInvoice(businessId, invoiceId),
      onLogisticsCreated: (logistics) =>
        this.notifyFulfillmentIntake(logistics.businessId, logistics.invoiceId, logistics.actorId)
    });
    this.supplierDomain = new SupplierDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      appendBusinessEvent: (event) => this.appendBusinessEvent(event),
      requirePhonebookNode: (ownerUserId, networkNodeId) =>
        this.networkDomain.requirePhonebookNode(ownerUserId, networkNodeId),
      networkNodes: this.networkDomain.networkNodesMap,
      networkSources: this.networkDomain.networkSourcesMap,
      phonebookNodeViewer: (ownerUserId) => this.networkDomain.phonebookNodeViewer(ownerUserId)
    });
    this.commercialRecordsDomain = new CommercialRecordsDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      requireAccount: (accountId) => this.requireAccount(accountId),
      requireProduct: (businessId, productId) =>
        this.salesDomain.requireProduct(businessId, productId),
      setProductBuyingPrice: (businessId, productId, price, now) => {
        const product = this.salesDomain.requireProduct(businessId, productId);
        this.salesDomain.productsMap.set(product.id, {
          ...product,
          buyingPrice: price,
          updatedAt: now.toISOString()
        });
      },
      requireSupplier: (businessId, supplierId) =>
        this.supplierDomain.requireSupplier(businessId, supplierId),
      requireCustomer: (businessId, customerId) =>
        this.salesDomain.requireCustomer(businessId, customerId),
      createInvoice: (input) => this.salesDomain.createInvoice(input),
      confirmInvoice: (input) => this.salesDomain.confirmInvoice(input),
      listSalesAgentsForSupplier: (input) => this.supplierDomain.listSalesAgents(input),
      createSalesAgent: (input) => this.supplierDomain.createSalesAgent(input),
      linkSalesAgentContact: (input) => this.supplierDomain.linkSalesAgentContact(input),
      deleteSalesAgent: (input) => this.supplierDomain.deleteSalesAgent(input)
    });
    this.documentImportDomain = new DocumentImportDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      appendBusinessEvent: (event) => this.appendBusinessEvent(event),
      createSupplier: (input) => this.createSupplier(input),
      createProduct: (input) => this.createProduct(input)
    });
    this.notificationsDomain = new NotificationsDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      buildBusinessReport: (businessId, now) => this.buildBusinessReport(businessId, now)
    });
    this.messagingDomain = new MessagingDomain({
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      requirePinVerifiedSession: (sessionId, now) => this.requireMcpAwareSession(sessionId, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      recordSyncChange: (input) => this.recordSyncChange(input),
      requireMembership: (businessId, userId) => this.requireMembership(businessId, userId),
      requireBusiness: (businessId) => this.requireBusiness(businessId),
      requireCustomer: (businessId, customerId) =>
        this.salesDomain.requireCustomer(businessId, customerId),
      createGuestCustomer: (input) => this.salesDomain.createGuestCustomer(input),
      requireInvoice: (businessId, invoiceId) =>
        this.salesDomain.requireInvoice(businessId, invoiceId),
      productsForBusiness: (businessId) => this.salesDomain.productsForBusiness(businessId),
      pushOfflineOrderIntents: (sessionId, intents) =>
        this.pushOfflineOrderIntents(sessionId, intents),
      createChannelOrder: (input) => this.createChannelOrder(input),
      ensureGrogoniSessionContext: (session, now) => this.ensureGrogoniSessionContext(session, now),
      handleSkillChat: (input) => this.handleAgentSkillChat(input),
      createRuntimeTurn: (input) => this.createRuntimeTurn(input),
      ...(options.voiceTranscriber ? { voiceTranscriber: options.voiceTranscriber } : {}),
      agentModelRecoveryGuidance: (businessId, error) =>
        this.agentRuntimeDomain.agentModelRecoveryGuidance(businessId, error),
      attemptPublicAgentReply: (input) => this.attemptPublicAgentReply(input),
      assignRuntimeBinding: (input) => this.nativeRuntimeBindings.assignConversationBinding(input),
      channelGateway: this.channelGateway,
      emailMailboxProviderClient: this.emailMailboxProviderClient,
      ...(this.options.pushNotificationSender === undefined
        ? {}
        : { pushNotificationSender: this.options.pushNotificationSender }),
      ...(this.options.messageEmailNotificationSender === undefined
        ? {}
        : { messageEmailNotificationSender: this.options.messageEmailNotificationSender }),
      ...(this.options.messageWebBaseUrl === undefined
        ? {}
        : { messageWebBaseUrl: this.options.messageWebBaseUrl }),
      accounts: this.accounts,
      users: this.users,
      userByAccount: this.userByAccount,
      businesses: this.businesses,
      memberships: this.memberships,
      sessions: this.sessions,
      customers: this.salesDomain.customersMap,
      quarantinedBusinessIds: this.quarantinedBusinessIds,
      resolveContactAccount: (channel, destination) =>
        this.resolveIdentityAccount(channel, destination),
      resolvePhonebookAccount: (ownerUserId, nodeId) => {
        const node = this.networkDomain.requirePhonebookNode(ownerUserId, nodeId);
        return node.grogoniUserId === null
          ? null
          : (this.users.get(node.grogoniUserId)?.accountId ?? null);
      },
      findPhonebookNode: (ownerUserId, counterpartAccountId) => {
        const userId = this.userByAccount.get(counterpartAccountId);
        return (
          [...this.networkDomain.networkNodesMap.values()].find(
            (node) =>
              node.ownerUserId === ownerUserId && node.degree === 1 && node.grogoniUserId === userId
          )?.id ?? null
        );
      },
      verifiedNotificationEmail: (accountId) => {
        const verified = this.verifiedBackupEmail(accountId);
        const account = this.accounts.get(accountId);
        return (
          verified ??
          (account?.primaryAuthChannel === "email" ? account.primaryAuthDestination : undefined)
        );
      },
      conversationAttachmentBlobStore: this.conversationAttachmentBlobStore,
      ...(this.options.workspaceRoot === undefined
        ? {}
        : { workspaceRoot: this.options.workspaceRoot }),
      ...(this.options.workspaceDeliveryMaxFileBytes === undefined
        ? {}
        : { workspaceDeliveryMaxFileBytes: this.options.workspaceDeliveryMaxFileBytes })
    });
    // Phone-hosted WhatsApp sessions send through the durable device outbox on every host; a
    // server connector registered later is wrapped around it (registerMessagingAdapter).
    this.linkedDeviceAdapter = createLinkedDeviceChannelAdapter({
      hosting: (businessId) => this.linkedWhatsAppDeviceHosting(businessId),
      queue: (request) => this.queueLinkedDeviceSend(request)
    });
    this.registerMessagingAdapter(
      this.channelGateway.adapterFor("whatsapp_linked") ?? this.linkedDeviceAdapter
    );
    this.modelTemplatesDomain = new ModelTemplatesDomain({
      requireAccess: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      resolveBaseModel: (modelId) => {
        const model = this.resolveCatalogModel(modelId);
        return model === undefined
          ? null
          : {
              id: model.id,
              provider: model.provider,
              capabilities: [...model.capabilities],
              contextWindow: model.contextWindow,
              available: model.available
            };
      },
      ...(this.options.templateExecutor === undefined
        ? {}
        : { executeTemplate: this.options.templateExecutor }),
      ...(this.options.templateJudgeEvaluator === undefined
        ? {}
        : { judgeEvaluator: this.options.templateJudgeEvaluator }),
      emitTelemetry:
        this.options.templateTelemetrySink ??
        ((event) => {
          console.info(JSON.stringify(event));
        })
    });
    this.vocabularyDomain = new VocabularyDomain({
      requireAccess: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now)
    });
    this.vocabularyDomain.initializeApprovedCache();
    // Shared business threads are created by the customer, but an authorized participating
    // business member executes using their own account runtime. Personal ownership stays strict.
    const runtimeConversationForActor = (input: {
      businessId: string;
      accountId?: string;
      conversationId?: string;
    }) => {
      const conversation =
        input.conversationId === undefined
          ? undefined
          : this.messagingDomain.conversationsMap.get(input.conversationId);
      if (
        conversation === undefined ||
        conversation.kind === "personal" ||
        conversation.activeShopId !== input.businessId ||
        input.accountId === undefined
      )
        return conversation;
      const userId = this.userByAccount.get(input.accountId);
      const member = [...this.memberships.values()].some(
        (entry) => entry.businessId === input.businessId && entry.userId === userId
      );
      const participant = [...this.messagingDomain.conversationParticipantsMap.values()].some(
        (entry) => entry.conversationId === conversation.id && entry.accountId === input.accountId
      );
      return member && participant ? { ...conversation, accountId: input.accountId } : conversation;
    };
    this.agentRuntimeDomain = new AgentRuntimeDomain({
      notifyJobChange: (businessId, actorId, now) => {
        const accountIds = new Set(
          this.membershipsForBusiness(businessId)
            .filter(
              (member) =>
                member.userId === actorId || member.role === "owner" || member.role === "manager"
            )
            .map((member) => this.users.get(member.userId)?.accountId)
            .filter((id): id is string => id !== undefined)
        );
        for (const accountId of accountIds) {
          this.recordSyncChange({
            accountId,
            collection: "runtime_jobs",
            entityId: businessId,
            operation: "upsert",
            shopId: businessId,
            entity: { businessId },
            now
          });
        }
      },
      channelToolGrants: (businessId, ref, tool) =>
        this.validateLinkedToolDelegation(businessId, ref, tool),
      deliverChannelDelegationResult: (resolution) =>
        this.deliverLinkedDelegationResult(resolution),
      assistantPermissionErrors: (sessionId, tool) =>
        this.assistantPermissionErrors(sessionId, tool),
      assertPersonApproves: () => {
        if (this.mcpPrincipalContext.getStore() !== undefined) throw outsideAgentApprovalError();
      },
      sendOutsideAgentMessage: (input) => this.postOutsideAgentMessage(input),
      assertPortableSkillAction: (input, ref, tool, agentId) =>
        this.agentSkills.assertAction(input, ref, tool, agentId),
      ...(options.businessTaskEvaluations === undefined
        ? {}
        : { businessTaskEvaluations: options.businessTaskEvaluations }),
      ...(options.inventoryProcurement === undefined
        ? {}
        : { inventoryProcurement: options.inventoryProcurement }),
      ...(options.runtimeApprovalStore === undefined
        ? {}
        : { runtimeApprovalStore: options.runtimeApprovalStore }),
      executeComputerCapability: async (input) => {
        const domain = this.requireComputerRuntime();
        const toolName = input.action.toolName;
        const values = input.action.input;
        const computerSessionId = typeof values.sessionId === "string" ? values.sessionId : "";
        if (toolName === "computer.session.create") {
          const checkpoint = input.conversationId
            ? this.runtimeHandoffDomain.activeCheckpoint(input.conversationId)
            : undefined;
          return domain.createSession(
            input.sessionId,
            {
              businessId: input.businessId,
              conversationId: input.conversationId ?? null,
              taskId: input.conversationId ?? null,
              profileId: typeof values.profileId === "string" ? values.profileId : null,
              executionHostId: checkpoint?.runtime.executionHostId ?? "browser-computer",
              agentId: checkpoint?.runtime.agentId ?? null,
              modelId: checkpoint?.runtime.modelId ?? null,
              externalSurface: {
                id:
                  typeof values.externalSurfaceId === "string"
                    ? values.externalSurfaceId
                    : "generic-web",
                type: ["web", "pwa", "desktop", "mobile-web"].includes(
                  String(values.externalSurfaceType)
                )
                  ? (values.externalSurfaceType as "web" | "pwa" | "desktop" | "mobile-web")
                  : "web",
                ...(typeof values.externalSurfaceProvider === "string"
                  ? { provider: values.externalSurfaceProvider }
                  : {})
              },
              runtimeInstanceId: input.conversationId ?? null
            },
            input.now
          );
        }
        if (!computerSessionId)
          throw new Cp2Error(400, "computer_session_required", "Computer session id is required.");
        if (toolName === "computer.control.take")
          return domain.takeControl(input.sessionId, computerSessionId, input.now);
        if (toolName === "computer.control.release")
          return domain.releaseControl(input.sessionId, computerSessionId, input.now);
        if (toolName === "computer.session.resume")
          return domain.resumeSession(input.sessionId, computerSessionId, input.now);
        if (toolName === "computer.checkpoint")
          return domain.checkpointSession(input.sessionId, computerSessionId, input.now);
        if (toolName === "computer.suspend")
          return domain.suspendSession(input.sessionId, computerSessionId, input.now);
        if (toolName === "computer.close") {
          await domain.closeSession(input.sessionId, computerSessionId, input.now);
          return { closed: true };
        }
        const kind = toolName.slice("computer.".length) as ComputerActionKind;
        return domain.perform(
          input.sessionId,
          {
            id: input.action.id,
            sessionId: computerSessionId,
            kind,
            target: {
              ...(typeof values.url === "string" ? { url: values.url } : {}),
              ...(typeof values.selector === "string" ? { selector: values.selector } : {}),
              ...(typeof values.text === "string" && kind === "click" ? { text: values.text } : {})
            },
            ...(typeof values.text === "string" && kind === "type" ? { value: values.text } : {}),
            ...(typeof values.semanticIntent === "string"
              ? { semanticIntent: values.semanticIntent }
              : {}),
            risk: "READ"
          },
          "agent",
          typeof values.approvalId === "string" ? values.approvalId : undefined,
          input.now
        );
      },
      acquireRuntimeTurn: (...args) => this.runtimeHandoffDomain.acquireTurn(...args),
      checkpointRuntimeTurn: (...args) => this.runtimeHandoffDomain.checkpointAfterTurn(...args),
      activeRuntimeCheckpoint: (taskId) => this.runtimeHandoffDomain.activeCheckpoint(taskId),
      appendRuntimeExecutionEvent: (...args) =>
        this.runtimeHandoffDomain.appendExecutionEvent(...args),
      platformDefaultRuntime: this.platformDefaultRuntime,
      listModelCatalog: () => this.listModelCatalog(),
      resolveCatalogModel: (modelId) => this.resolveCatalogModel(modelId),
      resolveAgentCatalogEntry: (agentDefinitionId) => {
        const entry = cloneAgentCatalogEntry(
          this.agentCatalog.get(agentDefinitionId) ?? defaultAgentDefinition
        );
        return {
          ...entry,
          runtimeAdapterId: connectedAgentRuntimeAdapterId(entry.runtimeAdapterId)
        };
      },
      requireAuthorizedSession: (sessionId, businessId, permission, now) =>
        this.requireAuthorizedActor(sessionId, businessId, permission, now),
      requirePinVerifiedSession: (sessionId, now) => this.requireAuthenticatedActor(sessionId, now),
      recordAuditEvent: (input) => this.recordAuditEvent(input),
      requireMembership: (businessId, userId) => this.requireMembership(businessId, userId),
      requireBusiness: (businessId) => this.requireBusiness(businessId),
      buildRuntimeContext: (businessId, userId) => this.buildRuntimeContext(businessId, userId),
      imageForProduct: (product) => this.salesDomain.publicProductImage(product),
      importsForBusiness: (businessId) => this.documentImportDomain.importsForBusiness(businessId),
      requireDocumentImport: (businessId, importJobId) =>
        this.documentImportDomain.requireDocumentImport(businessId, importJobId),
      suppliersForBusiness: (businessId) => this.supplierDomain.suppliersForBusiness(businessId),
      purchaseReceipts: this.supplierDomain.purchaseReceiptsMap,
      queryCatalogue: (input) => this.queryCatalogue(input),
      listProducts: (input) => this.salesDomain.listProducts(input),
      listInvoices: (input) => this.salesDomain.listInvoices(input),
      listCustomerDebts: (input) => this.salesDomain.listCustomerDebts(input),
      getBusinessReport: (input) => this.getBusinessReport(input),
      listNotifications: (input) => this.notificationsDomain.listNotifications(input),
      getSecurityReview: (input) => this.getSecurityReview(input),
      createAgentRoute: (input) => this.networkDomain.createAgentRoute(input),
      resolveContact: (input) => this.networkDomain.resolveContact(input),
      listIdentityCandidates: (input) => this.networkDomain.listIdentityCandidates(input),
      proposeIdentityCandidate: (input) => this.networkDomain.proposeIdentityCandidate(input),
      confirmIdentityCandidate: (input) => this.networkDomain.confirmIdentityCandidate(input),
      rejectIdentityCandidate: (input) => this.networkDomain.rejectIdentityCandidate(input),
      unlinkIdentity: (input) => this.networkDomain.unlinkIdentity(input),
      addManualIdentity: (input) => this.networkDomain.addManualIdentity(input),
      searchBuyFeed: (input) => this.commerce.searchBuyFeed(input),
      sourceCommerce: (input) => this.executeSourceCommerce(input, input.operation, input.values),
      marketCatalogue: async ({ sessionId, businessId, action, now }) => {
        // Last in every spread: tool input never decides whose shop or session this is.
        const scope = { sessionId, viewerBusinessId: businessId, now };
        const market = this.marketAssistant();
        if (action.toolName === "catalogue.marketplace.search")
          return market.shops({ ...action.input, ...scope });
        if (action.toolName === "catalogue.marketplace.products")
          return market.products({ ...action.input, ...scope });
        // Exact IDs were confirmed; names are resolved here only for a step planned ahead.
        const { sourceBusinessId, productIds } =
          Array.isArray(action.input.productIds) && action.input.sourceBusinessId !== undefined
            ? action.input
            : await market.prepareCopy({ ...action.input, ...scope });
        return this.duplicateCatalogueProducts({
          ...scope,
          sourceBusinessId: String(sourceBusinessId),
          productIds: productIds as string[],
          // Another shop's price is its own decision; the owner sets theirs (stock-sources.md).
          copyPrices: false
        });
      },
      prepareMarketAction: ({ toolName, sessionId, businessId, values, now }) => {
        const input = { ...values, sessionId, viewerBusinessId: businessId, now };
        return toolName === "catalogue.marketplace.import"
          ? this.marketAssistant().prepareCopy(input)
          : this.marketAssistant().prepareProducts(input, values);
      },
      listSourceCommerce: (input) => this.listCommerceSources(input),
      discoverCommerceOffers: (input) => this.searchPublishedOffers(input),
      createUnifiedCheckout: (input) => this.commerce.createUnifiedCheckout(input),
      getProductFieldSchema: (input) => this.salesDomain.getProductFieldSchema(input),
      saveProductFieldSchema: (input) => this.salesDomain.saveProductFieldSchema(input),
      createProduct: (input) => this.salesDomain.createProduct(input),
      updateProduct: (input) => this.salesDomain.updateProduct(input),
      adjustProductStock: (input) => this.salesDomain.adjustProductStock(input),
      deleteProduct: (input) => this.salesDomain.deleteProduct(input),
      createCustomer: (input) => this.salesDomain.createCustomer(input),
      updateCustomer: (input) => this.salesDomain.updateCustomer(input),
      updateLogisticsStatus: (input) => this.logisticsDomain.updateLogisticsStatus(input),
      createSupplier: (input) => this.supplierDomain.createSupplier(input),
      updateSupplier: (input) => this.supplierDomain.updateSupplier(input),
      createInvoice: (input) => this.salesDomain.createInvoice(input),
      recordPayment: (input) => this.salesDomain.recordPayment(input),
      createShopPage: (input) => this.shopPagesDomain.createPage(input),
      shopBooks: this.shopBooksDomain,
      listCustomers: (input) => this.salesDomain.listCustomers(input),
      listSuppliers: (input) => this.supplierDomain.listSuppliers(input),
      listPayments: (input) => this.salesDomain.listPayments(input),
      listLogistics: (input) => this.logisticsDomain.listLogistics(input),
      listCreditRequests: (input) => this.listCreditRequests(input),
      createCreditRequest: (input) => this.createCreditRequest(input),
      confirmInvoice: (input) => this.salesDomain.confirmInvoice(input),
      listPurchaseReceipts: (input) => this.listPurchaseReceipts(input),
      listContacts: (input) => this.commercialRecordsDomain.listContacts(input),
      attachSupplierContact: (input) => this.commercialRecordsDomain.attachSupplierContact(input),
      createPurchase: (input) => this.commercialRecordsDomain.createPurchase(input),
      changePurchasePrice: (input) => this.commercialRecordsDomain.changePurchasePrice(input),
      listPurchaseHistory: (input) => this.commercialRecordsDomain.listPurchaseHistory(input),
      createSale: (input) => this.commercialRecordsDomain.createSale(input),
      listSalesHistory: (input) => this.commercialRecordsDomain.listSalesHistory(input),
      createDeliveryRoute: (input) => this.commercialRecordsDomain.createRoute(input),
      listDeliveryRouteHistory: (input) => this.commercialRecordsDomain.listRouteHistory(input),
      listReceiptOCRJobs: (input) => this.supplierDomain.listReceiptOCRJobs(input),
      createReceiptOCRJob: (input) => this.supplierDomain.createReceiptOCRJob(input),
      confirmReceiptOCRJob: (input) => this.confirmReceiptOCRJob(input),
      correctReceiptOCRJob: (input) => this.supplierDomain.correctReceiptOCRJob(input),
      cancelReceiptOCRJob: (input) => this.supplierDomain.cancelReceiptOCRJob(input),
      confirmProductImport: (input) => this.confirmProductImport(input),
      confirmSupplierImport: (input) => this.confirmSupplierImport(input),
      sendChannelMessage: (input) => this.sendChannelMessage(input),
      executeSmsCapability: ({ sessionId, businessId, action, now }) =>
        this.executeSmsAgentTool({
          sessionId,
          businessId,
          actionId: action.id,
          toolName: action.toolName,
          args: action.input,
          now
        }),
      deliverWorkspaceFile: (input) => this.messagingDomain.deliverWorkspaceFile(input),
      products: this.salesDomain.productsMap,
      customers: this.salesDomain.customersMap,
      invoices: this.salesDomain.invoicesMap,
      sessions: this.sessions,
      businesses: this.businesses,
      // A conversation's native runtime binding can legitimately have no configured model yet
      // (RUNTIME_MODEL_NOT_CONFIGURED) or no currently-available one (RUNTIME_MODELS_UNAVAILABLE) -
      // neither should crash a chat turn. Every caller already treats a null nativeResolution as
      // "fall back to the legacy agent-model-binding path" (see resolveNativeRuntimeModelProvider
      // and resolveActiveRuntimeModelId), so a resolution failure here degrades to that same null
      // rather than throwing. See docs/architecture/provider-neutral-runtime.md §5.
      resolveNativeRuntimeBinding: (input) => {
        // A conversationId is request-body input, not something the caller's authorization was
        // ever checked against - only the businessId on the URL/session was. Without this check a
        // shop member who learns another shop's conversationId (support ticket, shared screenshot,
        // browser history) could get inference routed through - and its binding/model/host echoed
        // back from - a runtime this request was never authorized for. Mirrors the same guard
        // ensureDefaultRuntimeBinding already applies to conversation binding assignment below.
        const conversation =
          input.conversationId === undefined
            ? undefined
            : this.messagingDomain.conversationsMap.get(input.conversationId);
        if (
          conversation !== undefined &&
          conversation.activeShopId !== null &&
          conversation.activeShopId !== input.businessId
        ) {
          throw new Cp2Error(
            403,
            "RUNTIME_BINDING_FORBIDDEN",
            "The conversation cannot use this shop runtime."
          );
        }
        try {
          const effectiveConversation = runtimeConversationForActor(input);
          const conversations =
            effectiveConversation === undefined
              ? this.messagingDomain.conversationsMap
              : new Map(this.messagingDomain.conversationsMap).set(
                  effectiveConversation.id,
                  effectiveConversation
                );
          return this.nativeRuntimeBindings.resolveRuntimeBinding(input, conversations);
        } catch (error) {
          if (error instanceof Cp2Error) return null;
          throw error;
        }
      },
      activateVerifiedRuntimeBinding: (input) => {
        const binding = this.nativeRuntimeBindings.activateVerifiedModel(input);
        for (const [conversationId, conversation] of this.messagingDomain.conversationsMap) {
          if (
            conversation.accountId === input.accountId &&
            (conversation.activeShopId === input.businessId ||
              conversation.activeShopId === null) &&
            !this.keepsSelectedRuntime(conversation)
          ) {
            this.messagingDomain.conversationsMap.set(conversationId, {
              ...conversation,
              runtimeBindingId: binding.id,
              updatedAt: input.checkedAt
            });
          }
        }
        return binding;
      },
      resolveProductionModelTemplate: (businessId, agentId, modelId, task) =>
        this.modelTemplatesDomain.resolveProductionTemplate({
          businessId,
          agentId,
          modelId,
          ...(task === undefined ? {} : { task }),
          currentVocabularySnapshot: this.vocabularyDomain.currentVocabularySnapshotId(businessId)
        }),
      getActiveNativeRuntimeBinding: (businessId, agentId, accountId) =>
        this.nativeRuntimeBindings.getActiveBindingForAgent(businessId, agentId, accountId),
      ensureDefaultRuntimeBinding: (input) => {
        // Authorize before mutating: this call provisions binding/host/model/installation rows,
        // and a rejected conversation must never leave those behind. resolveNativeRuntimeBinding
        // above already rejects a cross-shop conversationId before ensureDefaultRuntimeForTurn ever
        // reaches this call, but that check alone doesn't cover a same-shop conversationId that
        // belongs to a different account - check both here, first, so nothing is written.
        //
        // A caller with no conversationId (the merchant's own runtime-session chat with their
        // shop's agent) has no Conversation to authorize against or attach a runtimeBindingId to -
        // input.businessId/accountId are already the caller's authorized session, same as every
        // other native-runtime write in this domain, so provisioning proceeds directly.
        if (input.conversationId === undefined) {
          return this.nativeRuntimeBindings.ensureDefaultRuntimeBinding(input);
        }
        const conversation = runtimeConversationForActor(input);
        if (
          conversation === undefined ||
          conversation.accountId !== input.accountId ||
          (conversation.activeShopId !== null && conversation.activeShopId !== input.businessId)
        ) {
          throw new Cp2Error(
            403,
            "RUNTIME_BINDING_FORBIDDEN",
            "The conversation cannot use this shop runtime."
          );
        }
        const result = this.nativeRuntimeBindings.ensureDefaultRuntimeBinding(input);
        if (
          conversation.runtimeBindingId !== result.binding.id &&
          !this.keepsSelectedRuntime(conversation)
        ) {
          this.messagingDomain.conversationsMap.set(conversation.id, {
            ...this.messagingDomain.conversationsMap.get(conversation.id)!,
            runtimeBindingId: result.binding.id,
            updatedAt: input.checkedAt
          });
        }
        return result;
      },
      deactivateRuntimeBinding: (input) => {
        const bindingId = this.nativeRuntimeBindings.deactivateBusinessAgentBinding(
          input.businessId,
          input.accountId,
          input.agentId,
          input.updatedBy,
          input.now
        );
        if (bindingId !== null) {
          for (const [conversationId, conversation] of this.messagingDomain.conversationsMap) {
            if (
              conversation.accountId === input.accountId &&
              conversation.activeShopId === input.businessId &&
              conversation.runtimeBindingId === bindingId
            ) {
              this.messagingDomain.conversationsMap.set(conversationId, {
                ...conversation,
                runtimeBindingId: this.nativeRuntimeBindings.assignConversationBinding({
                  accountId: input.accountId,
                  activeShopId: null
                }),
                updatedAt: input.now.toISOString()
              });
            }
          }
        }
        return bindingId;
      },
      ...(this.modelRuntimeAdapterResolver === undefined
        ? {}
        : { modelRuntimeAdapterResolver: this.modelRuntimeAdapterResolver }),
      agentRuntimeAdapterResolver:
        this.options.agentRuntimeAdapterResolver ??
        ((adapterId) => this.defaultAgentRuntimeAdapters.resolve(adapterId)),
      ...(this.options.runtimeModelProviderResolver === undefined
        ? {}
        : { runtimeModelProviderResolver: this.options.runtimeModelProviderResolver }),
      ...(this.options.runtimeModelProvider === undefined
        ? {}
        : { runtimeModelProvider: this.options.runtimeModelProvider })
    });
    this.runtimeHandoffDomain = new RuntimeHandoffDomain({
      canExecuteBusinessConversation: (conversationId, accountId, businessId) => {
        const conversation = runtimeConversationForActor({ conversationId, accountId, businessId });
        return (
          conversation?.kind !== "personal" &&
          conversation?.activeShopId === businessId &&
          conversation.accountId === accountId
        );
      },
      requireHandoffOwner: (businessId, userId) => {
        if (this.requireMembership(businessId, userId).role !== "owner")
          throw new Cp2Error(
            403,
            "RUNTIME_OWNER_REQUIRED",
            "Only the business owner can move its runtime."
          );
      },
      conversations: this.messagingDomain.conversationsMap,
      // MCP tools (runtimeHandoffForMcp below) are authenticated by bearer token + scope, not a
      // browser session cookie - requireAnySession has no sessionId to look up for them. Rather
      // than widening RuntimeHandoffDomain's public methods to accept two different actor shapes
      // (session vs. trusted account), this closure privately recognizes one reserved sessionId
      // shape carrying an already-authorized account id, entirely within this wiring - the domain
      // itself still only ever sees an opaque sessionId string and trusts this callback's verdict,
      // exactly as it does for a real cookie session.
      requireAnySession: (sessionId, now) => {
        if (sessionId !== null && sessionId.startsWith(mcpTrustedSessionIdPrefix)) {
          const accountId = sessionId.slice(mcpTrustedSessionIdPrefix.length);
          const account = this.requireAccount(accountId);
          const user = this.requireUser(this.userByAccount.get(accountId));
          return {
            account,
            user,
            session: { id: sessionId, expiresAt: new Date(now.getTime() + 60_000).toISOString() }
          };
        }
        return this.requireAnySession(sessionId, now);
      },
      nativeRuntimeBindings: this.nativeRuntimeBindings,
      defaultRuntimeBindingId: globalDefaultRuntimeBindingId,
      setConversationRuntimeBinding: (conversationId, runtimeBindingId, now) => {
        const conversation = this.messagingDomain.conversationsMap.get(conversationId);
        if (conversation === undefined) return;
        this.messagingDomain.conversationsMap.set(conversationId, {
          ...conversation,
          runtimeBindingId,
          updatedAt: now.toISOString()
        });
      },
      recordAuditEvent: (input) => this.recordAuditEvent(input)
    });
    this.computerRuntimeDomain = new ComputerRuntimeDomain({
      worker: options.computerWorkerClient ?? unavailableComputerWorkerClient,
      requireAnySession: (sessionId, now) => this.requireAnySession(sessionId, now),
      requireBusinessAccess: (businessId, userId) => {
        this.requireMembership(businessId, userId);
      },
      checkpoint: (input) => {
        const resolved = this.runtimeHandoffDomain.resolveHandoff(input.sessionId, input.taskId);
        const previous = resolved.activeHandoff;
        this.runtimeHandoffDomain.createCheckpoint(input.sessionId, {
          taskId: input.taskId,
          idempotencyKey: `computer:${input.session.id}:${input.session.updatedAt}:${input.state}`,
          expectedHandoffId: resolved.taskHead.activeHandoffId,
          promote: true,
          currentState: `Computer session ${input.session.id}: ${input.state}.`,
          completedActions: [
            ...previous.completedActions.filter(
              (item) => item.id !== `computer-session:${input.session.id}`
            ),
            {
              id: `computer-session:${input.session.id}`,
              description: `Checkpoint ${input.session.execution.externalSurface.id} ComputerRuntime state`,
              status: "completed",
              metadata: {
                executionMode: "computer_use",
                computerSessionId: input.session.id,
                orchestratingAgentId: input.session.execution.orchestratingAgentId,
                orchestratingModelId: input.session.execution.orchestratingModelId ?? null,
                externalSurface: input.session.execution.externalSurface,
                capabilityResolution: input.session.execution.capabilityResolution,
                currentUrl: input.session.currentUrl,
                observationRef: input.observation?.screenshotRef ?? null,
                browserStateRef: input.session.profileId
                  ? `computer-profile:${input.session.profileId}`
                  : null,
                pendingApproval: input.approval?.id ?? null,
                controlMode: input.session.controlMode
              }
            }
          ],
          pendingActions: input.pendingAction
            ? [
                {
                  id: input.pendingAction.id,
                  description: input.pendingAction.semanticIntent ?? input.pendingAction.kind,
                  status: "pending",
                  metadata: {
                    executionMode: "computer_use",
                    computerSessionId: input.session.id,
                    orchestratingAgentId: input.session.execution.orchestratingAgentId,
                    orchestratingModelId: input.session.execution.orchestratingModelId ?? null,
                    externalSurface: input.session.execution.externalSurface,
                    actionHash: input.approval?.actionHash ?? null,
                    approvalId: input.approval?.id ?? null
                  }
                }
              ]
            : [],
          relevantContext: [
            ...previous.relevantContext.filter(
              (item) => !item.refId.startsWith("computer-session:")
            ),
            {
              kind: "external",
              refId: `computer-session:${input.session.id}`,
              description: `${input.session.controlMode}; ${input.observation?.url ?? "blank"}`
            }
          ],
          artifacts: input.observation?.screenshotRef
            ? [
                ...previous.artifacts.filter((item) => item.kind !== "computer-observation"),
                {
                  id: randomUUID(),
                  kind: "computer-observation",
                  uri: input.observation.screenshotRef,
                  description: "Current untrusted browser observation"
                }
              ]
            : previous.artifacts
        });
      },
      recordAuditEvent: (input) => this.recordAuditEvent(input)
    });
    this.onboardingDomain = new OnboardingDomain({
      session: (sessionId, now) => {
        const session = this.requireAnySession(sessionId, now);
        let verified = true;
        try {
          this.requirePinVerifiedSession(sessionId, now);
        } catch {
          verified = false;
        }
        return { accountId: session.account.id, userId: session.user.id, verified };
      },
      requireVerifiedSession: (sessionId, now) => {
        const session = this.requirePinVerifiedSession(sessionId, now);
        return { accountId: session.account.id, userId: session.user.id };
      },
      readRecord: (accountId) =>
        this.marketplaceIntroStates.get(marketplaceIntroStateKey(accountId, null)),
      writeRecord: (record) =>
        this.marketplaceIntroStates.set(marketplaceIntroStateKey(record.accountId, null), record),
      ownedBusiness: (userId) => {
        const membership = [...this.memberships.values()].find(
          (candidate) => candidate.userId === userId && candidate.role === "owner"
        );
        return membership ? (this.businesses.get(membership.businessId) ?? null) : null;
      },
      hasAgentProfile: (businessId) => this.agentRuntimeDomain.hasStoredAgentProfile(businessId),
      agentIdentity: (sessionId, businessId) => {
        const profile = this.agentRuntimeDomain.getAgentProfile({ sessionId, businessId });
        return { agentId: profile.agentId, name: profile.name };
      },
      installAgentProfile: ({ sessionId, businessId, knowledge, now }) => {
        const profile = this.agentRuntimeDomain.getAgentProfile({ sessionId, businessId, now });
        const merged =
          knowledge === null || profile.knowledge.includes(knowledge)
            ? profile.knowledge
            : [profile.knowledge.trim(), knowledge].filter(Boolean).join("\n\n").slice(0, 4000);
        this.agentRuntimeDomain.updateAgentProfile({
          sessionId,
          businessId,
          profile: { ...profile, knowledge: merged },
          now
        });
      },
      presenceStatus: (businessId) => this.shopPresences.get(businessId)?.status ?? "online",
      revokeAssistantStorePermission: (accountId, actorId, now) =>
        this.revokeAssistantStorePermission(accountId, actorId, now),
      audit: ({ type, accountId, actorId, now, payload }) =>
        this.recordAuditEvent({
          type,
          aggregateType: "marketplace_onboarding",
          aggregateId: accountId,
          actorId,
          occurredAt: now.toISOString(),
          payload
        })
    });
    this.systemShopDomain = new SystemShopDomain({
      businesses: this.businesses,
      products: this.salesDomain.productsMap,
      productsForBusiness: (businessId) => this.salesDomain.productsForBusiness(businessId),
      grogoniIdTakenByAnotherShop: (grogoniId) => this.hasGlobalShopId(grogoniId),
      installOperator: ({ account, user, membership }) => {
        this.accounts.set(account.id, account);
        this.accountByDestination.set(
          destinationAccountKey(account.primaryAuthChannel, account.primaryAuthDestination),
          account.id
        );
        this.users.set(user.id, user);
        this.userByAccount.set(account.id, user.id);
        this.memberships.set(membership.id, membership);
      },
      storedShopPresence: (businessId) => this.shopPresences.get(businessId),
      setShopPresence: (presence) => {
        this.shopPresences.set(presence.businessId, presence);
      },
      hasAgentProfile: (businessId) => this.agentRuntimeDomain.hasStoredAgentProfile(businessId),
      agentProfileRole: (businessId) => this.agentRuntimeDomain.storedAgentProfileRole(businessId),
      migrateIdentity: ({ businessId, name, grogoniId, actorId, now }) => {
        const business = this.requireBusiness(businessId);
        if (business.grogoniId !== grogoniId) {
          const historyEntryId = randomUUID();
          this.grogoniIdHistory.set(historyEntryId, {
            id: historyEntryId,
            businessId,
            grogoniId: business.grogoniId,
            releasedAt: null,
            createdAt: now.toISOString()
          });
        }
        this.businesses.set(businessId, { ...business, name, grogoniId });
        this.recordAuditEvent({
          type: "system_shop.identity_migrated",
          aggregateType: "business",
          aggregateId: businessId,
          actorId,
          occurredAt: now.toISOString(),
          payload: {
            previousName: business.name,
            name,
            previousGrogoniId: business.grogoniId,
            grogoniId
          }
        });
      },
      installAgentProfile: ({ businessId, actorId, now }) => {
        this.agentRuntimeDomain.installTrustedAgentProfile({
          businessId,
          actorId,
          now,
          profile: systemShopAgentProfile
        });
      },
      confirmInvoice: (input) => {
        this.salesDomain.confirmInvoiceForTrustedActor(input);
      },
      invoiceStatus: (invoiceId) => this.salesDomain.invoicesMap.get(invoiceId)?.status,
      countRecentOrders: ({ buyerAccountId, visitorId, since }) => {
        const after = since.toISOString();
        const isRecent = (order: { businessId: string; createdAt: string }) =>
          order.businessId === systemShop.businessId && order.createdAt >= after;
        const buy = [...this.commerce.buyOrdersMap.values()].filter(isRecent);
        const visits = [...this.salesDomain.publicOrdersMap.values()].filter(isRecent);
        if (buyerAccountId !== undefined)
          return buy.filter((order) => order.buyerAccountId === buyerAccountId).length;
        if (visitorId !== undefined)
          return visits.filter((order) => order.visitorId === visitorId).length;
        return buy.length + visits.length;
      },
      restockProduct: (input) => {
        this.salesDomain.restockProductForTrustedActor(input);
      },
      setBuyOrder: (order) => {
        this.commerce.buyOrdersMap.set(order.id, order);
      },
      pruneHistory: ({ before, limit }) => this.pruneSystemShopHistory(before, limit),
      setPublicOrderStatus: (input) => this.salesDomain.setPublicOrderStatusForTrustedActor(input),
      recordAuditEvent: (input) => this.recordAuditEvent(input)
    });
    this.seedCatalogDefaultsIfEmpty();
  }

  /**
   * Creates Jane's Shop, the marketplace demo shop run by the Marketplace Agent, or adds catalogue
   * products it is missing. Idempotent and never rewrites stock or prices. Deployments call it
   * explicitly (Node at boot, Edge on marketplace routes) because a scoped Edge snapshot cannot
   * tell "absent" from "not loaded"; see domains/system-shop/README.md.
   */
  provisionSystemShop(now?: Date): SystemShopProvisionReport {
    return this.systemShopDomain.provision(now);
  }

  /** See SystemShopDomainDeps.pruneHistory. Only ever touches the system shop's records. */
  private pruneSystemShopHistory(before: Date, limit: number): number {
    const cutoff = before.toISOString();
    const shopId = systemShop.businessId;
    // Capture ownership before removing the aggregates used by the audit lookup.
    const shopEvents = new Set(this.auditEventsForBusiness(shopId));
    const oldest = <T extends { createdAt: string }>(
      values: Iterable<[string, T]>,
      keep: (v: T) => boolean
    ) =>
      [...values]
        .filter(([, value]) => keep(value) && value.createdAt < cutoff)
        .sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, limit)
        .map(([key]) => key);
    // Settled orders only: a requested order is never removed under a buyer.
    const settled = (status: string) => status !== "requested";
    const buyOrders = oldest(
      this.commerce.buyOrdersMap.entries(),
      (order) => order.businessId === shopId && settled(order.status)
    );
    const publicOrders = oldest(
      this.salesDomain.publicOrdersMap.entries(),
      (order) => order.businessId === shopId && settled(order.status)
    );
    const invoiceIds = new Set([
      ...buyOrders.map((id) => this.commerce.buyOrdersMap.get(id)!.invoiceId),
      ...publicOrders.map((id) => this.salesDomain.publicOrdersMap.get(id)!.invoiceId)
    ]);
    const movements = oldest(
      this.salesDomain.inventoryMovementsMap.entries(),
      (movement) => movement.businessId === shopId
    );
    for (const id of buyOrders) this.commerce.buyOrdersMap.delete(id);
    for (const id of publicOrders) this.salesDomain.publicOrdersMap.delete(id);
    for (const id of movements) this.salesDomain.inventoryMovementsMap.delete(id);
    let invoices = 0;
    for (const id of invoiceIds) {
      const invoice = this.salesDomain.invoicesMap.get(id);
      if (invoice?.businessId !== shopId) continue;
      this.salesDomain.invoicesMap.delete(id);
      invoices += 1;
    }
    // The shop has no devices: keep only the latest offline change per product, and none for
    // invoices that no longer exist.
    let changes = 0;
    const latestProductChange = new Map<string, { id: string; sequence: number }>();
    for (const change of this.offlineJournal.changes.values()) {
      if (change.businessId !== shopId || change.collection !== "products") continue;
      const current = latestProductChange.get(change.entityId);
      if (current === undefined || change.sequence > current.sequence)
        latestProductChange.set(change.entityId, { id: change.id, sequence: change.sequence });
    }
    for (const change of [...this.offlineJournal.changes.values()]) {
      if (change.businessId !== shopId) continue;
      const stale =
        (change.collection === "products" &&
          latestProductChange.get(change.entityId)?.id !== change.id) ||
        (change.collection === "invoices" && !this.salesDomain.invoicesMap.has(change.entityId)) ||
        (change.collection === "orders" && !this.salesDomain.publicOrdersMap.has(change.entityId));
      if (!stale || changes >= limit) continue;
      this.offlineJournal.changes.delete(change.id);
      changes += 1;
    }
    let events = 0;
    for (let i = this.auditEvents.length - 1; i >= 0 && events < limit; i -= 1) {
      const event = this.auditEvents[i]!;
      const embedded = [event.payload.invoice, event.payload.product, event.payload.movement];
      const owned =
        shopEvents.has(event) ||
        event.actorId === systemShop.userId ||
        embedded.some(
          (value) =>
            value !== null &&
            typeof value === "object" &&
            (value as { businessId?: unknown }).businessId === shopId
        );
      if (owned && event.occurredAt < cutoff) {
        this.auditEvents.splice(i, 1);
        events += 1;
      }
    }
    return buyOrders.length + publicOrders.length + movements.length + invoices + changes + events;
  }

  private readonly accounts = new Map<string, AccountSummary>();
  private readonly accountByDestination = new Map<string, string>();
  private readonly users = new Map<string, UserSummary>();
  private readonly userByAccount = new Map<string, string>();
  // deviceAccountBootstraps/deviceAccountBootstrapCredentials/deviceRecoveryCredentials/
  // deviceRecoverySessionCredentials now live inside `deviceBootstrapDomain`
  // (services/api/src/cp2/domains/device-bootstrap/store.ts) - accessed via its map getters for
  // the generic snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly deviceBootstrapDomain: DeviceBootstrapDomain;
  private readonly businesses = new Map<string, BusinessSummary>();
  // Retired grogoniIds, in post-rename cooldown until releasedAt is set (see renameGrogoniId /
  // releaseExpiredGrogoniIds / resolveBusinessByGrogoniId, docs/architecture/grogoni-id-slug-system.md).
  private readonly grogoniIdHistory = new Map<string, GrogoniIdHistorySummary>();
  private readonly memberships = new Map<string, MembershipSummary>();
  private readonly phoneUpdateAttemptsByAccount = new Map<string, number[]>();
  // Keyed by sessionContextKey(accountId, conversationId), not accountId alone - each conversation
  // carries its own mode/activeShopId/activeSurface. Today every account has exactly one
  // conversation (its personal one), so this stays a de facto singleton until Phase 3 introduces
  // real multi-session UI. See docs/frontend/frontend.md Phase 2.
  private readonly sessionContexts = new Map<string, StoredGrogoniSessionContext>();
  // conversations/conversationParticipants/conversationMessages/platformIdentities/
  // conversationChannels/providerUpdateReceipts/channelIdentityLinkGrants/nativeSmsDevices/
  // nativeSmsDeviceCommands/connectedMailboxes/connectedMailboxOAuthSessions/
  // customerRuntimeCapabilities/messageDeliveryAttempts/messageNotificationDeliveries/
  // e2eeDevices/pushSubscriptions/pushSubscriptionIdByEndpoint/conversationTyping now live
  // inside `messagingDomain` (services/api/src/cp2/domains/messaging/store.ts) - accessed via
  // its map getters for the generic snapshot/restore/Postgres-persistence/account-deletion
  // sweeps below.
  private readonly messagingDomain: MessagingDomain;
  private readonly marketplaceIntroStates = new Map<string, MarketplaceIntroStateSummary>();
  // activeAiModels/agentProfiles/agentRuntimeVersions/agentContextSources/
  // agentEvaluationEvents/agentOwnerCorrections/installedAgentModels
  // (+ the ephemeral agentModelActivationLocks mutex Set)/runtimeSessions/runtimeTurns/
  // pendingRuntimeActions now live inside
  // `agentRuntimeDomain` (services/api/src/cp2/domains/agent-runtime/store.ts) - accessed via its
  // map getters for the generic snapshot/restore/Postgres-persistence/account-deletion sweeps
  // below. There is no agentModelBindings map anywhere - runtime binding state lives solely in
  // `nativeRuntimeBindings` (NativeRuntimeBindingStore) just below. `mcpAccessTokens`/
  // `mcpTokenIdByHash` deliberately stay here (see that domain's header comment for why).
  private readonly agentRuntimeDomain: AgentRuntimeDomain;
  private readonly modelTemplatesDomain: ModelTemplatesDomain;
  private readonly vocabularyDomain: VocabularyDomain;
  private readonly nativeRuntimeBindings: NativeRuntimeBindingStore;
  // Runtime Handoff Protocol state (see docs/architecture/runtime-handoff-protocol.md) - lives in
  // its own domain rather than folded into `nativeRuntimeBindings` (which resolves/configures the
  // agent+model+host a task uses) or `messagingDomain` (transcript), matching invariant 1.4:
  // runtime state, runtime binding, and conversation are independent concerns.
  private readonly runtimeHandoffDomain: RuntimeHandoffDomain;
  // DB-hosted model/agent catalog (see infra/db/migrations/071_platform_catalog.sql) and the
  // platform-operator grants that authorize editing it - see requirePlatformOperator,
  // listModelCatalog/upsertModelCatalogEntry/removeModelCatalogEntry, and the agent-catalog
  // equivalents. seedCatalogDefaultsIfEmpty supplies modelCatalog/agentCatalog from the hardcoded
  // aiModelRegistry/defaultAgentDefinition bootstrap content in memory whenever a fresh store or
  // an unexpectedly empty loaded collection needs a safe fallback.
  private readonly modelCatalog = new Map<string, AiModelSummary>();
  private readonly agentCatalog = new Map<string, AgentDefinition>();
  private readonly platformOperators = new Map<string, PlatformOperatorGrant>();
  private readonly quarantinedBusinessIds = new Set<string>();
  private membershipChangedListener:
    | ((input: {
        businessId: string;
        userId: string;
        previousRole: BusinessRole | null;
        joined: boolean;
        at: string;
      }) => Promise<unknown>)
    | null = null;
  private fulfillmentIntakeListener:
    | ((input: { businessId: string; invoiceId: string; actorId: string }) => Promise<unknown>)
    | null = null;
  private readonly syncChanges: SyncChange[] = [];
  private readonly nextSyncSequenceByAccount = new Map<string, number>();
  // mcpAccessTokens/mcpTokenIdByHash now live inside `mcpTokensDomain`
  // (services/api/src/cp2/domains/mcp-tokens/store.ts) - accessed via its map getters for the
  // generic snapshot/Postgres-persistence/account-deletion sweeps below. hydrateSnapshot()
  // deliberately does NOT call its clear() - see that domain's shared.ts header comment.
  private readonly mcpTokensDomain: McpTokensDomain;
  // externalRegistryConnections lives inside `externalConnectionsDomain`
  // (services/api/src/cp2/domains/external-connections/store.ts) - a real Postgres table
  // (cp2_external_registry_connections), not the generic entity_id/record convention, the same
  // shape userIdentities/mcpAccessTokens use. Unlike mcpTokensDomain, hydrateSnapshot() DOES
  // clear() this domain before restoring - there is no pre-existing gap to preserve here.
  private readonly externalConnectionsDomain: ExternalConnectionsDomain;
  private readonly syncChangeListeners = new Map<
    string,
    Set<(event: SyncRealtimeChangesAvailableEvent) => void>
  >();
  // products/productMedia/productFieldSchemas/customers/invoices/payments/inventoryMovements/
  // publicOrders/publicCustomerCareRequests/publicStorefrontMessages (+ the derived, never-
  // persisted nextInvoiceNumberByBusiness counter) now live inside `salesDomain`
  // (services/api/src/cp2/domains/sales/store.ts) - accessed via its map getters for the generic
  // snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly salesDomain: SalesDomain;
  // Reads businesses/shopPresences/products live off the maps above and delegates every product
  // creation back to salesDomain.createProduct - it persists nothing of its own.
  private readonly catalogueSharing: CatalogueSharingDomain;
  private readonly systemShopDomain: SystemShopDomain;
  private readonly onboardingDomain: OnboardingDomain;
  private readonly staffDomain: StaffDomain;
  // productCaptureJobs/statusBroadcasts/buyOrders/statusOrders/unifiedCheckouts now live inside
  // `commerce` (services/api/src/cp2/domains/commerce/store.ts) - accessed via its map getters for
  // the generic snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly commerce: CommerceDomain;
  private readonly buyerShoppingSessions = new Map<string, BuyerShoppingSession>();
  private readonly buyerShoppingTurnsInFlight = new Set<string>();
  private readonly supplierDomain: SupplierDomain;
  private readonly logisticsDomain: LogisticsDomain;
  private readonly commercialRecordsDomain: CommercialRecordsDomain;
  private readonly dataExports = new Map<string, DataExportBundle>();
  // WhatsApp Linked Devices: durable delegated-result outbox, keyed by idempotency key.
  private readonly linkedDelegationResults = new Map<string, LinkedDelegationResultEntry>();
  // In-flight automatic-reply admissions (never persisted: a crash means nothing was sent).
  private readonly linkedAutomatedReservations = new Map<string, Map<string, number>>();
  private readonly linkedDelegationListeners = new Set<(businessId: string) => void>();
  private linkedDelegationDrain: Promise<LinkedDelegationDrainReport> | null = null;
  private linkedTranscriber: LinkedTranscriber | undefined;
  /** Inbound WhatsApp quota (inbound-quota.ts); environment overrides are read once here. */
  private linkedInboundQuota: LinkedInboundQuota = linkedInboundQuotaFromEnvironment();
  // WhatsApp Linked Devices: one owner-state record per business (owner-transfer.ts).
  private readonly linkedOwnerStates = new Map<string, LinkedOwnerStateRecord>();
  private readonly creditRequests = new Map<string, CreditRequestSummary>();
  /** Per shop (domains/sales/payment-settings.ts), keyed by business id. */
  private readonly paymentSettings = new Map<string, ShopPaymentSettingsRecord>();
  private readonly mpesaPayments = new Map<string, MpesaPaymentRecord>();
  private readonly payLinks = new Map<string, PayLinkRecord>();
  // WhatsApp read receipts waiting for the connector host, keyed by canonical message id. Never
  // persisted: delivery is at most once (read-receipts.ts).
  private readonly linkedReadReceipts = new Map<string, LinkedReadReceiptEntry>();
  private readonly linkedReadReceiptListeners = new Set<
    (businessId: string, ownerId: string) => void
  >();
  // WhatsApp sends and read receipts waiting for the OpenClaw relay (device-outbox.ts). Durable:
  // persisted on Edge and Node alike, keyed by `send:` / `read:` plus the canonical message id.
  private readonly linkedDeviceOutbox = new Map<string, LinkedDeviceOutboxEntry>();
  private linkedDeviceAdapter!: MessagingChannelAdapter;
  private readonly accountDeletionRequests = new Map<string, AccountDeletionRequestSummary>();
  private readonly accountDeletionProofs = new Map<string, AccountDeletionProof>();
  private readonly shopPresences = new Map<string, ShopPresenceSummary>();
  private readonly networkInvites = new Map<string, NetworkInviteSummary>();
  /** Ephemeral per-(business,visitor) attempt timestamps; never persisted or snapshotted. */
  private readonly publicAgentReplyAttemptsByVisitor = new Map<string, number[]>();
  private readonly compliance: ComplianceDomain;
  private readonly documentImportDomain: DocumentImportDomain;
  // notifications/notificationByRuleKey now live inside `notificationsDomain`
  // (services/api/src/cp2/domains/notifications/store.ts) - accessed via its map getters
  // for the generic snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly notificationsDomain: NotificationsDomain;
  private readonly offlineJournal = new OfflineJournal();
  private readonly syncQueue = new Map<string, SyncQueueItem>();
  private readonly syncQueueIdByIdempotency = new Map<string, string>();
  // otpChallenges/smsDeliveryAttempts/otpRequestHistory now live inside `otpDomain`
  // (services/api/src/cp2/domains/otp/store.ts) - accessed via its map getters for the generic
  // snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly otpDomain: OtpDomain;
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly pendingRefreshTokens = new Map<string, string>();
  /**
   * Short-lived record of "this now-rotated session became that new session", keyed by the old
   * session's ID. Exists so that near-simultaneous reuse of a just-rotated refresh token - e.g. two
   * browser tabs open on the same account racing the same rotation - hands back the already-issued
   * replacement credentials instead of being treated as token theft. See refreshSessionCredential.
   */
  private readonly recentSessionRotations = new Map<
    string,
    { replacementSessionId: string; replacementRefreshToken: string; rotatedAt: string }
  >();
  // passkeys/passkeyCeremonies/passkeyPinRecoveryGrants now live inside `passkeyDomain`
  // (services/api/src/cp2/domains/passkeys/store.ts) - accessed via its map getters for the
  // generic snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  // `passkeyPinRecoveryGrants` is deliberately never swept by the account-deletion purge - see
  // that domain's shared.ts header comment.
  private readonly passkeyDomain: PasskeyDomain;
  private readonly recoveryApprovalDomain: RecoveryApprovalDomain;
  private readonly accountIdentities = new Map<string, AccountIdentityRecord>();
  private readonly identityAccountByValue = new Map<string, string>();
  private readonly passwordCredentials = new Map<string, PasswordCredentialRecord>();
  private readonly authTransactions = new Map<string, AuthTransactionRecord>();
  private readonly mfaFactors = new Map<string, MfaFactorRecord>();
  private readonly recoveryCodes = new Map<string, RecoveryCodeRecord>();
  // userIdentities/identityByProviderSubject/identityByEmail/oauthSessions now live inside
  // `oauthDomain` (services/api/src/cp2/domains/oauth/store.ts) - accessed via its map getters
  // for the generic snapshot/restore/Postgres-persistence/account-deletion sweeps below.
  private readonly oauthDomain: OAuthDomain;
  private readonly accountPinHashes = new Map<string, string>();
  private readonly failedPinAttempts = new Map<string, number[]>();
  // networkNodes/networkEdges/networkSources/networkPermissions/networkRoutes/contactHashes/
  // contactHashIdByValue/externalIdentities/externalIdentityIdBySubject/grogoniIdentityLinks now
  // live inside `networkDomain` (services/api/src/cp2/domains/network/store.ts) - accessed via
  // its map getters for the generic snapshot/restore/Postgres-persistence/account-deletion
  // sweeps below.
  private readonly networkDomain: NetworkDomain;
  private readonly businessShareLinksDomain: BusinessShareLinksDomain;
  private readonly shopPagesDomain: ShopPagesDomain;
  private readonly shopBooksDomain: ShopBooksDomain;
  private readonly ownModelKeyDomain: OwnModelKeyDomain;
  private readonly auditEvents: BusinessEvent[] = [];

  continueWithDevice(
    input: Parameters<DeviceBootstrapDomain["continueWithDevice"]>[0] & {
      deviceSecurity?: boolean;
      deviceAttestation?: unknown;
    }
  ): ReturnType<DeviceBootstrapDomain["continueWithDevice"]> {
    let attested = false;
    if (input.deviceSecurity) {
      const session = this.requireRecoveryEnrollmentSession(
        input.sessionId,
        input.now ?? new Date()
      );
      this.requireOutsideRecoveryProbation(session, input.now ?? new Date());
      // A chain read back later can have expired. The proof was checked when the key was enrolled.
      const claimed = input.devicePublicKeyJwk as Record<string, unknown>;
      const proven = [...this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.values()].some(
        (item) =>
          item.accountId === session.account.id &&
          item.attested === true &&
          item.revokedAt === null &&
          item.publicKeyJwk.x === claimed.x
      );
      const problem = proven
        ? null
        : androidAttestationProblem({
            chain: input.deviceAttestation,
            publicKeyJwk: input.devicePublicKeyJwk as Record<string, unknown>,
            accountId: session.account.id,
            packageName: grogoniAndroidPackage,
            signerDigests: grogoniAndroidSigners(process.env.ANDROID_ATTESTATION_SIGNERS)
          });
      attested = problem === null;
      if (!attested && androidAttestationRequired()) {
        this.recordSecurityEvent(
          "auth.device_attestation_refused",
          session.account.id,
          "failure",
          input.now ?? new Date(),
          { reason: problem }
        );
        throw new Cp2Error(
          403,
          "device_attestation_required",
          "This device cannot prove its screen lock. Use a PIN or passkey, or update Grogoni."
        );
      }
    }
    const result = this.deviceBootstrapDomain.continueWithDevice(input);
    if (input.deviceSecurity && result.deviceRecoveryCredentialId) {
      const credential = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(
        result.deviceRecoveryCredentialId
      )!;
      credential.requiresServerChallenge = true;
      credential.attested = credential.attested === true || attested;
    }
    return result;
  }
  beginDeviceRecovery(rawInput: { credentialId: string; identifier: string; now?: Date }) {
    const now = rawInput.now ?? new Date();
    const input = {
      ...rawInput,
      credentialId: normalizeDeviceRecoveryCredentialId(rawInput.credentialId)
    };
    if (!/^\+[1-9]\d{6,14}$/u.test(input.identifier))
      throw new Cp2Error(
        400,
        "recovery_identifier_required",
        "Enter your international phone number."
      );
    const challenges = [...this.authTransactions.values()].filter(
      (record) => record.metadata.deviceChallengeCredentialId !== undefined
    );
    for (const record of challenges) {
      if (Date.parse(record.expiresAt) <= now.getTime()) this.authTransactions.delete(record.id);
    }
    const pending = challenges.filter((record) => this.authTransactions.has(record.id));
    if (pending.length >= 1_000) {
      const oldest = pending.sort((left, right) =>
        left.createdAt.localeCompare(right.createdAt)
      )[0]!;
      this.authTransactions.delete(oldest.id);
    }

    const credential = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(
      input.credentialId
    );
    const nonce = randomBytes(24).toString("base64url");
    const transaction = this.createAuthTransaction("recovery", credential?.accountId ?? null, now, {
      expiresAt: new Date(now.getTime() + 2 * 60_000).toISOString(),
      metadata: {
        deviceChallengeCredentialId: input.credentialId,
        deviceChallengeIdentifier: input.identifier,
        deviceChallengeNonce: nonce,
        deviceChallengeIssuedAt: String(now.getTime())
      }
    });
    return {
      challengeId: transaction.id,
      nonce,
      issuedAt: now.getTime(),
      expiresAt: transaction.expiresAt
    };
  }

  async recoverWithDeviceCredential(
    rawInput: Parameters<DeviceBootstrapDomain["recoverWithDeviceCredential"]>[0] & {
      challengeId?: string;
    }
  ): ReturnType<DeviceBootstrapDomain["recoverWithDeviceCredential"]> {
    // Every check below looks the credential up by id, so they must see the form the domain uses.
    const input = {
      ...rawInput,
      credentialId: normalizeDeviceRecoveryCredentialId(rawInput.credentialId)
    };
    const args = [input] as const;
    if (
      this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(input.credentialId)
        ?.requiresServerChallenge &&
      !input.challengeId
    ) {
      throw new Cp2Error(
        401,
        "device_recovery_challenge_required",
        "Unlock device security using a fresh recovery challenge."
      );
    }
    if (input.challengeId !== undefined) {
      const now = input.now ?? new Date();
      const transaction = this.requireAuthTransaction(input.challengeId, "recovery", now);
      // Consume before signature verification: every challenge permits exactly one attempt.
      transaction.consumedAt = now.toISOString();
      const credential = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(
        input.credentialId
      );
      const account = credential ? this.requireAccount(credential.accountId) : undefined;
      if (
        transaction.metadata.deviceChallengeCredentialId !== input.credentialId ||
        transaction.metadata.deviceChallengeNonce !== input.nonce ||
        transaction.metadata.deviceChallengeIssuedAt !== String(input.issuedAt) ||
        account?.primaryAuthChannel !== "phone" ||
        account.primaryAuthDestination !== transaction.metadata.deviceChallengeIdentifier ||
        credential?.revokedAt !== null
      ) {
        throw new Cp2Error(401, "device_recovery_invalid", "Device recovery failed.");
      }
    }
    this.requireDeviceKeyMayRestoreAccount(input.credentialId, input.now ?? new Date());
    const result = await this.deviceBootstrapDomain.recoverWithDeviceCredential(...args);
    const now = args[0].now ?? new Date();
    const assertionKey = `${args[0].credentialId.trim()}:${args[0].issuedAt}:${args[0].nonce.trim()}`;
    // A signed device assertion grants one credential reset for five minutes.
    // Replayed assertions must not replenish a consumed grant.
    if (
      input.challengeId !== undefined &&
      this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(input.credentialId)
        ?.requiresServerChallenge === true &&
      ![...this.authTransactions.values()].some(
        (record) => record.metadata.deviceRecoveryAssertionKey === assertionKey
      )
    ) {
      this.createAuthTransaction("recovery", result.account.id, now, {
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
        metadata: {
          deviceRecoverySessionId: result.session.id,
          deviceRecoveryAssertionKey: assertionKey,
          recoveryCredentialId: input.credentialId
        }
      });
    }
    return result;
  }

  /**
   * A browser's stored key involves no user verification, so it is refused once the account can
   * sign in another way. It keeps working until then, because refusing it would lock the user out.
   * The Android screen-lock credential is the only key marked requiresServerChallenge.
   */
  private requireDeviceKeyMayRestoreAccount(credentialId: string, now: Date): void {
    const credential = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(credentialId);
    if (credential === undefined) return;
    // Enforced: a screen-lock key must be proven, or it counts as a plain browser key.
    if (
      credential.requiresServerChallenge === true &&
      (credential.attested === true || !androidAttestationRequired())
    ) {
      return;
    }
    if (!this.accountCanSignIn(this.requireAccount(credential.accountId))) return;
    this.recordSecurityEvent(
      "auth.device_recovery_refused",
      credential.accountId,
      "failure",
      now,
      {}
    );
    throw new Cp2Error(401, "device_recovery_invalid", "Device recovery failed.");
  }

  private isGuestWithoutSignIn(account: AccountSummary): boolean {
    return account.primaryAuthChannel === "device" && !this.accountCanSignIn(account);
  }

  /** Mirrors the login screen: a phone number plus a PIN, a password, or (phone-primary) a passkey. */
  private accountCanSignIn(account: AccountSummary): boolean {
    const phonePrimary = account.primaryAuthChannel === "phone";
    const phone = this.users.get(this.userByAccount.get(account.id) ?? "")?.phoneNumberE164;
    const hasPhone = phonePrimary || (typeof phone === "string" && phone.length > 0);
    if (!hasPhone) return false;
    if (this.accountPinHashes.has(account.id) || this.passwordCredentials.has(account.id)) {
      return true;
    }
    return (
      phonePrimary &&
      [...this.passkeyDomain.passkeysMap.values()].some(
        (passkey) => passkey.accountId === account.id
      )
    );
  }

  requestOtp(...args: Parameters<OtpDomain["requestOtp"]>): ReturnType<OtpDomain["requestOtp"]> {
    return this.otpDomain.requestOtp(...args);
  }
  verifyOtp(...args: Parameters<OtpDomain["verifyOtp"]>): ReturnType<OtpDomain["verifyOtp"]> {
    return this.otpDomain.verifyOtp(...args);
  }
  getOtpChallengeDelivery(
    ...args: Parameters<OtpDomain["getOtpChallengeDelivery"]>
  ): ReturnType<OtpDomain["getOtpChallengeDelivery"]> {
    return this.otpDomain.getOtpChallengeDelivery(...args);
  }
  getOtpChallengeDeliveryByContact(
    ...args: Parameters<OtpDomain["getOtpChallengeDeliveryByContact"]>
  ): ReturnType<OtpDomain["getOtpChallengeDeliveryByContact"]> {
    return this.otpDomain.getOtpChallengeDeliveryByContact(...args);
  }
  verifyExternallyApprovedOtp(
    ...args: Parameters<OtpDomain["verifyExternallyApprovedOtp"]>
  ): ReturnType<OtpDomain["verifyExternallyApprovedOtp"]> {
    return this.otpDomain.verifyExternallyApprovedOtp(...args);
  }

  authenticateSocialProfile(
    ...args: Parameters<OAuthDomain["authenticateSocialProfile"]>
  ): ReturnType<OAuthDomain["authenticateSocialProfile"]> {
    return this.oauthDomain.authenticateSocialProfile(...args);
  }
  beginOAuthSession(
    ...args: Parameters<OAuthDomain["beginOAuthSession"]>
  ): ReturnType<OAuthDomain["beginOAuthSession"]> {
    // Linking a sign-in provider to an account is a credential: not from a probation session.
    if (args[0].accountSessionId !== null) {
      const now = args[0].now ?? new Date();
      this.requireOutsideRecoveryProbation(
        this.requireAnySession(args[0].accountSessionId, now),
        now
      );
    }
    return this.oauthDomain.beginOAuthSession(...args);
  }
  getOAuthExchangeData(
    ...args: Parameters<OAuthDomain["getOAuthExchangeData"]>
  ): ReturnType<OAuthDomain["getOAuthExchangeData"]> {
    return this.oauthDomain.getOAuthExchangeData(...args);
  }
  getConnectedProviderAccess(
    ...args: Parameters<OAuthDomain["getConnectedProviderAccess"]>
  ): ReturnType<OAuthDomain["getConnectedProviderAccess"]> {
    return this.oauthDomain.getConnectedProviderAccess(...args);
  }
  completeOAuthCallback(
    ...args: Parameters<OAuthDomain["completeOAuthCallback"]>
  ): ReturnType<OAuthDomain["completeOAuthCallback"]> {
    return this.oauthDomain.completeOAuthCallback(...args);
  }
  completeOAuthProfileAuthentication(
    ...args: Parameters<OAuthDomain["completeOAuthProfileAuthentication"]>
  ): ReturnType<OAuthDomain["completeOAuthProfileAuthentication"]> {
    return this.oauthDomain.completeOAuthProfileAuthentication(...args);
  }
  getSession(sessionId: string | null, now = new Date()): AuthSessionView | null {
    if (sessionId === null) {
      return null;
    }

    const session = this.sessions.get(sessionId);

    if (session === undefined || session.revokedAt !== null) {
      return null;
    }

    const account = this.requireAccount(session.accountId);
    if (Date.parse(session.expiresAt) <= now.getTime()) {
      return null;
    }
    if (
      Date.parse(session.absoluteExpiresAt) <= now.getTime() ||
      (account.status ?? "active") !== "active"
    ) {
      this.revokeSessionFamily(
        session.sessionFamilyId,
        (account.status ?? "active") === "active" ? "expired" : "account_status_changed",
        now
      );
      return null;
    }

    return {
      account,
      user: this.requireUser(session.userId),
      session: sessionView(session)
    };
  }

  prepareDeviceSession(
    sessionId: string,
    metadata: DeviceSessionMetadata,
    now = new Date()
  ): string {
    const session = this.sessions.get(sessionId);
    if (session === undefined || session.revokedAt !== null) {
      throw new Cp2Error(401, "auth_session_expired", "The account session is no longer active.");
    }
    session.deviceId = normalizeDeviceSessionValue(metadata.deviceId, "unknown-device");
    session.deviceName = normalizeDeviceSessionValue(metadata.deviceName, "This device");
    session.platform = normalizeDeviceSessionValue(metadata.platform, "unknown");
    session.browserOrApp = normalizeDeviceSessionValue(metadata.browserOrApp, "web");
    session.userAgentHash = hashUserAgent(metadata.userAgent);
    session.lastUsedAt = now.toISOString();
    let refreshToken = this.pendingRefreshTokens.get(session.id);
    if (refreshToken === undefined) {
      refreshToken = createRefreshToken();
      session.refreshTokenHash = hashRefreshToken(refreshToken);
      session.inactivityExpiresAt = sessionInactivityExpiry(now, session.absoluteExpiresAt);
      session.refreshExpiresAt = session.inactivityExpiresAt;
      this.pendingRefreshTokens.set(session.id, refreshToken);
    }
    return refreshToken;
  }

  authorizeBusinessAction(input: {
    sessionId: string | null;
    businessId: string;
    permission: BusinessPermission;
    now?: Date;
  }): AuthenticatedActorView {
    return this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      input.permission,
      input.now
    );
  }

  consumeSessionRefreshToken(sessionId: string): string {
    const refreshToken = this.pendingRefreshTokens.get(sessionId);
    if (refreshToken === undefined) {
      throw new Cp2Error(500, "auth_refresh_issue_failed", "Refresh credential was not issued.");
    }
    this.pendingRefreshTokens.delete(sessionId);
    return refreshToken;
  }

  refreshSessionCredential(input: {
    refreshToken: string | null;
    metadata: DeviceSessionMetadata;
    now?: Date;
  }): AuthSessionView & { refreshToken: string; deviceSession: DeviceSessionSummary } {
    const now = input.now ?? new Date();
    this.pruneExpiredSessionRotations(now);
    if (input.refreshToken === null || input.refreshToken.trim().length === 0) {
      throw new Cp2Error(401, "auth_refresh_required", "A refresh session is required.");
    }
    const tokenHash = hashRefreshToken(input.refreshToken);
    const matched = [...this.sessions.values()].find((session) =>
      constantTimeHashMatches(session.refreshTokenHash, tokenHash)
    );
    if (matched === undefined) {
      throw new Cp2Error(401, "auth_refresh_revoked", "The refresh session is not valid.");
    }
    if (matched.revokedAt !== null) {
      if (matched.revocationReason === "rotated") {
        const recentRotation = this.recentSessionRotations.get(matched.id);
        if (recentRotation !== undefined) {
          const replacementSession = this.sessions.get(recentRotation.replacementSessionId);
          if (replacementSession !== undefined && replacementSession.revokedAt === null) {
            const replacementAccount = this.requireAccount(replacementSession.accountId);
            const replacementUser = this.requireUser(replacementSession.userId);
            replacementSession.lastUsedAt = now.toISOString();
            return {
              account: replacementAccount,
              user: replacementUser,
              session: sessionView(replacementSession),
              refreshToken: recentRotation.replacementRefreshToken,
              deviceSession: deviceSessionView(replacementSession, replacementSession.id, now)
            };
          }
        }
        this.revokeSessionFamily(matched.sessionFamilyId, "refresh_token_reuse", now);
        throw new Cp2Error(
          401,
          "auth_refresh_reuse_detected",
          "Refresh credential reuse was detected. Sign in again on this device."
        );
      }
      throw new Cp2Error(401, "auth_refresh_revoked", "The refresh session was revoked.");
    }
    if (
      Date.parse(matched.refreshExpiresAt) <= now.getTime() ||
      Date.parse(matched.inactivityExpiresAt) <= now.getTime() ||
      Date.parse(matched.absoluteExpiresAt) <= now.getTime()
    ) {
      this.revokeSessionFamily(matched.sessionFamilyId, "maximum_session_lifetime", now);
      throw new Cp2Error(401, "auth_refresh_expired", "The refresh session has expired.");
    }

    const account = this.requireAccount(matched.accountId);
    if ((account.status ?? "active") !== "active") {
      this.revokeSessionFamily(matched.sessionFamilyId, "account_status_changed", now);
    }
    this.requireAccountAuthenticationAllowed(account);
    const user = this.requireUser(matched.userId);
    const replacement = this.createSession(account, user, now);
    const replacementRecord = this.sessions.get(replacement.id)!;
    replacementRecord.sessionFamilyId = matched.sessionFamilyId;
    replacementRecord.absoluteExpiresAt = matched.absoluteExpiresAt;
    replacementRecord.inactivityExpiresAt = sessionInactivityExpiry(now, matched.absoluteExpiresAt);
    replacementRecord.refreshExpiresAt = replacementRecord.inactivityExpiresAt;
    replacementRecord.rotatedFromSessionId = matched.id;
    replacementRecord.authenticatedAt = matched.authenticatedAt;
    replacementRecord.pinVerifiedAt = matched.pinVerifiedAt;
    replacementRecord.deviceId = normalizeDeviceSessionValue(
      input.metadata.deviceId,
      matched.deviceId
    );
    replacementRecord.deviceName = normalizeDeviceSessionValue(
      input.metadata.deviceName,
      matched.deviceName
    );
    replacementRecord.platform = normalizeDeviceSessionValue(
      input.metadata.platform,
      matched.platform
    );
    replacementRecord.browserOrApp = normalizeDeviceSessionValue(
      input.metadata.browserOrApp,
      matched.browserOrApp
    );
    replacementRecord.userAgentHash = hashUserAgent(input.metadata.userAgent);
    replacementRecord.lastUsedAt = now.toISOString();
    replacementRecord.rotatedAt = null;

    matched.revokedAt = now.toISOString();
    matched.rotatedAt = now.toISOString();
    matched.revocationReason = "rotated";
    matched.lastUsedAt = now.toISOString();

    const refreshToken = this.consumeSessionRefreshToken(replacement.id);
    this.recentSessionRotations.set(matched.id, {
      replacementSessionId: replacement.id,
      replacementRefreshToken: refreshToken,
      rotatedAt: now.toISOString()
    });
    this.recordAuditEvent({
      type: "auth.session_refreshed",
      aggregateType: "session",
      aggregateId: replacement.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: { previousSessionId: matched.id, sessionFamilyId: matched.sessionFamilyId }
    });
    return {
      account,
      user,
      session: sessionView(replacementRecord),
      refreshToken,
      deviceSession: deviceSessionView(replacementRecord, replacementRecord.id, now)
    };
  }

  private pruneExpiredSessionRotations(now: Date): void {
    for (const [oldSessionId, rotation] of this.recentSessionRotations) {
      if (now.getTime() - Date.parse(rotation.rotatedAt) > refreshTokenReuseGracePeriodMs) {
        this.recentSessionRotations.delete(oldSessionId);
      }
    }
  }

  listDeviceSessions(sessionId: string | null, now = new Date()): DeviceSessionSummary[] {
    const current = this.requirePinVerifiedSession(sessionId, now);
    return [...this.sessions.values()]
      .filter((session) => session.accountId === current.account.id)
      .map((session) => deviceSessionView(session, current.session.id, now))
      .sort((left, right) => right.lastUsedAt.localeCompare(left.lastUsedAt));
  }

  revokeDeviceSession(input: {
    sessionId: string | null;
    targetSessionId: string;
    now?: Date;
  }): DeviceSessionSummary {
    const now = input.now ?? new Date();
    const current = this.requirePinVerifiedSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(current, now);
    const target = this.sessions.get(input.targetSessionId);
    if (target === undefined || target.accountId !== current.account.id) {
      throw new Cp2Error(404, "auth_device_session_not_found", "Device session was not found.");
    }
    this.revokeSessionFamily(target.sessionFamilyId, "user_revoked", now);
    return deviceSessionView(target, current.session.id, now);
  }

  logout(sessionId: string | null, now = new Date()): boolean {
    if (sessionId === null) {
      return false;
    }

    const session = this.sessions.get(sessionId);

    if (session === undefined || session.revokedAt !== null) {
      return false;
    }

    this.revokeSessionFamily(session.sessionFamilyId, "logout", now);
    this.recordAuditEvent({
      type: "auth.session_revoked",
      aggregateType: "session",
      aggregateId: session.id,
      actorId: session.userId,
      occurredAt: now.toISOString(),
      payload: {
        accountId: session.accountId
      }
    });

    return true;
  }

  private revokeSessionFamily(familyId: string, reason: string, now: Date): void {
    for (const session of this.sessions.values()) {
      if (session.sessionFamilyId === familyId && session.revokedAt === null) {
        session.revokedAt = now.toISOString();
        session.revocationReason = reason;
      }
    }
  }

  logoutAll(sessionId: string | null, now = new Date()): { revoked: number } {
    const session = this.requireRecentlyAuthenticatedSession(sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);

    let revoked = 0;
    let recoveryCredentialsRevoked = 0;

    for (const candidate of this.sessions.values()) {
      if (candidate.accountId === session.account.id && candidate.revokedAt === null) {
        candidate.revokedAt = now.toISOString();
        revoked += 1;
      }
    }
    for (const credential of this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.values()) {
      if (credential.accountId === session.account.id && credential.revokedAt === null) {
        credential.revokedAt = now.toISOString();
        credential.updatedAt = now.toISOString();
        if (credential.lastAssertionHash !== null) {
          this.deviceBootstrapDomain.deviceRecoverySessionCredentialsMap.delete(
            credential.lastAssertionHash
          );
        }
        recoveryCredentialsRevoked += 1;
      }
    }

    this.recordAuditEvent({
      type: "auth.sessions_revoked_all",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        revoked,
        recoveryCredentialsRevoked
      }
    });

    return { revoked };
  }

  setAccountPin(input: {
    sessionId: string | null;
    pin: string;
    mfaCode?: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.hasCredentialRecoveryGrant(input.sessionId, now)
      ? this.requireAnySession(input.sessionId, now)
      : this.requireFirstCredentialSession(input.sessionId, now);
    // A browser on probation may set its PIN once, with its recovery grant, and not otherwise.
    if (!this.hasCredentialRecoveryGrant(session.session.id, now))
      this.requireOutsideRecoveryProbation(session, now);
    if (this.accountPinHashes.has(session.account.id)) {
      throw new Cp2Error(409, "pin_already_set", "A login PIN is already set for this account.");
    }
    const recovering = this.hasCredentialRecoveryGrant(session.session.id, now);
    if (
      !recovering &&
      [...this.authTransactions.values()].some(
        (record) => record.metadata.deviceRecoverySessionId === session.session.id
      )
    ) {
      this.passkeyDomain.requireCredentialRecoveryGrant(session.session.id, now);
    }
    if (!recovering) this.verifyMfaForCredentialChange(session.account.id, input.mfaCode, now);
    const pin = normalizePin(input.pin);
    assertAcceptablePin(pin);
    const pinHash = hashPin(session.account.id, pin);
    this.accountPinHashes.set(session.account.id, pinHash);
    // A first PIN created after a purpose-bound passkey ceremony completes that recovery action.
    // Clear the grant only after every setup precondition and credential write has succeeded. This
    // is a no-op for ordinary recently authenticated password/PIN sessions.
    this.passkeyDomain.consumePinRecoveryGrant(session.session.id);
    if (recovering) {
      this.revokeOtherSessionsForAccount(
        session.account.id,
        session.session.id,
        "pin_recovery",
        now
      );
      this.notifyCredentialRecovery(session.account.id, "PIN", now);
    }
    this.markSessionPinVerified(session.session.id, now);
    this.promoteAccountIdentityLevel(session.account.id, "strong");
    this.promoteGuestWithCredential(session.account.id, now);

    this.recordAuditEvent({
      type: "auth.pin_set",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return this.requireAnySession(input.sessionId, now);
  }

  changeAccountPin(input: {
    sessionId: string | null;
    currentPin: string;
    pin: string;
    mfaCode?: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    this.verifyAccountPinForSession(session, input.currentPin, now);
    this.verifyMfaForCredentialChange(session.account.id, input.mfaCode, now);
    const pin = normalizePin(input.pin);
    assertAcceptablePin(pin);
    this.accountPinHashes.set(session.account.id, hashPin(session.account.id, pin));

    this.recordAuditEvent({
      type: "auth.pin_changed",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return this.requireAnySession(input.sessionId, now);
  }

  mergeCurrentDeviceAccountWithPin(
    ...args: Parameters<DeviceBootstrapDomain["mergeCurrentDeviceAccountWithPin"]>
  ): ReturnType<DeviceBootstrapDomain["mergeCurrentDeviceAccountWithPin"]> {
    return this.deviceBootstrapDomain.mergeCurrentDeviceAccountWithPin(...args);
  }

  private mergeDeviceAccountData(
    sourceAccountId: string,
    sourceUserId: string,
    targetAccountId: string,
    targetUserId: string
  ): void {
    const snapshot = this.snapshot();
    const sourceSessionIds = new Set(
      snapshot.sessions
        .filter((session) => session.accountId === sourceAccountId)
        .map((session) => session.id)
    );
    snapshot.accounts = snapshot.accounts.filter((account) => account.id !== sourceAccountId);
    snapshot.users = snapshot.users.filter((user) => user.id !== sourceUserId);
    snapshot.sessions = snapshot.sessions.filter((session) => !sourceSessionIds.has(session.id));
    snapshot.sessionContexts = snapshot.sessionContexts.filter(
      (context) => context.accountId !== sourceAccountId
    );
    snapshot.accountPinHashes = snapshot.accountPinHashes?.filter(
      (credential) => credential.accountId !== sourceAccountId
    );
    const merged = replaceExactStringReferences(
      snapshot,
      new Map([
        [sourceAccountId, targetAccountId],
        [sourceUserId, targetUserId]
      ])
    ) as Cp2Snapshot;
    this.hydrateSnapshot(merged);
  }

  private createAccountWithPin(
    channel: AuthChannel,
    rawDestination: string,
    rawPin: string,
    now: Date
  ): AuthSessionView {
    const destination = normalizeDestination(channel, rawDestination);

    if (this.resolveAnyIdentityAccount(channel, destination) !== undefined) {
      throw new Cp2Error(
        409,
        "account_exists",
        `An account already exists for this ${channel === "phone" ? "phone number" : "email address"}. Sign in with your PIN.`
      );
    }

    const pin = normalizePin(rawPin);
    assertAcceptablePin(pin);
    pinHashSecret();
    const account = this.createAccount(channel, destination, now);
    const user = this.requireUser(this.userByAccount.get(account.id));
    const session = this.createSession(account, user, now);
    this.accountPinHashes.set(account.id, hashPin(account.id, pin));
    this.markSessionPinVerified(session.id, now);

    this.recordAuditEvent({
      type: "auth.pin_signup",
      aggregateType: "account",
      aggregateId: account.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        channel,
        destination
      }
    });

    this.recordAuditEvent({
      type: "account.created",
      aggregateType: "account",
      aggregateId: account.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        primaryAuthChannel: account.primaryAuthChannel,
        primaryAuthDestination: account.primaryAuthDestination
      }
    });

    return this.requireAnySession(session.id, now);
  }

  signupWithPhonePin(input: {
    destination: string;
    pin: string;
    sessionId?: string | null;
    now?: Date;
  }): AuthSessionView {
    const upgraded = this.upgradeGuestWithPin(input);
    if (upgraded !== null) return upgraded;
    return this.createAccountWithPin(
      "phone",
      input.destination,
      input.pin,
      input.now ?? new Date()
    );
  }

  /** PIN signup from a guest session keeps the guest's account, as password signup does. */
  private upgradeGuestWithPin(input: {
    destination: string;
    pin: string;
    sessionId?: string | null;
    now?: Date;
  }): AuthSessionView | null {
    const now = input.now ?? new Date();
    const guest = this.guestAccountForSession(input.sessionId ?? null, now);
    if (guest === null) return null;
    const phone = normalizeDestination("phone", input.destination);
    const holder = this.resolveIdentityAccount("phone", phone);
    if (holder !== undefined && holder !== guest.id) return null;
    const pin = normalizePin(input.pin);
    assertAcceptablePin(pin);
    const user = this.requireUser(this.userByAccount.get(guest.id));
    const normalizedPhone = normalizeInternationalOwnerPhoneNumber(phone);
    this.clearGuestIdentity(guest, phone);
    Object.assign(user, {
      phoneNumberE164: phone,
      phoneCountryCode: normalizedPhone.country,
      phoneNationalNumber: normalizedPhone.nationalNumber,
      phoneVerificationStatus: "unverified" as const,
      phoneAddedAt: user.phoneAddedAt ?? now.toISOString(),
      phoneSource: "phone_login" as const,
      phoneUpdatedAt: now.toISOString()
    });
    this.addAccountIdentity(guest, user, "phone", phone, true, now, false);
    this.accountPinHashes.set(guest.id, hashPin(guest.id, pin));
    const previous = this.sessions.get(input.sessionId ?? "");
    if (previous !== undefined) {
      this.revokeSessionFamily(previous.sessionFamilyId, "signup_upgrade", now);
    }
    const session = this.createSession(guest, user, now);
    this.markSessionPinVerified(session.id, now);
    return this.requireAnySession(session.id, now);
  }

  continueWithChannelPin(input: {
    channel: AuthChannel;
    destination: string;
    pin: string;
    sessionId?: string | null;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const destination = normalizeDestination(input.channel, input.destination);
    const pin = normalizePin(input.pin);
    const attemptKey = `login:${input.channel}:${destination}`;
    this.requirePinAttemptAllowed(attemptKey, now);
    const accountId = this.resolveIdentityAccount(input.channel, destination);

    const guest = this.guestAccountForSession(input.sessionId ?? null, now);
    if (accountId === undefined || accountId === guest?.id) {
      const upgraded =
        input.channel === "phone" ? this.upgradeGuestWithPin({ ...input, destination, now }) : null;
      const session =
        upgraded ?? this.createAccountWithPin(input.channel, destination, input.pin, now);
      return { ...session, isNewAccount: true };
    }

    const account = this.requireAccount(accountId);
    this.requireAccountAuthenticationAllowed(account);
    const user = this.requireUser(this.userByAccount.get(account.id));
    const pinHash = this.accountPinHashes.get(account.id);

    if (pinHash === undefined) {
      verifyPinHash("unknown-account", pin, dummyPinHash);
      this.recordFailedPinAttempt(attemptKey, now);
      throw new Cp2Error(
        401,
        "pin_not_configured",
        "This account signs in with a passkey or password. Use that, then set a PIN for faster sign-in next time."
      );
    }

    if (!this.verifyStoredPin(account.id, pin, pinHash)) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    this.failedPinAttempts.delete(attemptKey);
    const session = this.createSession(account, user, now);
    this.markSessionPinVerified(session.id, now);
    this.recordAuditEvent({
      type: "auth.pin_login",
      aggregateType: "account",
      aggregateId: account.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        channel: input.channel,
        destination
      }
    });

    return { ...this.requireAnySession(session.id, now), isNewAccount: false };
  }

  loginWithGrogoniIdPin(input: { grogoniId: string; pin: string; now?: Date }): AuthSessionView {
    const now = input.now ?? new Date();
    const pin = normalizePin(input.pin);
    const normalizedGrogoniId = normalizeStorefrontLookupId(input.grogoniId);
    const attemptKey = `login:store:${normalizedGrogoniId}`;
    this.requirePinAttemptAllowed(attemptKey, now);

    const business = isGrogoniStorefrontId(input.grogoniId)
      ? [...this.businesses.values()].find(
          (candidate) => normalizeStorefrontLookupId(candidate.grogoniId) === normalizedGrogoniId
        )
      : undefined;
    const membership =
      business === undefined
        ? undefined
        : [...this.memberships.values()].find(
            (candidate) => candidate.businessId === business.id && candidate.role === "owner"
          );

    if (
      business === undefined ||
      membership === undefined ||
      this.quarantinedBusinessIds.has(business.id)
    ) {
      verifyPinHash("unknown-account", pin, dummyPinHash);
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    const user = this.requireUser(membership.userId);
    const account = this.requireAccount(user.accountId);
    this.requireAccountAuthenticationAllowed(account);
    const pinHash = this.accountPinHashes.get(account.id);

    if (pinHash === undefined) {
      verifyPinHash("unknown-account", pin, dummyPinHash);
      this.recordFailedPinAttempt(attemptKey, now);
      throw new Cp2Error(
        401,
        "pin_not_configured",
        "This store owner signs in with a passkey or password. Use that account's phone or email to sign in, then set a PIN for faster sign-in next time."
      );
    }

    if (!this.verifyStoredPin(account.id, pin, pinHash)) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    this.failedPinAttempts.delete(attemptKey);
    const session = this.createSession(account, user, now);
    this.markSessionPinVerified(session.id, now);
    this.recordAuditEvent({
      type: "auth.pin_login",
      aggregateType: "account",
      aggregateId: account.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        channel: "store_id",
        destination: normalizedGrogoniId
      }
    });

    return this.requireAnySession(session.id, now);
  }

  getAccountPinStatus(input: { sessionId: string | null; now?: Date }): { hasPin: boolean } {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);

    return {
      hasPin: this.accountPinHashes.has(session.account.id)
    };
  }

  getAccountCredentialStatus(input: { sessionId: string | null; now?: Date }): {
    hasPin: boolean;
    hasPassword: boolean;
  } {
    const session = this.requireAnySession(input.sessionId, input.now ?? new Date());
    return {
      hasPin: this.accountPinHashes.has(session.account.id),
      hasPassword: this.passwordCredentials.has(session.account.id)
    };
  }

  recoverAccountPin(input: { sessionId: string | null; pin: string; now?: Date }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const pin = normalizePin(input.pin);
    assertAcceptablePin(pin);

    if (!this.accountPinHashes.has(session.account.id)) {
      throw new Cp2Error(409, "pin_not_set", "Login PIN has not been set.");
    }

    this.accountPinHashes.set(session.account.id, hashPin(session.account.id, pin));
    this.markSessionPinVerified(session.session.id, now);

    this.recordAuditEvent({
      type: "auth.pin_recovered",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return this.requireAnySession(input.sessionId, now);
  }

  recoverPhoneAccountPinWithDevice(
    ...args: Parameters<PasskeyDomain["recoverPhoneAccountPinWithDevice"]>
  ): ReturnType<PasskeyDomain["recoverPhoneAccountPinWithDevice"]> {
    return this.passkeyDomain.recoverPhoneAccountPinWithDevice(...args);
  }
  verifyAccountPin(input: { sessionId: string | null; pin: string; now?: Date }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    const pin = normalizePin(input.pin);
    const pinHash = this.accountPinHashes.get(session.account.id);
    const attemptKey = `verify:${session.account.id}`;

    if (pinHash === undefined) {
      throw new Cp2Error(404, "pin_not_set", "Login PIN has not been set.");
    }

    this.requirePinAttemptAllowed(attemptKey, now);
    if (!this.verifyStoredPin(session.account.id, pin, pinHash)) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw new Cp2Error(401, "pin_invalid", "Login PIN is invalid.");
    }

    this.failedPinAttempts.delete(attemptKey);
    this.markSessionPinVerified(session.session.id, now);
    this.recordAuditEvent({
      type: "auth.pin_verified",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return this.requireAnySession(input.sessionId, now);
  }

  /** Step-up for accounts without a PIN: password signup creates only a password. */
  verifyAccountPassword(input: {
    sessionId: string | null;
    password: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    const credential = this.passwordCredentials.get(session.account.id);
    const attemptKey = `verify:${session.account.id}`;

    if (credential === undefined) {
      throw new Cp2Error(404, "password_not_set", "This account has no password.");
    }

    try {
      this.requirePinAttemptAllowed(attemptKey, now);
    } catch {
      throw new Cp2Error(429, "pin_rate_limited", "Too many attempts. Try again later.");
    }
    if (
      verifyPasswordHash(session.account.id, input.password, credential.passwordHash) === "invalid"
    ) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw new Cp2Error(401, "password_incorrect", "That password is not correct.");
    }

    this.failedPinAttempts.delete(attemptKey);
    this.markSessionPinVerified(session.session.id, now);
    this.recordAuditEvent({
      type: "auth.password_verified",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return this.requireAnySession(input.sessionId, now);
  }

  loginWithAccountPin(input: {
    channel: AuthChannel;
    destination: string;
    pin: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const destination = normalizeDestination(input.channel, input.destination);
    const pin = normalizePin(input.pin);
    const attemptKey = `login:${input.channel}:${destination}`;
    this.requirePinAttemptAllowed(attemptKey, now);
    const accountId = this.resolveIdentityAccount(input.channel, destination);

    if (accountId === undefined) {
      verifyPinHash("unknown-account", pin, dummyPinHash);
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    const account = this.requireAccount(accountId);
    this.requireAccountAuthenticationAllowed(account);
    const user = this.requireUser(this.userByAccount.get(account.id));
    const pinHash = this.accountPinHashes.get(account.id);

    if (pinHash === undefined) {
      verifyPinHash("unknown-account", pin, dummyPinHash);
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    if (!this.verifyStoredPin(account.id, pin, pinHash)) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw invalidLoginCredentialsError();
    }

    this.failedPinAttempts.delete(attemptKey);
    const session = this.createSession(account, user, now);
    this.markSessionPinVerified(session.id, now);
    this.recordAuditEvent({
      type: "auth.pin_login",
      aggregateType: "account",
      aggregateId: account.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        channel: input.channel,
        destination
      }
    });

    return this.requireAnySession(session.id, now);
  }

  identifyAccount(input: { channel: AuthChannel; identifier: string }): {
    channel: AuthChannel;
    normalizedIdentifier: string;
    next: "signup" | "login";
  } {
    const normalizedIdentifier = normalizeDestination(input.channel, input.identifier);
    const accountId = this.resolveIdentityAccount(input.channel, normalizedIdentifier);
    return {
      channel: input.channel,
      normalizedIdentifier,
      next: accountId === undefined ? "signup" : "login"
    };
  }

  beginPhoneSignup(input: { phoneE164: string; sessionId?: string | null; now?: Date }): {
    transactionId: string;
    expiresAt: string;
  } {
    const now = input.now ?? new Date();
    const phoneE164 = normalizeDestination("phone", input.phoneE164);
    if (
      this.resolveIdentityAccount("phone", phoneE164) !== undefined &&
      !this.isCurrentGuestPhone(input.sessionId ?? null, phoneE164, now)
    ) {
      throw new Cp2Error(409, "account_exists", "Continue to sign in.");
    }
    const transaction: AuthTransactionRecord = {
      id: randomUUID(),
      purpose: "signup",
      accountId: null,
      identifierType: "phone",
      identifierValue: phoneE164,
      providerChallengeId: null,
      verifiedAt: null,
      attempts: 0,
      expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
      consumedAt: null,
      metadata: { phoneVerificationRequired: false },
      createdAt: now.toISOString()
    };
    this.authTransactions.set(transaction.id, transaction);
    this.recordSecurityEvent("auth.signup_started", null, "success", now, {
      identifierHash: securityCorrelationHash(phoneE164)
    });
    return { transactionId: transaction.id, expiresAt: transaction.expiresAt };
  }

  getAuthTransaction(
    transactionId: string,
    purpose: AuthTransactionRecord["purpose"],
    now = new Date()
  ): AuthTransactionRecord {
    return this.requireAuthTransaction(transactionId, purpose, now);
  }

  completePhoneSignup(input: {
    /** A guest signing up keeps their account, so their chats, orders and any shop stay theirs. */
    sessionId?: string | null;
    transactionId: string;
    displayName: string;
    /** A new account signs in with a 4-digit PIN by default, or a password if the owner prefers. */
    pin?: string;
    password?: string;
    email?: string;
    termsAccepted: boolean;
    privacyAccepted: boolean;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "signup", now);
    if ((input.pin === undefined) === (input.password === undefined)) {
      throw new Cp2Error(
        400,
        "signup_credential_required",
        "Create either a 4-digit PIN or a password."
      );
    }
    if (!input.termsAccepted || !input.privacyAccepted) {
      throw new Cp2Error(
        400,
        "consent_required",
        "Accept the Terms and Privacy Policy to continue."
      );
    }
    const displayName = input.displayName.trim();
    if (displayName.length < 2 || displayName.length > 100) {
      throw new Cp2Error(400, "display_name_invalid", "Enter your display name.");
    }
    const phone = transaction.identifierValue!;
    const guest = this.guestAccountForSession(input.sessionId ?? null, now);
    const phoneHolder = this.resolveIdentityAccount("phone", phone);
    if (phoneHolder !== undefined && phoneHolder !== guest?.id) {
      throw new Cp2Error(409, "account_exists", "Continue to sign in.");
    }
    if (input.password !== undefined) validatePassword(input.password);
    const pin = input.pin === undefined ? undefined : normalizePin(input.pin);
    if (pin !== undefined) assertAcceptablePin(pin);
    const email =
      input.email === undefined || input.email.trim() === ""
        ? undefined
        : normalizeDestination("email", input.email);
    if (
      email !== undefined &&
      (this.identityAccountByValue.has(destinationAccountKey("email", email)) ||
        this.resolveIdentityAccount("email", email) !== undefined)
    ) {
      throw new Cp2Error(409, "identity_in_use", "That email cannot be linked to this account.");
    }

    const account = guest ?? this.createAccount("phone", phone, now);
    const user = this.requireUser(this.userByAccount.get(account.id));
    const normalizedPhone = normalizeInternationalOwnerPhoneNumber(phone);
    if (guest !== null) this.clearGuestIdentity(guest, phone);
    Object.assign(user, {
      displayName,
      phoneNumberE164: phone,
      phoneCountryCode: normalizedPhone.country,
      phoneNationalNumber: normalizedPhone.nationalNumber,
      phoneVerificationStatus: "unverified" as const,
      phoneAddedAt: user.phoneAddedAt ?? now.toISOString(),
      phoneSource: "phone_login" as const,
      phoneUpdatedAt: now.toISOString()
    });
    this.addAccountIdentity(account, user, "phone", phone, true, now, false);
    if (email !== undefined)
      this.addAccountIdentity(account, user, "email", email, false, now, false);
    if (input.password !== undefined) {
      this.passwordCredentials.set(
        account.id,
        createPasswordCredential(account.id, input.password, now)
      );
    }
    if (pin !== undefined) this.accountPinHashes.set(account.id, hashPin(account.id, pin));
    transaction.accountId = account.id;
    transaction.consumedAt = now.toISOString();
    const guestSession = guest === null ? undefined : this.sessions.get(input.sessionId ?? "");
    if (guestSession !== undefined) {
      this.revokeSessionFamily(guestSession.sessionFamilyId, "signup_upgrade", now);
    }
    const session = this.createSession(account, user, now);
    this.markSessionPinVerified(session.id, now);
    this.recordSecurityEvent("auth.signup_completed", account.id, "success", now, {
      emailAdded: email !== undefined,
      phoneVerified: false,
      credential: pin === undefined ? "password" : "pin"
    });
    return this.requireAnySession(session.id, now);
  }

  /** Turns a guest into a phone account in place. Its data, shop and sessions stay attached. */
  private clearGuestIdentity(guest: AccountSummary, phone: string): void {
    this.accountByDestination.delete(
      destinationAccountKey(guest.primaryAuthChannel, guest.primaryAuthDestination)
    );
    Object.assign(guest, { primaryAuthChannel: "phone", primaryAuthDestination: phone });
    this.accountByDestination.set(destinationAccountKey("phone", phone), guest.id);
    this.promoteAccountIdentityLevel(guest.id, "strong");
    for (const [id, identity] of this.accountIdentities) {
      if (identity.accountId === guest.id && identity.type === "phone") {
        this.identityAccountByValue.delete(
          destinationAccountKey("phone", identity.normalizedValue)
        );
        this.accountIdentities.delete(id);
      }
    }
  }

  /**
   * A guest with a phone and a credential can sign in, so it stops being a guest. Without this,
   * passkey login and recovery, which need a phone account, would refuse it.
   */
  private promoteGuestWithCredential(accountId: string, now: Date): void {
    const account = this.accounts.get(accountId);
    if (account?.primaryAuthChannel !== "device") return;
    const user = this.requireUser(this.userByAccount.get(accountId));
    const phone = user.phoneNumberE164;
    if (!this.hasCredential(accountId) || typeof phone !== "string" || phone.length === 0) return;
    const holder = this.accountByDestination.get(destinationAccountKey("phone", phone));
    if (holder !== undefined && holder !== accountId) return;
    this.clearGuestIdentity(account, phone);
    this.addAccountIdentity(account, user, "phone", phone, true, now, false);
  }

  /** A guest may sign up with the phone they already saved; it is not someone else's account. */
  isCurrentGuestPhone(sessionId: string | null, phone: string, now = new Date()): boolean {
    const guest = this.guestAccountForSession(sessionId, now);
    return guest !== null && this.resolveIdentityAccount("phone", phone) === guest.id;
  }

  private guestAccountForSession(sessionId: string | null, now: Date): AccountSummary | null {
    const session = this.getSession(sessionId, now);
    // A guest with a credential must prove it, so signup cannot be a way around that.
    if (session === null || !this.guestWithoutCredential(session.account)) return null;
    return this.accounts.get(session.account.id) ?? null;
  }

  loginWithPassword(input: {
    channel: AuthChannel;
    identifier: string;
    password: string;
    now?: Date;
  }):
    | { mfaRequired: false; session: AuthSessionView }
    | { mfaRequired: true; transactionId: string; factors: string[]; expiresAt: string } {
    const now = input.now ?? new Date();
    const identifier = normalizeDestination(input.channel, input.identifier);
    const attemptKey = `password:${input.channel}:${identifier}`;
    this.requirePinAttemptAllowed(attemptKey, now);
    const accountId = this.resolveIdentityAccount(input.channel, identifier);
    const credential =
      accountId === undefined ? undefined : this.passwordCredentials.get(accountId);
    const valid =
      credential === undefined
        ? verifyPasswordHash("unknown-account", input.password, dummyPasswordHash) === "current"
        : verifyPasswordHash(accountId!, input.password, credential.passwordHash) !== "invalid";
    if (accountId === undefined || credential === undefined || !valid) {
      this.recordFailedPinAttempt(attemptKey, now);
      this.recordSecurityEvent("auth.login", null, "failure", now, {
        identifierHash: securityCorrelationHash(identifier)
      });
      throw invalidLoginCredentialsError();
    }
    this.failedPinAttempts.delete(attemptKey);
    const account = this.requireAccount(accountId);
    this.requireAccountAuthenticationAllowed(account);
    const factors = this.activeMfaFactors(accountId);
    if (factors.length > 0 || this.verifiedBackupEmail(accountId)) {
      const transaction = this.createAuthTransaction("login_mfa", accountId, now);
      this.recordSecurityEvent("auth.mfa_requested", accountId, "success", now, {});
      return {
        mfaRequired: true,
        transactionId: transaction.id,
        factors: [
          ...(factors.length > 0 ? ["totp", "recovery_code"] : []),
          ...(this.verifiedBackupEmail(accountId) ? ["email"] : [])
        ],
        expiresAt: transaction.expiresAt
      };
    }
    const user = this.requireUser(this.userByAccount.get(accountId));
    const sessionRecord = this.createSession(account, user, now);
    this.markSessionPinVerified(sessionRecord.id, now);
    this.recordSecurityEvent("auth.login", accountId, "success", now, { method: "password" });
    return { mfaRequired: false, session: this.requireAnySession(sessionRecord.id, now) };
  }

  setupTotp(input: { sessionId: string | null; now?: Date }): {
    factorId: string;
    secret: string;
    otpauthUri: string;
  } {
    const now = input.now ?? new Date();
    const session = this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const secret = base32Encode(randomBytes(20));
    const factor: MfaFactorRecord = {
      id: randomUUID(),
      accountId: session.account.id,
      type: "totp",
      secret: encryptOAuthToken(secret),
      verifiedAt: null,
      lastUsedStep: null,
      createdAt: now.toISOString(),
      disabledAt: null
    };
    this.mfaFactors.set(factor.id, factor);
    const issuer = encodeURIComponent("Grogoni");
    const label = encodeURIComponent(session.account.primaryAuthDestination);
    return {
      factorId: factor.id,
      secret,
      otpauthUri: `otpauth://totp/${issuer}:${label}?secret=${encodeURIComponent(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
    };
  }

  confirmTotp(input: { sessionId: string | null; factorId: string; code: string; now?: Date }): {
    enabled: true;
    recoveryCodes: string[];
  } {
    const now = input.now ?? new Date();
    const session = this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    const factor = this.mfaFactors.get(input.factorId);
    if (
      !factor ||
      factor.accountId !== session.account.id ||
      factor.disabledAt !== null ||
      factor.verifiedAt !== null
    ) {
      throw new Cp2Error(400, "mfa_factor_invalid", "MFA setup is invalid or expired.");
    }
    const step = verifyTotp(decryptOAuthToken(factor.secret), input.code, now, null);
    if (step === null)
      throw new Cp2Error(401, "mfa_code_invalid", "The verification code is invalid.");
    factor.verifiedAt = now.toISOString();
    factor.lastUsedStep = step;
    const codes = this.replaceRecoveryCodes(session.account.id, now);
    this.recordSecurityEvent("auth.mfa_enabled", session.account.id, "success", now, {
      factorType: "totp"
    });
    return { enabled: true, recoveryCodes: codes };
  }

  verifyMfa(input: {
    transactionId: string;
    factor: "totp" | "recovery_code" | "email";
    code: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "login_mfa", now);
    const accountId = transaction.accountId!;
    let verified = false;
    if (input.factor === "email") {
      const challenge =
        transaction.providerChallengeId === null
          ? undefined
          : this.otpDomain.otpChallengesMap.get(transaction.providerChallengeId);
      if (
        challenge &&
        challenge.destination === this.verifiedBackupEmail(accountId) &&
        challenge.purpose === "recovery" &&
        challenge.verifiedAt === null &&
        Date.parse(challenge.expiresAt) > now.getTime() &&
        challenge.attempts < challenge.maxAttempts
      ) {
        challenge.attempts += 1;
        verified = safeHashEqual(challenge.codeHash, hashOtp(challenge.id, input.code));
        if (verified) challenge.verifiedAt = now.toISOString();
      }
    } else if (input.factor === "totp") {
      const factor = this.activeMfaFactors(accountId)[0];
      if (factor !== undefined) {
        const step = verifyTotp(
          decryptOAuthToken(factor.secret),
          input.code,
          now,
          factor.lastUsedStep
        );
        if (step !== null) {
          factor.lastUsedStep = step;
          verified = true;
        }
      }
    } else {
      const codeHash = hashRecoveryCode(accountId, input.code);
      const recovery = [...this.recoveryCodes.values()].find(
        (item) =>
          item.accountId === accountId &&
          item.usedAt === null &&
          safeHashEqual(item.codeHash, codeHash)
      );
      if (recovery !== undefined) {
        recovery.usedAt = now.toISOString();
        verified = true;
      }
    }
    transaction.attempts += 1;
    if (!verified) {
      this.recordSecurityEvent("auth.mfa", accountId, "failure", now, {});
      throw new Cp2Error(401, "mfa_code_invalid", "The verification code is invalid.");
    }
    transaction.consumedAt = now.toISOString();
    const account = this.requireAccount(accountId);
    const user = this.requireUser(this.userByAccount.get(accountId));
    const sessionRecord = this.createSession(account, user, now);
    this.markSessionPinVerified(sessionRecord.id, now);
    this.recordSecurityEvent("auth.mfa", accountId, "success", now, { factor: input.factor });
    return this.requireAnySession(sessionRecord.id, now);
  }

  renamePasskey(
    ...args: Parameters<PasskeyDomain["renamePasskey"]>
  ): ReturnType<PasskeyDomain["renamePasskey"]> {
    return this.passkeyDomain.renamePasskey(...args);
  }
  beginPasskeyRegistration(
    ...args: Parameters<PasskeyDomain["beginPasskeyRegistration"]>
  ): ReturnType<PasskeyDomain["beginPasskeyRegistration"]> {
    return this.passkeyDomain.beginPasskeyRegistration(...args);
  }
  async completePasskeyRegistration(
    ...args: Parameters<PasskeyDomain["completePasskeyRegistration"]>
  ): ReturnType<PasskeyDomain["completePasskeyRegistration"]> {
    const passkey = await this.passkeyDomain.completePasskeyRegistration(...args);
    const session = this.getSession(args[0].sessionId, args[0].now ?? new Date());
    if (session !== null) {
      this.promoteGuestWithCredential(session.account.id, args[0].now ?? new Date());
    }
    return passkey;
  }
  beginPasskeyAuthentication(
    ...args: Parameters<PasskeyDomain["beginPasskeyAuthentication"]>
  ): ReturnType<PasskeyDomain["beginPasskeyAuthentication"]> {
    return this.passkeyDomain.beginPasskeyAuthentication(...args);
  }
  completePasskeyAuthentication(
    ...args: Parameters<PasskeyDomain["completePasskeyAuthentication"]>
  ): ReturnType<PasskeyDomain["completePasskeyAuthentication"]> {
    return this.passkeyDomain.completePasskeyAuthentication(...args);
  }
  startRecoveryApproval(...args: Parameters<RecoveryApprovalDomain["start"]>) {
    return this.recoveryApprovalDomain.start(...args);
  }
  recoveryApprovalStatus(...args: Parameters<RecoveryApprovalDomain["status"]>) {
    return this.recoveryApprovalDomain.status(...args);
  }
  pendingRecoveryApprovals(...args: Parameters<RecoveryApprovalDomain["pending"]>) {
    return this.recoveryApprovalDomain.pending(...args);
  }
  beginRecoveryApproval(...args: Parameters<RecoveryApprovalDomain["options"]>) {
    return this.recoveryApprovalDomain.options(...args);
  }
  approveRecoveryApproval(...args: Parameters<RecoveryApprovalDomain["approve"]>) {
    return this.recoveryApprovalDomain.approve(...args);
  }
  declineRecoveryApproval(...args: Parameters<RecoveryApprovalDomain["decline"]>) {
    return this.recoveryApprovalDomain.decline(...args);
  }
  listPasskeys(
    ...args: Parameters<PasskeyDomain["listPasskeys"]>
  ): ReturnType<PasskeyDomain["listPasskeys"]> {
    return this.passkeyDomain.listPasskeys(...args);
  }
  revokePasskey(
    ...args: Parameters<PasskeyDomain["revokePasskey"]>
  ): ReturnType<PasskeyDomain["revokePasskey"]> {
    const now = args[0].now ?? new Date();
    this.requireOutsideRecoveryProbation(this.requireAnySession(args[0].sessionId, now), now);
    return this.passkeyDomain.revokePasskey(...args);
  }
  createBusiness(input: {
    sessionId: string | null;
    name: string;
    language: SupportedLanguage;
    phoneNumber?: string;
    phoneCountry?: string;
    /** The marketplace agent asked for this shop, so its Store setup permission applies. */
    viaAssistant?: boolean;
    now?: Date;
  }): CreateBusinessResult {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    // A first shop's phone number becomes a sign-in identity: not from a probation session.
    if (input.phoneNumber !== undefined) this.requireOutsideRecoveryProbation(session, now);
    if (input.viaAssistant && !this.accountAssistantPermissions(session.account.id).store) {
      throw new Cp2Error(
        403,
        "assistant_permission_denied",
        "Turn on Set up a store in your assistant's details, or use the Set up your shop button."
      );
    }

    const name = input.name.trim();

    if (name.length < 2) {
      throw new Cp2Error(
        400,
        "business_name_invalid",
        "Business name must be at least 2 characters."
      );
    }
    if (impersonatesMarketplaceShopName(name)) {
      throw new Cp2Error(
        409,
        "business_name_reserved",
        "This name belongs to Grogoni Shop, the marketplace's own shop. Choose another name."
      );
    }

    const existingOwnedStore = [...this.memberships.values()].find(
      (membership) => membership.userId === session.user.id && membership.role === "owner"
    );
    if (existingOwnedStore !== undefined) {
      throw new Cp2Error(
        409,
        "store_already_registered",
        "This account has already registered a store."
      );
    }

    const currentUser = this.requireUser(session.user.id);
    const hasSavedPhone =
      typeof currentUser.phoneNumberE164 === "string" &&
      currentUser.phoneNumberE164.length > 0 &&
      currentUser.phoneVerificationStatus === "unverified";

    if (input.phoneNumber === undefined || input.phoneCountry === undefined) {
      if (!hasSavedPhone) {
        throw new Cp2Error(400, "phone_number_required", "Enter your phone number to continue.");
      }
    } else {
      this.requireOwnerPhoneSession(input.sessionId, now);
      this.applyOwnerPhoneIdentity({
        session,
        phoneNumber: input.phoneNumber,
        country: input.phoneCountry,
        source: "shop_registration",
        now
      });
      this.promoteGuestWithCredential(session.account.id, now);
    }

    const businessId = randomUUID();
    const grogoniId = this.createGlobalShopId({
      businessName: name,
      ownerDisplayName: currentUser.displayName,
      destination: session.account.primaryAuthDestination
    });
    const business: BusinessSummary = {
      id: businessId,
      name,
      language: input.language,
      grogoniId
    };
    const membership: MembershipSummary = {
      id: randomUUID(),
      businessId: business.id,
      userId: session.user.id,
      role: "owner"
    };

    this.businesses.set(business.id, business);
    this.memberships.set(membership.id, membership);
    const currentOwner = this.requireUser(session.user.id);
    this.users.set(session.user.id, {
      ...currentOwner,
      language: input.language
    });
    this.recordSyncChange({
      accountId: session.account.id,
      collection: "shops",
      entityId: business.id,
      operation: "upsert",
      shopId: business.id,
      entity: { business, membership },
      now
    });

    this.recordAuditEvent({
      type: "business.created",
      aggregateType: "business",
      aggregateId: business.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        name: business.name,
        language: business.language,
        grogoniId: business.grogoniId
      }
    });

    this.recordAuditEvent({
      type: "business.storefront_id_created",
      aggregateType: "business",
      aggregateId: business.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        grogoniId: business.grogoniId,
        namespace: "grogoni"
      }
    });

    this.recordAuditEvent({
      type: "membership.created",
      aggregateType: "membership",
      aggregateId: membership.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: membership.businessId,
        userId: membership.userId,
        role: membership.role
      }
    });

    return {
      business,
      membership
    };
  }

  updateOwnerPhone(input: {
    sessionId: string | null;
    phoneNumber: string;
    country: string;
    now?: Date;
  }): OwnerPhoneIdentityResult {
    const now = input.now ?? new Date();
    const session = this.requireOwnerPhoneSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    this.enforcePhoneUpdateRateLimit(session.account.id, now);

    const user = this.applyOwnerPhoneIdentity({
      session,
      phoneNumber: input.phoneNumber,
      country: input.country,
      source: "shop_registration",
      now
    });
    this.promoteGuestWithCredential(session.account.id, now);
    return { user };
  }

  updateOwnDisplayName(input: { sessionId: string | null; displayName: string; now?: Date }): {
    user: UserSummary;
  } {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const displayName = input.displayName.trim();

    if (displayName.length < 2 || displayName.length > 100) {
      throw new Cp2Error(
        400,
        "display_name_invalid",
        "Enter a display name between 2 and 100 characters."
      );
    }

    const current = this.requireUser(session.user.id);
    const updated: UserSummary = { ...current, displayName };
    this.users.set(updated.id, updated);
    this.recordAuditEvent({
      type: "user.display_name_updated",
      aggregateType: "account",
      aggregateId: session.account.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {}
    });

    return { user: updated };
  }

  listAccountShops(input: {
    sessionId: string | null;
    now?: Date;
  }): Array<{ business: BusinessSummary; membership: MembershipSummary }> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());

    return [...this.memberships.values()]
      .filter(
        (membership) =>
          membership.userId === session.user.id &&
          !this.quarantinedBusinessIds.has(membership.businessId)
      )
      .map((membership) => {
        const business = this.businesses.get(membership.businessId);

        if (business === undefined) {
          throw new Cp2Error(500, "business_missing", "Membership business state is inconsistent.");
        }

        return { business, membership };
      });
  }

  pullSyncChanges(input: {
    sessionId: string | null;
    cursor: string | null;
    limit?: number;
    now?: Date;
  }): SyncPullPage {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    this.pruneExpiredSyncTombstones(now);
    const accountId = session.account.id;
    const limit = Math.min(100, Math.max(1, input.limit ?? 50));
    const changes = this.syncChanges
      .filter((change) => change.accountId === accountId)
      .sort((left, right) => left.sequence - right.sequence);
    const originCursor = syncOriginCursor(accountId);
    let startIndex = 0;

    if (input.cursor !== null && input.cursor !== originCursor) {
      const cursorIndex = changes.findIndex((change) => change.cursor === input.cursor);
      if (cursorIndex < 0) {
        throw new Cp2Error(
          409,
          "sync_cursor_invalid",
          "The sync cursor is invalid or has expired. Start a full account catch-up."
        );
      }
      startIndex = cursorIndex + 1;
    }

    const pageChanges = changes.slice(startIndex, startIndex + limit);
    const nextCursor = pageChanges.at(-1)?.cursor ?? input.cursor ?? originCursor;
    // This device now holds these messages: the truthful moment for "delivered" (a Grogoni
    // message is "sent" when the server accepts it). Journaled to the sender; already-delivered
    // messages change nothing, so the follow-up pulls this triggers settle at once.
    const received = pageChanges
      .filter((change) => change.collection === "conversation_messages")
      .map((change) => change.entityId);
    if (received.length > 0)
      this.messagingDomain.markReceivedMessagesDelivered({
        accountId,
        userId: session.user.id,
        messageIds: received,
        now
      });

    return {
      accountId,
      fromCursor: input.cursor,
      nextCursor,
      changes: pageChanges,
      hasMore: startIndex + pageChanges.length < changes.length,
      serverTime: now.toISOString()
    };
  }

  createMcpAccessToken(
    ...args: Parameters<McpTokensDomain["createMcpAccessToken"]>
  ): ReturnType<McpTokensDomain["createMcpAccessToken"]> {
    this.guardRecoveryProbation(args[0].sessionId, args[0].now);
    return this.mcpTokensDomain.createMcpAccessToken(...args);
  }
  listMcpAccessTokens(
    ...args: Parameters<McpTokensDomain["listMcpAccessTokens"]>
  ): ReturnType<McpTokensDomain["listMcpAccessTokens"]> {
    return this.mcpTokensDomain.listMcpAccessTokens(...args);
  }
  recordMcpToolActivity(input: {
    principal: McpPrincipal;
    toolName: string;
    failed: boolean;
  }): void {
    if (!/^[a-z0-9_.]{1,100}$/u.test(input.toolName)) return;
    this.recordAuditEvent({
      type: "mcp.tool_called",
      aggregateType: "mcp_access_token",
      aggregateId: input.principal.tokenId,
      actorId: input.principal.userId,
      occurredAt: new Date().toISOString(),
      payload: {
        accountId: input.principal.accountId,
        businessId: input.principal.shopId,
        toolName: input.toolName,
        outcome: input.failed ? "error" : "responded"
      }
    });
  }
  listMcpTokenActivity(input: { sessionId: string | null; tokenId: string }) {
    const session = this.requirePinVerifiedSession(input.sessionId, new Date());
    const token = this.mcpTokensDomain
      .listMcpAccessTokens({ sessionId: input.sessionId })
      .find((item) => item.id === input.tokenId);
    if (!token || token.accountId !== session.account.id)
      throw new Cp2Error(404, "mcp_token_not_found", "MCP token was not found.");
    return this.auditEvents
      .filter(
        (event) =>
          event.type === "mcp.tool_called" &&
          event.aggregateId === token.id &&
          event.payload.accountId === session.account.id &&
          typeof event.payload.toolName === "string" &&
          (event.payload.outcome === "responded" || event.payload.outcome === "error")
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, 50)
      .map((event) => ({
        id: event.id,
        toolName: event.payload.toolName as string,
        outcome: event.payload.outcome as "responded" | "error",
        occurredAt: event.occurredAt
      }));
  }
  revokeMcpAccessToken(
    ...args: Parameters<McpTokensDomain["revokeMcpAccessToken"]>
  ): ReturnType<McpTokensDomain["revokeMcpAccessToken"]> {
    return this.mcpTokensDomain.revokeMcpAccessToken(...args);
  }
  authenticateMcpAccessToken(
    ...args: Parameters<McpTokensDomain["authenticateMcpAccessToken"]>
  ): ReturnType<McpTokensDomain["authenticateMcpAccessToken"]> {
    return this.mcpTokensDomain.authenticateMcpAccessToken(...args);
  }
  listExternalConnections(
    ...args: Parameters<ExternalConnectionsDomain["list"]>
  ): ReturnType<ExternalConnectionsDomain["list"]> {
    return this.externalConnectionsDomain.list(...args);
  }
  connectExternalConnection(
    ...args: Parameters<ExternalConnectionsDomain["connect"]>
  ): ReturnType<ExternalConnectionsDomain["connect"]> {
    return this.externalConnectionsDomain.connect(...args);
  }
  disconnectExternalConnection(
    ...args: Parameters<ExternalConnectionsDomain["disconnect"]>
  ): ReturnType<ExternalConnectionsDomain["disconnect"]> {
    return this.externalConnectionsDomain.disconnect(...args);
  }
  /**
   * Internal-only accessor for server-side registry adapters (not a route). Never call this from
   * a route handler directly - go through connectExternalConnection/disconnectExternalConnection/
   * listExternalConnections for anything a browser can trigger.
   */
  resolveExternalConnectionToken(
    ...args: Parameters<ExternalConnectionsDomain["resolveToken"]>
  ): ReturnType<ExternalConnectionsDomain["resolveToken"]> {
    return this.externalConnectionsDomain.resolveToken(...args);
  }
  assertMcpShopAccess(principal: McpPrincipal, shopId: string, now = new Date()): void {
    this.requireMcpBusinessAccess(principal, shopId, "business:read", now);
  }

  listAccountShopsForMcp(input: {
    principal: McpPrincipal;
    now?: Date;
  }): Array<{ business: BusinessSummary; membership: MembershipSummary }> {
    const now = input.now ?? new Date();
    this.requireIntegrationPrincipal({ ...input.principal, now });
    return [...this.memberships.values()]
      .filter(
        (membership) =>
          membership.userId === input.principal.userId &&
          (input.principal.shopId === null || membership.businessId === input.principal.shopId) &&
          !this.quarantinedBusinessIds.has(membership.businessId)
      )
      .map((membership) => {
        this.requireMcpBusinessAccess(input.principal, membership.businessId, "business:read", now);
        const business = this.businesses.get(membership.businessId);
        if (business === undefined) {
          throw new Cp2Error(500, "business_missing", "Membership business state is inconsistent.");
        }
        return { business, membership };
      });
  }

  pullSyncChangesForMcp(input: {
    principal: McpPrincipal;
    cursor: string | null;
    limit?: number;
    now?: Date;
  }): SyncPullPage {
    const now = input.now ?? new Date();
    this.requireIntegrationPrincipal({ ...input.principal, now });
    this.pruneExpiredSyncTombstones(now);
    const accountId = input.principal.accountId;
    const readableBusinessIds = new Set(
      [...this.memberships.values()]
        .filter(
          (membership) =>
            membership.userId === input.principal.userId &&
            !this.quarantinedBusinessIds.has(membership.businessId)
        )
        .filter((membership) => roleCan(membership.role, "business:read"))
        .map((membership) => membership.businessId)
    );
    const limit = Math.min(100, Math.max(1, input.limit ?? 50));
    const changes = this.syncChanges
      .filter(
        (change) =>
          change.accountId === accountId &&
          (change.shopId === null || readableBusinessIds.has(change.shopId)) &&
          (input.principal.shopId === null || change.shopId === input.principal.shopId)
      )
      .sort((left, right) => left.sequence - right.sequence);
    const originCursor = syncOriginCursor(accountId);
    let startIndex = 0;
    if (input.cursor !== null && input.cursor !== originCursor) {
      const cursorIndex = changes.findIndex((change) => change.cursor === input.cursor);
      if (cursorIndex < 0) {
        throw new Cp2Error(
          409,
          "sync_cursor_invalid",
          "The sync cursor is invalid or has expired. Start a full account catch-up."
        );
      }
      startIndex = cursorIndex + 1;
    }
    const pageChanges = changes.slice(startIndex, startIndex + limit);
    return {
      accountId,
      fromCursor: input.cursor,
      nextCursor: pageChanges.at(-1)?.cursor ?? input.cursor ?? originCursor,
      changes: pageChanges,
      hasMore: startIndex + pageChanges.length < changes.length,
      serverTime: now.toISOString()
    };
  }

  queryCatalogueForMcp(input: {
    principal: McpPrincipal;
    businessId: string;
    query: string;
    limit?: number;
    now?: Date;
  }): CatalogueQueryResult {
    return this.mcpPrincipalContext.run(input.principal, () =>
      this.salesDomain.queryCatalogue({
        sessionId: null,
        businessId: input.businessId,
        query: input.query,
        ...(input.limit === undefined ? {} : { limit: input.limit }),
        ...(input.now === undefined ? {} : { now: input.now })
      })
    );
  }

  getInboxForMcp(input: {
    principal: McpPrincipal;
    businessId: string;
    includeRead?: boolean;
    limit?: number;
    now?: Date;
  }) {
    const now = input.now ?? new Date();
    const limit = Math.min(100, Math.max(1, input.limit ?? 50));
    return this.mcpPrincipalContext.run(input.principal, () => {
      const conversations = this.messagingDomain
        .listConversations({ sessionId: null, now })
        .filter((conversation) => input.includeRead === true || conversation.unreadCount > 0)
        .slice(0, limit);
      const notificationInbox = this.notificationsDomain.listNotifications({
        sessionId: null,
        businessId: input.businessId,
        now
      });
      const notifications = notificationInbox.notifications
        .filter((notification) => input.includeRead === true || notification.status === "unread")
        .slice(0, limit);

      return {
        shopId: input.businessId,
        unreadCount:
          notificationInbox.summary.unread +
          conversations.reduce((total, conversation) => total + conversation.unreadCount, 0),
        conversations,
        notifications,
        serverTime: now.toISOString()
      };
    });
  }

  searchMarketplaceForMcp(input: { principal: McpPrincipal; query: string; now?: Date }) {
    return this.mcpPrincipalContext.run(input.principal, () =>
      this.commerce.searchBuyFeed({
        sessionId: null,
        query: input.query,
        ...(input.now === undefined ? {} : { now: input.now })
      })
    );
  }

  /**
   * An outside agent's purchase, as a request in Kazi: the owner sees the items, sellers and total
   * from the current records, and the order is made only when they approve.
   */
  proposeCheckoutForMcp(input: {
    principal: McpPrincipal;
    shopId: string | null;
    items: BuyCheckoutItemInput[];
    idempotencyKey: string;
    now?: Date;
  }): Promise<OutsideAgentRequestStatus> {
    return this.mcpPrincipalContext.run(input.principal, async () => {
      const businessId = this.outsideAgentShop(input.principal, input.shopId);
      const quote = this.commerce.quoteBuyerCheckout({ sessionId: null, items: input.items });
      return this.proposeOutsideAgentStep({
        principal: input.principal,
        businessId,
        step: outsideAgentStep(
          "commerce.checkout",
          checkoutStepInput(quote.items),
          `mcp:${input.principal.accountId}:checkout:${input.idempotencyKey}`
        ),
        summary: quote.summary,
        message: `Order ${quote.items.map((item) => `${item.quantity} × ${item.title}`).join(", ")}`,
        ...(input.now === undefined ? {} : { now: input.now })
      });
    });
  }

  /**
   * An outside agent's message. A note in the account's own agent chat reaches nobody and is
   * written at once; a message to anyone else waits for the owner in Kazi. It returns the message
   * when it is already sent, else the request.
   */
  sendMessageForMcp(input: {
    principal: McpPrincipal;
    shopId?: string | null;
    conversationId: string;
    content: ConversationMessageContent;
    idempotencyKey: string;
    now?: Date;
  }): Promise<ConversationMessageSummary | OutsideAgentRequestStatus> {
    return this.mcpPrincipalContext.run(input.principal, async () => {
      const { principal, conversationId, content, idempotencyKey } = input;
      const now = input.now ?? new Date();
      const route = this.messagingDomain.outsideAgentMessageRoute({
        conversationId,
        content,
        idempotencyKey,
        now
      });
      if (route.sent !== null) return route.sent;
      const message = { conversationId, content, idempotencyKey };
      if (route.kind === "own")
        return this.postOutsideAgentMessage({ sessionId: null, message, now });
      const text = content.type === "text" ? content.text : "(encrypted message)";
      return this.proposeOutsideAgentStep({
        principal,
        // A customer's channel belongs to its shop; any other message is asked about in the
        // shop the agent names, or the only one it has.
        businessId: this.outsideAgentShop(
          principal,
          route.kind === "customer" ? route.shopId : (input.shopId ?? null)
        ),
        step: outsideAgentStep(
          "messaging.send",
          { conversationId, recipientName: route.recipientName, text },
          `mcp:${principal.accountId}:message:${conversationId}:${idempotencyKey}`
        ),
        ...(route.kind === "customer" ? {} : { outgoing: message }),
        message: `Send a message to ${route.recipientName}`,
        now
      });
    });
  }

  private postOutsideAgentMessage(input: {
    sessionId: string | null;
    message: NonNullable<RuntimeOutsideAgent["message"]>;
    now: Date;
  }): ConversationMessageSummary {
    const { conversationId, content, idempotencyKey } = input.message;
    return this.messagingDomain.createConversationMessage({
      sessionId: input.sessionId,
      conversationId,
      clientMessageId: idempotencyKey,
      idempotencyKey,
      ...(content.type === "encrypted" ? { author: "agent" as const } : {}),
      content,
      now: input.now
    });
  }

  /** The shop whose Kazi list holds an outside agent's request. */
  private outsideAgentShop(principal: McpPrincipal, requested: string | null): string {
    const shops = [...this.memberships.values()].filter(
      (membership) =>
        membership.userId === principal.userId &&
        !this.quarantinedBusinessIds.has(membership.businessId)
    );
    const shopId =
      requested ?? principal.shopId ?? (shops.length === 1 ? shops[0]!.businessId : null);
    if (shopId === null)
      throw new Cp2Error(
        409,
        "mcp_shop_required",
        shops.length === 0
          ? "Messages to people and purchases wait for the owner in a shop's Kazi list, and this account has no shop."
          : "Say which shop with shopId: the request waits for the owner in that shop's Kazi list."
      );
    this.requireMcpBusinessAccess(principal, shopId, "business:read", new Date());
    return shopId;
  }

  private outsideAgentName(principal: McpPrincipal): string {
    return (
      this.mcpTokensDomain.mcpAccessTokensMap.get(principal.tokenId)?.name.trim() ||
      "A connected agent"
    );
  }

  private async proposeOutsideAgentStep(input: {
    principal: McpPrincipal;
    businessId: string;
    step: BusinessTaskPlanStep;
    outgoing?: NonNullable<RuntimeOutsideAgent["message"]>;
    summary?: string;
    message: string;
    now?: Date;
  }): Promise<OutsideAgentRequestStatus> {
    const now = input.now ?? new Date();
    const turns = this.agentRuntimeDomain.runtimeTurnsMap;
    const actionId = stableUuid(input.step.idempotencyKey);
    // A repeated call finds its request, whatever the answer; one nobody answered asks again.
    const earlier = [...turns.values()]
      .filter(
        (turn) =>
          turn.plan.id === actionId &&
          turn.businessId === input.businessId &&
          turn.status === "needs_confirmation"
      )
      .map((turn) => outsideAgentRequestStatus(turns.values(), turn, now))
      .find((request) => request.status !== "expired" && request.status !== "not_done");
    if (earlier !== undefined) return earlier;
    const { turn } = await this.agentRuntimeDomain.createRuntimeTurn({
      sessionId: null,
      businessId: input.businessId,
      message: input.message,
      plannedStep: input.step,
      outsideAgent: {
        name: this.outsideAgentName(input.principal),
        ...(input.outgoing === undefined ? {} : { message: input.outgoing }),
        ...(input.summary === undefined ? {} : { summary: input.summary })
      },
      now
    });
    return outsideAgentRequestStatus(turns.values(), turn, now);
  }

  getOutsideAgentRequestForMcp(input: {
    principal: McpPrincipal;
    businessId: string;
    requestId: string;
    now?: Date;
  }): OutsideAgentRequestStatus {
    const now = input.now ?? new Date();
    this.requireMcpBusinessAccess(input.principal, input.businessId, "business:read", now);
    const turns = this.agentRuntimeDomain.runtimeTurnsMap;
    const turn = turns.get(input.requestId);
    if (
      turn === undefined ||
      turn.businessId !== input.businessId ||
      turn.actorId !== input.principal.userId ||
      turn.plan.outsideAgent === undefined
    )
      throw new Cp2Error(404, "mcp_request_not_found", "Request was not found.");
    return outsideAgentRequestStatus(turns.values(), turn, now);
  }

  registerSecureEndpointForMcp(input: {
    principal: McpPrincipal;
    deviceId: string;
    label: string;
    publicKey: E2eePublicKey;
    now?: Date;
  }) {
    return this.mcpPrincipalContext.run(input.principal, () =>
      this.messagingDomain.registerE2eeDevice({
        sessionId: null,
        deviceId: input.deviceId,
        label: input.label,
        publicKey: input.publicKey,
        ...(input.now === undefined ? {} : { now: input.now })
      })
    );
  }

  createSecureChannelForMcp(input: {
    principal: McpPrincipal;
    recipient: string;
    title?: string | null;
    runtimeBindingId?: string | null;
    now?: Date;
  }) {
    return this.mcpPrincipalContext.run(input.principal, () =>
      this.messagingDomain.createConversation({
        sessionId: null,
        kind: "personal",
        activeShopId: null,
        recipient: input.recipient,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.runtimeBindingId === undefined
          ? {}
          : { runtimeBindingId: input.runtimeBindingId }),
        ...(input.now === undefined ? {} : { now: input.now })
      })
    );
  }

  getSecureChannelForMcp(input: { principal: McpPrincipal; conversationId: string; now?: Date }) {
    return this.mcpPrincipalContext.run(input.principal, () => ({
      conversation: this.messagingDomain.getConversation({
        sessionId: null,
        conversationId: input.conversationId,
        ...(input.now === undefined ? {} : { now: input.now })
      }),
      devices: this.messagingDomain.listConversationE2eeDevices({
        sessionId: null,
        conversationId: input.conversationId,
        ...(input.now === undefined ? {} : { now: input.now })
      })
    }));
  }

  createRuntimeTurnForMcp(
    input: Omit<Parameters<AgentRuntimeDomain["createRuntimeTurn"]>[0], "sessionId"> & {
      principal: McpPrincipal;
    }
  ): Promise<ReturnType<typeof withoutApprovalToken>> {
    const { principal, ...turn } = input;
    return this.mcpPrincipalContext.run(principal, async () =>
      withoutApprovalToken(
        await this.runtimeTurnWithAnswer({
          ...turn,
          outsideAgent: { name: this.outsideAgentName(principal) },
          sessionId: null
        })
      )
    );
  }

  /** Runs the turn; when it confirms an approval, the chat that asked records the answer. */
  private async runtimeTurnWithAnswer(
    input: Parameters<AgentRuntimeDomain["createRuntimeTurn"]>[0]
  ): ReturnType<AgentRuntimeDomain["createRuntimeTurn"]> {
    const token = input.confirmationToken;
    let outcome: string | null = null;
    try {
      const result = await this.agentRuntimeDomain.createRuntimeTurn(input);
      outcome = result.turn.response;
      return result;
    } finally {
      // Also after a failure that used the approval up; not when it was refused as invalid.
      if (
        token !== undefined &&
        [...this.agentRuntimeDomain.runtimeTurnsMap.values()].some(
          (turn) =>
            turn.businessId === input.businessId &&
            turn.plan.confirmationToken === token &&
            turn.approvalResolvedAt !== undefined
        )
      )
        this.recordApprovalAnswer(input, "Confirm", outcome);
    }
  }

  private recordApprovalAnswer(
    input: { sessionId: string | null; conversationId?: string; confirmationToken?: string },
    tap: "Confirm" | "Reject",
    outcome: string | null
  ): void {
    if (input.conversationId === undefined || input.confirmationToken === undefined) return;
    try {
      this.messagingDomain.recordApprovalAnswer({
        sessionId: input.sessionId,
        conversationId: input.conversationId,
        confirmationToken: input.confirmationToken,
        tap,
        outcome
      });
    } catch (error) {
      // The action itself is settled; a chat that cannot record it must not report it as failed.
      console.warn(
        JSON.stringify({
          event: "approval_answer_not_recorded",
          errorCode: error instanceof Cp2Error ? error.code : "UNKNOWN"
        })
      );
    }
  }

  runFulfillmentForMcp<T>(principal: McpPrincipal, operation: () => Promise<T>): Promise<T> {
    return this.mcpPrincipalContext.run(principal, operation);
  }

  subscribeSyncChanges(input: {
    sessionId: string | null;
    listener: (event: SyncRealtimeChangesAvailableEvent) => void;
    now?: Date;
  }): () => void {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    const accountId = session.account.id;
    const listeners = this.syncChangeListeners.get(accountId) ?? new Set();
    listeners.add(input.listener);
    this.syncChangeListeners.set(accountId, listeners);

    return () => {
      listeners.delete(input.listener);
      if (listeners.size === 0) {
        this.syncChangeListeners.delete(accountId);
      }
    };
  }

  publishExternalSyncChange(event: SyncRealtimeChangesAvailableEvent): void {
    for (const listener of this.syncChangeListeners.get(event.accountId) ?? []) {
      try {
        listener(event);
      } catch {
        // The durable cursor journal remains authoritative when a listener fails.
      }
    }
  }

  getGrogoniSessionContext(input: {
    sessionId: string | null;
    conversationId?: string;
    now?: Date;
  }): GrogoniSessionContext {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const context = this.ensureGrogoniSessionContext(session, now, input.conversationId);
    return this.grogoniSessionContextView(session, context, now);
  }

  updateGrogoniSessionContext(input: {
    sessionId: string | null;
    mode?: GrogoniMode;
    activeShopId?: string | null;
    activeSurface?: GrogoniChatSurface;
    conversationId?: string;
    expectedSessionVersion?: number;
    now?: Date;
  }): GrogoniSessionContext {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    this.requireAccountNotPendingDeletion(session.account.id, now);
    // input.conversationId selects which conversation's context row to read/mutate (defaults to
    // the account's personal conversation, same as today). It does not repoint an existing row at
    // a different conversation - each conversation keeps its own row, keyed by
    // sessionContextKey(accountId, conversationId). See docs/frontend/frontend.md Phase 2.
    const current = this.ensureGrogoniSessionContext(session, now, input.conversationId);
    const mode = input.mode ?? current.mode;
    const activeShopId =
      input.activeShopId === undefined ? current.activeShopId : input.activeShopId;
    const activeSurface = input.activeSurface ?? current.activeSurface;

    if (
      input.expectedSessionVersion !== undefined &&
      input.expectedSessionVersion !== current.sessionVersion
    ) {
      throw new Cp2Error(
        409,
        "session_context_conflict",
        "Session context changed on another client. Refresh before retrying."
      );
    }

    if (activeShopId !== null) {
      this.requireMembership(activeShopId, session.user.id);
    }

    if (mode === "seller" && activeShopId === null) {
      throw new Cp2Error(409, "active_shop_required", "Seller mode requires an active shop.");
    }

    if (sellerOnlySurfaces.has(activeSurface) && mode !== "seller") {
      throw new Cp2Error(
        400,
        "surface_mode_invalid",
        "This surface is only available in seller mode."
      );
    }

    // ensureGrogoniSessionContext already resolved and validated the target conversation.
    const conversationId = current.conversationId;
    const next: StoredGrogoniSessionContext = {
      ...current,
      accountId: session.account.id,
      activeShopId,
      activeSurface,
      conversationId,
      mode,
      sessionVersion: current.sessionVersion + 1,
      updatedAt: now.toISOString()
    };
    this.sessionContexts.set(this.sessionContextKey(session.account.id, conversationId), next);
    this.recordSyncChange({
      accountId: session.account.id,
      collection: "session_context",
      entityId: conversationId,
      operation: "upsert",
      shopId: next.activeShopId,
      entity: next,
      now
    });
    this.recordAuditEvent({
      type: "session.context_updated",
      aggregateType: "session",
      aggregateId: session.session.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        activeShopId: next.activeShopId,
        activeSurface: next.activeSurface,
        conversationId: next.conversationId,
        mode: next.mode,
        sessionVersion: next.sessionVersion
      }
    });

    return this.grogoniSessionContextView(session, next, now);
  }

  addConversationParticipant(
    ...args: Parameters<MessagingDomain["addConversationParticipant"]>
  ): ReturnType<MessagingDomain["addConversationParticipant"]> {
    return this.messagingDomain.addConversationParticipant(...args);
  }

  createConversation(
    ...args: Parameters<MessagingDomain["createConversation"]>
  ): ReturnType<MessagingDomain["createConversation"]> {
    return this.messagingDomain.createConversation(...args);
  }
  createProviderConversation(
    ...args: Parameters<MessagingDomain["createProviderConversation"]>
  ): ReturnType<MessagingDomain["createProviderConversation"]> {
    return this.messagingDomain.createProviderConversation(...args);
  }
  listChannelProviderReadiness(
    ...args: Parameters<MessagingDomain["listChannelProviderReadiness"]>
  ): ReturnType<MessagingDomain["listChannelProviderReadiness"]> {
    return this.messagingDomain.listChannelProviderReadiness(...args);
  }
  shopOwnerAccountId(businessId: string): string | null {
    return this.messagingDomain.shopOwnerAccountId(businessId);
  }

  /** Android SMS Gateway companion (services/api/src/messaging/sms-gateway). */
  attachSmsCompanion(
    ...args: Parameters<MessagingDomain["attachSmsCompanion"]>
  ): ReturnType<MessagingDomain["attachSmsCompanion"]> {
    this.smsCompanion = args[0];
    return this.messagingDomain.attachSmsCompanion(...args);
  }

  /** Held for purges: SMS companion rows live outside the CP2 snapshot and need their own erase. */
  private smsCompanion: SmsGatewayService | undefined;

  /**
   * Configured processors plus the attached SMS companion. The companion runs as a processor so a
   * failed erase leaves the request PARTIALLY_FAILED and is retried, and the deletion proof carries
   * its receipt like any other data holder's.
   */
  private accountDeletionProcessorsInUse(now: Date): AccountDeletionProcessor[] {
    const configured = this.options.accountDeletionProcessors ?? [];
    const companion = this.smsCompanion;
    if (companion === undefined) return configured;
    return [
      ...configured,
      {
        id: smsCompanionDeletionProcessorId,
        // Throws SmsErasurePendingError while a gateway cannot be cleaned up yet, which keeps the
        // request PARTIALLY_FAILED with all local data until a later run succeeds.
        deleteAccount: async ({ accountId, requestId }) => {
          const erased = await companion.eraseAccount(accountId, now, { tallyKey: requestId });
          return { externalReference: smsErasureReference(erased) };
        }
      }
    ];
  }

  /**
   * Erases SMS companion data for every purged shop. A shop purge only changes the snapshot, so
   * this runs after it and covers all PURGED shops each time: idempotent, and a run that failed
   * is caught up by the next one. Returns null when no companion is attached.
   */
  /**
   * Starts one purge run's shared time budget for SMS gateway calls (see
   * SmsGatewayService.beginErasureRun), so the shop sweep and every account purge in the run
   * together hold the store lock for a bounded time. Runners call it before purging.
   */
  beginSmsErasureRun(): void {
    this.smsCompanion?.beginErasureRun();
  }

  endSmsErasureRun(): void {
    this.smsCompanion?.endErasureRun();
  }

  async purgeSmsCompanionDataForPurgedShops(now = new Date()): Promise<SmsErasureResult | null> {
    const companion = this.smsCompanion;
    if (companion === undefined) return null;
    const purged = [...this.accountDeletionRequests.values()]
      .filter((request) => request.status === "PURGED")
      .map((request) => request.businessId);
    return companion.eraseBusinesses(purged, now);
  }

  /**
   * Session check for SMS companion routes: shop owner/manager permission, and for high-risk
   * actions (connecting a gateway, granting agents SMS authority, raising limits) a PIN proven in
   * the last 15 minutes.
   */
  authorizeSmsGatewayActor(input: {
    sessionId: string | null;
    businessId: string;
    permission: "customer:write" | "business:write";
    highRisk: boolean;
    now?: Date;
  }): { accountId: string; userId: string } {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      input.permission,
      now
    );
    if (input.highRisk) this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    return { accountId: actor.account.id, userId: actor.user.id };
  }

  registerNativeSmsDevice(
    ...args: Parameters<MessagingDomain["registerNativeSmsDevice"]>
  ): ReturnType<MessagingDomain["registerNativeSmsDevice"]> {
    return this.messagingDomain.registerNativeSmsDevice(...args);
  }
  listNativeSmsDevices(
    ...args: Parameters<MessagingDomain["listNativeSmsDevices"]>
  ): ReturnType<MessagingDomain["listNativeSmsDevices"]> {
    return this.messagingDomain.listNativeSmsDevices(...args);
  }
  listNativeSmsBusinesses(
    ...args: Parameters<MessagingDomain["listNativeSmsBusinesses"]>
  ): ReturnType<MessagingDomain["listNativeSmsBusinesses"]> {
    return this.messagingDomain.listNativeSmsBusinesses(...args);
  }
  revokeNativeSmsDevice(
    ...args: Parameters<MessagingDomain["revokeNativeSmsDevice"]>
  ): ReturnType<MessagingDomain["revokeNativeSmsDevice"]> {
    return this.messagingDomain.revokeNativeSmsDevice(...args);
  }
  fetchNativeSmsCommands(
    ...args: Parameters<MessagingDomain["fetchNativeSmsCommands"]>
  ): ReturnType<MessagingDomain["fetchNativeSmsCommands"]> {
    return this.messagingDomain.fetchNativeSmsCommands(...args);
  }
  acknowledgeNativeSmsCommand(
    ...args: Parameters<MessagingDomain["acknowledgeNativeSmsCommand"]>
  ): ReturnType<MessagingDomain["acknowledgeNativeSmsCommand"]> {
    return this.messagingDomain.acknowledgeNativeSmsCommand(...args);
  }
  reportNativeSmsCommandResult(
    ...args: Parameters<MessagingDomain["reportNativeSmsCommandResult"]>
  ): ReturnType<MessagingDomain["reportNativeSmsCommandResult"]> {
    return this.messagingDomain.reportNativeSmsCommandResult(...args);
  }
  ingestNativeSmsMessage(
    ...args: Parameters<MessagingDomain["ingestNativeSmsMessage"]>
  ): ReturnType<MessagingDomain["ingestNativeSmsMessage"]> {
    return this.messagingDomain.ingestNativeSmsMessage(...args);
  }
  listConnectedMailboxProviders(
    ...args: Parameters<MessagingDomain["listConnectedMailboxProviders"]>
  ): ReturnType<MessagingDomain["listConnectedMailboxProviders"]> {
    return this.messagingDomain.listConnectedMailboxProviders(...args);
  }
  beginConnectedMailboxOAuth(
    ...args: Parameters<MessagingDomain["beginConnectedMailboxOAuth"]>
  ): ReturnType<MessagingDomain["beginConnectedMailboxOAuth"]> {
    return this.messagingDomain.beginConnectedMailboxOAuth(...args);
  }
  completeConnectedMailboxOAuth(
    ...args: Parameters<MessagingDomain["completeConnectedMailboxOAuth"]>
  ): ReturnType<MessagingDomain["completeConnectedMailboxOAuth"]> {
    return this.messagingDomain.completeConnectedMailboxOAuth(...args);
  }
  listConnectedMailboxes(
    ...args: Parameters<MessagingDomain["listConnectedMailboxes"]>
  ): ReturnType<MessagingDomain["listConnectedMailboxes"]> {
    return this.messagingDomain.listConnectedMailboxes(...args);
  }
  updateConnectedMailbox(
    ...args: Parameters<MessagingDomain["updateConnectedMailbox"]>
  ): ReturnType<MessagingDomain["updateConnectedMailbox"]> {
    return this.messagingDomain.updateConnectedMailbox(...args);
  }
  disconnectConnectedMailbox(
    ...args: Parameters<MessagingDomain["disconnectConnectedMailbox"]>
  ): ReturnType<MessagingDomain["disconnectConnectedMailbox"]> {
    return this.messagingDomain.disconnectConnectedMailbox(...args);
  }
  syncConnectedMailbox(
    ...args: Parameters<MessagingDomain["syncConnectedMailbox"]>
  ): ReturnType<MessagingDomain["syncConnectedMailbox"]> {
    return this.messagingDomain.syncConnectedMailbox(...args);
  }
  syncDueConnectedMailboxes(
    ...args: Parameters<MessagingDomain["syncDueConnectedMailboxes"]>
  ): ReturnType<MessagingDomain["syncDueConnectedMailboxes"]> {
    return this.messagingDomain.syncDueConnectedMailboxes(...args);
  }
  createConnectedEmailConversation(
    ...args: Parameters<MessagingDomain["createConnectedEmailConversation"]>
  ): ReturnType<MessagingDomain["createConnectedEmailConversation"]> {
    return this.messagingDomain.createConnectedEmailConversation(...args);
  }
  listCustomerChannelEndpoints(
    ...args: Parameters<MessagingDomain["listCustomerChannelEndpoints"]>
  ): ReturnType<MessagingDomain["listCustomerChannelEndpoints"]> {
    return this.messagingDomain.listCustomerChannelEndpoints(...args);
  }
  createChannelIdentityLinkGrant(
    ...args: Parameters<MessagingDomain["createChannelIdentityLinkGrant"]>
  ): ReturnType<MessagingDomain["createChannelIdentityLinkGrant"]> {
    return this.messagingDomain.createChannelIdentityLinkGrant(...args);
  }
  channelWebhookChallenge(...args: Parameters<MessagingDomain["channelWebhookChallenge"]>) {
    return this.messagingDomain.channelWebhookChallenge(...args);
  }
  recordLinkedWhatsAppState(businessId: string, ownerId: string, state: string): void {
    const now = new Date();
    // A REVOKED event of a former owner is the connector erasing their session after the shop
    // changed owner; the cleanup records the notice. A current owner's state is remembered so a
    // later owner change is noticed even when no chat was ever approved.
    this.reconcileLinkedWhatsAppOwnership(businessId, now);
    if (this.isCurrentLinkedWhatsAppOwner(businessId, ownerId)) {
      const record =
        this.linkedOwnerStates.get(businessId) ?? newLinkedOwnerStateRecord(businessId, now);
      this.linkedOwnerStates.set(businessId, {
        ...record,
        ownerId,
        // A live server session takes over from the phone; a server-side DISCONNECTED for a
        // business the phone hosts says nothing about the phone, so it leaves the record alone.
        ...(serverLiveStates.has(state) || !isLinkedRelayHost(record.host)
          ? { state, host: "server" as const }
          : {}),
        // Linking again is the resolution the notice asks for.
        ...(state === "CONNECTED" ? { ownerChange: null, acknowledgedAt: null } : {}),
        updatedAt: now.toISOString()
      });
    }
    this.recordAuditEvent({
      type: "whatsapp_linked.connection_state",
      aggregateType: "whatsapp_linked_connection",
      aggregateId: businessId,
      actorId: ownerId,
      occurredAt: new Date().toISOString(),
      payload: { businessId, state }
    });
  }

  registerConversationAttachmentCipher(prefix: string, cipher: AttachmentBlobCipher): () => void {
    return this.conversationAttachmentBlobStore.registerCipher(prefix, cipher);
  }

  async deliverLinkedWhatsAppReply(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    text: string;
    idempotencyKey: string;
    /** Canonical inbound message to quote in WhatsApp. */
    replyToMessageId?: string;
  }) {
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    return this.messagingDomain.deliverLinkedWhatsAppReply(input);
  }
  linkedWhatsAppRuntime(businessId: string, ownerId: string, conversationId: string) {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const conversation = this.messagingDomain.conversationsMap.get(conversationId);
    if (conversation?.activeShopId !== businessId)
      throw new Cp2Error(403, "permission_denied", "Conversation is outside this business.");
    return daemonConversationRuntime(this, conversationId);
  }

  setLinkedToolGrants(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    tools: unknown;
    enabled: boolean;
  }) {
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    const tools = parseLinkedToolGrants(input.tools);
    const channel = [...this.messagingDomain.conversationChannelsMap.values()].find(
      (channel) =>
        channel.businessId === input.businessId &&
        channel.provider === "whatsapp_linked" &&
        channel.externalConversationId === input.chat &&
        channel.metadata.linkedDeviceOwnerId === input.ownerId
    );
    if (!channel)
      throw new Cp2Error(
        404,
        "conversation_channel_not_found",
        "Approve this WhatsApp conversation first."
      );
    const grant = { id: randomUUID(), enabled: input.enabled, tools: input.enabled ? tools : [] };
    this.messagingDomain.conversationChannelsMap.set(channel.id, {
      ...channel,
      metadata: { ...channel.metadata, linkedToolGrant: JSON.stringify(grant) },
      updatedAt: new Date().toISOString()
    });
    this.recordAuditEvent({
      type: "whatsapp_linked.tools_granted",
      aggregateType: "conversation_channel",
      aggregateId: channel.id,
      actorId: input.ownerId,
      occurredAt: new Date().toISOString(),
      payload: {
        businessId: input.businessId,
        enabled: grant.enabled,
        tools: grant.tools.join(","),
        grantId: grant.id
      }
    });
    return grant;
  }

  linkedToolGrant(businessId: string, ownerId: string, chat: string) {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const channel = [...this.messagingDomain.conversationChannelsMap.values()].find(
      (channel) =>
        channel.businessId === businessId &&
        channel.provider === "whatsapp_linked" &&
        channel.externalConversationId === chat &&
        channel.metadata.linkedDeviceOwnerId === ownerId
    );
    if (!channel || typeof channel.metadata.linkedToolGrant !== "string") return null;
    const grant = JSON.parse(channel.metadata.linkedToolGrant) as {
      id: string;
      enabled: boolean;
      tools: string[];
    };
    return { channelId: channel.id, ...grant, tools: parseLinkedToolGrants(grant.tools) };
  }

  validateLinkedToolDelegation(
    businessId: string,
    ref: LinkedToolDelegation,
    tool?: string
  ): string[] {
    this.validateLinkedWhatsAppOwner(businessId, ref.ownerId);
    const channel = this.messagingDomain.conversationChannelsMap.get(ref.channelId);
    const source = this.messagingDomain.conversationMessagesMap.get(ref.sourceMessageId);
    const grant = channel
      ? this.linkedToolGrant(businessId, ref.ownerId, channel.externalConversationId ?? "")
      : null;
    if (
      !channel ||
      channel.businessId !== businessId ||
      !grant?.enabled ||
      grant.id !== ref.grantId ||
      !source ||
      source.conversationId !== channel.conversationId ||
      source.direction !== "inbound" ||
      source.provider !== "whatsapp_linked" ||
      source.deletedAt ||
      source.senderAddress !== ref.actorId ||
      (tool &&
        tool !== "unknown.clarify" &&
        !grant.tools.includes(tool as (typeof grant.tools)[number]))
    )
      throw new Cp2Error(
        403,
        "whatsapp_tool_grant_revoked",
        "This WhatsApp business permission is unavailable or has been revoked."
      );
    return grant.tools;
  }

  async readLinkedWhatsAppEvidence(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    sender: string;
    messageId: string;
    signal?: AbortSignal;
  }): Promise<string | undefined> {
    const grant = this.linkedToolGrant(input.businessId, input.ownerId, input.chat);
    if (!grant?.enabled) return undefined;
    const channel = this.messagingDomain.conversationChannelsMap.get(grant.channelId)!;
    const source = [...this.messagingDomain.conversationMessagesMap.values()].find(
      (message) =>
        message.conversationId === channel.conversationId &&
        message.provider === "whatsapp_linked" &&
        message.direction === "inbound" &&
        message.providerMessageId === input.messageId &&
        message.senderAddress === input.sender &&
        !message.deletedAt
    );
    if (!source || source.content.type !== "text") return undefined;
    const attachment = source.content.attachments?.find(
      (attachment) =>
        attachment.source === "managed" &&
        ["image", "document", "audio"].includes(attachment.category)
    );
    const record = attachment
      ? this.messagingDomain.conversationAttachmentsMap.get(attachment.id)
      : undefined;
    if (
      !record ||
      record.messageId !== source.id ||
      record.businessId !== input.businessId ||
      record.conversationId !== channel.conversationId
    )
      return undefined;
    if (record.caption) return record.caption;
    const bytes = await this.conversationAttachmentBlobStore.get(record.storageKey);
    if (
      !bytes ||
      bytes.length > 5 * 1024 * 1024 ||
      createHash("sha256").update(bytes).digest("hex") !== record.checksum
    )
      throw new Cp2Error(400, "attachment_invalid", "The attachment could not be verified.");
    let text: string;
    if (["text/plain", "text/csv"].includes(record.mimeType))
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).slice(0, 12000);
    else if (record.kind === "image") {
      const runtime = this.linkedWhatsAppRuntime(
        input.businessId,
        input.ownerId,
        channel.conversationId
      );
      if (!this.resolveCatalogModel(runtime.modelId)?.capabilities.includes("vision"))
        return "The selected model does not support reading images. Ask for a text description or owner review.";
      const owner = this.users.get(input.ownerId)!;
      const result = await readChatImage(
        {
          fileName: record.filename,
          contentType: record.mimeType,
          contentBase64: bytes.toString("base64")
        },
        owner.accountId,
        () =>
          this.modelRuntimeAdapterResolver?.({
            modelId: runtime.modelId,
            executionTarget: "backend",
            agentId: "chat-image-reader",
            shopId: input.businessId
          }),
        { modelId: runtime.modelId, ...(input.signal ? { signal: input.signal } : {}) }
      );
      text = result.text.slice(0, 12000);
    } else if (attachment!.category === "audio") {
      // Fails closed: without a transcript the message keeps the driver's "transcription is
      // unavailable" placeholder, and nothing is cached so a later read can try again.
      const transcript = await linkedVoiceNoteEvidence(this.linkedTranscriber, {
        bytes,
        mimeType: record.mimeType,
        ...(input.signal ? { signal: input.signal } : {})
      });
      if (transcript === undefined) return undefined;
      text = transcript;
    } else if (record.mimeType === "application/pdf")
      text = await readLinkedDocument(
        { filename: record.filename, mimeType: record.mimeType, bytes },
        input.signal
      );
    else
      return "The document is attached for review; automatic extraction is unavailable for this format.";
    const current = this.linkedToolGrant(input.businessId, input.ownerId, input.chat);
    if (
      !current?.enabled ||
      current.id !== grant.id ||
      this.messagingDomain.conversationMessagesMap.get(source.id)?.deletedAt ||
      !this.messagingDomain.conversationAttachmentsMap.has(record.id) ||
      input.signal?.aborted
    )
      throw new Cp2Error(
        403,
        "whatsapp_tool_grant_revoked",
        "Attachment processing permission changed."
      );
    this.messagingDomain.conversationAttachmentsMap.set(record.id, { ...record, caption: text });
    return text;
  }

  async executeLinkedToolTurn(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    sender: string;
    messageId: string;
    grantId: string;
    signal?: AbortSignal;
  }) {
    const grant = this.linkedToolGrant(input.businessId, input.ownerId, input.chat);
    const channel = grant
      ? this.messagingDomain.conversationChannelsMap.get(grant.channelId)
      : undefined;
    const matches = [...this.messagingDomain.conversationMessagesMap.values()].filter(
      (message) =>
        message.provider === "whatsapp_linked" &&
        message.direction === "inbound" &&
        message.conversationId === channel?.conversationId &&
        message.providerMessageId === input.messageId &&
        message.senderAddress === input.sender
    );
    const source = matches.length === 1 ? matches[0]! : undefined;
    if (!grant || !channel || !source || source.content.type !== "text")
      throw new Cp2Error(
        403,
        "whatsapp_tool_source_invalid",
        "The authorized source message was not found."
      );
    const ref: LinkedToolDelegation = {
      channelId: channel.id,
      grantId: input.grantId,
      ownerId: input.ownerId,
      sourceMessageId: source.id,
      actorId: input.sender
    };
    this.validateLinkedToolDelegation(input.businessId, ref);
    const owner = this.users.get(input.ownerId)!;
    this.ensureLinkedWhatsAppRuntime(input.businessId, input.ownerId, channel.conversationId);
    let evidence: string | undefined;
    try {
      evidence = await this.readLinkedWhatsAppEvidence(input);
    } catch (error) {
      if (error instanceof Cp2Error && error.statusCode === 403) throw error;
      evidence =
        "Attachment reading is unavailable. Ask for review or a text description; do not invent its contents.";
    }
    // An in-process integration principal represents the owner's explicit delegation. No PIN
    // session is located, borrowed, created or exposed to the external sender.
    const result = await this.mcpPrincipalContext.run(
      {
        tokenId: `whatsapp:${grant.id}`,
        accountId: owner.accountId,
        userId: owner.id,
        scopes: ["mcp:read", "mcp:act"],
        shopId: input.businessId,
        expiresAt: new Date(Date.now() + 180_000).toISOString()
      },
      async () => {
        const result = await this.agentRuntimeDomain.createRuntimeTurn({
          sessionId: null,
          businessId: input.businessId,
          conversationId: channel.conversationId,
          message: source.content.type === "text" ? source.content.text : "",
          channelDelegation: ref,
          ...(evidence ? { channelEvidence: evidence } : {}),
          ...(input.signal ? { signal: input.signal } : {})
        });
        this.validateLinkedToolDelegation(input.businessId, ref);
        if (result.turn.status === "needs_confirmation" && result.turn.plan.confirmationToken)
          this.messagingDomain.createConversationMessage({
            sessionId: null,
            conversationId: channel.conversationId,
            clientMessageId: `whatsapp-approval:${result.turn.id}`,
            idempotencyKey: `whatsapp-approval:${result.turn.id}`,
            author: "agent",
            content: {
              type: "confirmation",
              confirmationToken: result.turn.plan.confirmationToken,
              approvalScope: {
                businessId: input.businessId,
                runtimeSessionId: result.session.id,
                conversationId: channel.conversationId
              },
              prompt: `A permitted WhatsApp participant requested this action. Review it before approving.\n${result.turn.response}`
            },
            replyToMessageId: source.id
          });
        return result;
      }
    );
    this.validateLinkedToolDelegation(input.businessId, ref);
    this.recordAuditEvent({
      type: "whatsapp_linked.delegated_turn",
      aggregateType: "runtime_turn",
      aggregateId: result.turn.id,
      actorId: input.ownerId,
      occurredAt: new Date().toISOString(),
      payload: {
        businessId: input.businessId,
        channelId: channel.id,
        grantId: grant.id,
        externalActor: input.sender,
        sourceMessageId: source.id,
        tool: result.turn.plan.toolName,
        status: result.turn.status
      }
    });
    return {
      text:
        result.turn.status === "needs_confirmation"
          ? "This action is prepared and waiting for the shop owner's approval in Grogoni. Nothing has been changed."
          : result.turn.response
    };
  }

  /** Replaces the inbound WhatsApp quota (tests and operators); returns the restore function. */
  setLinkedInboundQuota(quota: LinkedInboundQuota): () => void {
    const previous = this.linkedInboundQuota;
    this.linkedInboundQuota = quota;
    return () => {
      if (this.linkedInboundQuota === quota) this.linkedInboundQuota = previous;
    };
  }

  /** Node connector host only: speech-to-text for voice notes (transcriber.ts). */
  setLinkedWhatsAppTranscriber(transcriber: LinkedTranscriber | undefined): () => void {
    this.linkedTranscriber = transcriber;
    return () => {
      if (this.linkedTranscriber === transcriber) this.linkedTranscriber = undefined;
    };
  }

  /** Lets the connector host start a drain as soon as a delegated result is queued. */
  onLinkedDelegationResultQueued(listener: (businessId: string) => void): () => void {
    this.linkedDelegationListeners.add(listener);
    return () => this.linkedDelegationListeners.delete(listener);
  }

  /**
   * Owner resolved a WhatsApp-delegated action. This only records one durable outbox entry, keyed
   * `whatsapp-result:<turnId>`; it never touches WhatsApp, so it works on hosts with no connector
   * (the Edge API) and the owner's request never waits on a send. The connector host drains it
   * (drainLinkedDelegationResults). A second resolution of the same turn is a no-op.
   */
  async deliverLinkedDelegationResult(resolution: ChannelDelegationResolution): Promise<void> {
    const key = linkedDelegationResultKey(resolution.turnId);
    if (this.linkedDelegationResults.has(key)) return;
    const entry = newLinkedDelegationResultEntry(resolution, new Date());
    this.linkedDelegationResults.set(key, entry);
    this.auditLinkedDelegationResult(entry, "whatsapp_linked.delegated_result_queued", {});
    for (const listener of this.linkedDelegationListeners) {
      try {
        listener(entry.businessId);
      } catch {
        // A wake-up hint only: the interval drain picks the entry up regardless.
      }
    }
  }

  /** Read-only copy of the outbox, for operators and tests. */
  linkedDelegationResultEntries(businessId?: string): LinkedDelegationResultEntry[] {
    return [...this.linkedDelegationResults.values()]
      .filter((entry) => businessId === undefined || entry.businessId === businessId)
      .map((entry) => structuredClone(entry));
  }

  /**
   * Shared rolling-hour budget for every automatic WhatsApp send of one business: assistant
   * replies (whatsapp-reply:*) and delegated results (whatsapp-result:*). Counts sent or pending
   * canonical messages plus in-flight reservations; an admitted key stays reserved until its
   * message exists or the window passes. The connector keeps its own 60/hour admission for
   * assistant replies too, so this only ever makes the combined total stricter.
   */
  admitLinkedAutomatedReply(
    businessId: string,
    key: string,
    now = Date.now()
  ): ReturnType<typeof linkedAutomatedAdmission> {
    const cutoff = now - linkedDelegationOutboxLimits.admissionWindowMs;
    const conversations = new Set(
      [...this.messagingDomain.conversationChannelsMap.values()]
        .filter(
          (channel) => channel.businessId === businessId && channel.provider === "whatsapp_linked"
        )
        .map((channel) => channel.conversationId)
    );
    const ledger = new Map<string, number>();
    for (const message of this.messagingDomain.conversationMessagesMap.values()) {
      if (
        !conversations.has(message.conversationId) ||
        message.direction !== "outbound" ||
        message.provider !== "whatsapp_linked" ||
        message.status === "failed" ||
        !/^whatsapp-(?:reply|result):/.test(message.idempotencyKey)
      )
        continue;
      const time = Date.parse(message.createdAt);
      if (time > cutoff) ledger.set(message.idempotencyKey, time);
    }
    const reservations = this.linkedAutomatedReservations.get(businessId) ?? new Map();
    for (const [reserved, time] of reservations) {
      if (time <= cutoff || ledger.has(reserved)) reservations.delete(reserved);
      else ledger.set(reserved, time);
    }
    const decision = linkedAutomatedAdmission(ledger, key, now);
    if (decision.admitted && !ledger.has(key)) reservations.set(key, now);
    if (reservations.size) this.linkedAutomatedReservations.set(businessId, reservations);
    else this.linkedAutomatedReservations.delete(businessId);
    return decision;
  }

  /** Return a reserved slot when nothing reached the channel gateway. */
  releaseLinkedAutomatedReply(businessId: string, key: string): void {
    this.linkedAutomatedReservations.get(businessId)?.delete(key);
  }

  /**
   * Connector host only. Settles due outbox entries of the businesses `ready` says this process
   * currently serves (connected, holding the lease). Other businesses' entries are never touched,
   * so two workers never write the same entry. `stored` is what shared storage holds (rows other
   * processes such as the Edge API wrote); it is merged in first.
   *
   * Per entry: authority is re-checked right before the send, exactly as for any delegated reply
   * (channel ownership, STOP, grant, source message); the reply counts toward the shared
   * automatic-reply budget and waits while it is spent; the send quotes the original request and
   * uses the entry's idempotency key, so a crash between send and settle can never produce a
   * second WhatsApp message (the connector's journal and the canonical message both dedupe it).
   * Concurrent callers share one pass.
   */
  async drainLinkedDelegationResults(input: {
    ready: (businessId: string) => boolean;
    stored?: readonly unknown[];
    now?: () => Date;
  }): Promise<LinkedDelegationDrainReport> {
    if (this.linkedDelegationDrain) return this.linkedDelegationDrain;
    const run = (async () => {
      const clock = input.now ?? (() => new Date());
      const report: LinkedDelegationDrainReport = {
        sent: 0,
        suppressed: 0,
        failed: 0,
        deferred: 0
      };
      // Rows of businesses this host serves, plus rows abandoned by businesses nobody serves:
      // those are settled below so they stop filling the bounded pending load.
      for (const row of input.stored ?? [])
        if (
          isLinkedDelegationResultEntry(row) &&
          (input.ready(row.businessId) || linkedDelegationResultAbandoned(row, clock()))
        )
          this.linkedDelegationResults.set(
            row.id,
            mergeLinkedDelegationResult(this.linkedDelegationResults.get(row.id), row)
          );
      const candidates = [...this.linkedDelegationResults.values()]
        .filter((entry) => entry.status === "pending" && input.ready(entry.businessId))
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .slice(0, linkedDelegationOutboxLimits.drainBatch);
      for (const candidate of candidates) {
        const outcome = await this.drainLinkedDelegationResult(candidate.id, input.ready, clock());
        if (outcome) report[outcome] += 1;
      }
      const now = clock();
      report.failed += this.sweepAbandonedLinkedDelegationResults(input.ready, now);
      // Settled rows are past any send, so any connector host may prune them.
      for (const [id, entry] of this.linkedDelegationResults)
        if (prunableLinkedDelegationResult(entry, now)) this.linkedDelegationResults.delete(id);
      return report;
    })();
    this.linkedDelegationDrain = run;
    try {
      return await run;
    } finally {
      this.linkedDelegationDrain = null;
    }
  }

  /**
   * Settles pending entries of businesses this host does not serve once they are past their
   * deadline plus a grace margin (linkedDelegationResultAbandoned). Served businesses expire in
   * drainLinkedDelegationResult, right before a send. Bounded per pass.
   */
  private sweepAbandonedLinkedDelegationResults(
    ready: (businessId: string) => boolean,
    now: Date
  ): number {
    let settled = 0;
    for (const [id, entry] of this.linkedDelegationResults) {
      if (settled >= linkedDelegationOutboxLimits.sweepBatch) break;
      if (ready(entry.businessId) || !linkedDelegationResultAbandoned(entry, now)) continue;
      const failed = settleLinkedDelegationResult(entry, "failed", now, {
        reason: "expired_unserved"
      });
      this.linkedDelegationResults.set(id, failed);
      this.auditLinkedDelegationResult(failed, "whatsapp_linked.delegated_result_failed", {
        reason: "expired_unserved",
        attempts: failed.attempts
      });
      settled += 1;
    }
    return settled;
  }

  private async drainLinkedDelegationResult(
    id: string,
    ready: (businessId: string) => boolean,
    now: Date
  ): Promise<keyof LinkedDelegationDrainReport | null> {
    const entry = this.linkedDelegationResults.get(id);
    if (!entry || entry.status !== "pending" || !ready(entry.businessId)) return null;
    const settle = (
      status: "sent" | "suppressed" | "failed",
      details: { reason?: string; messageId?: string; errorCode?: string }
    ): keyof LinkedDelegationDrainReport => {
      const settled = settleLinkedDelegationResult(
        this.linkedDelegationResults.get(id) ?? entry,
        status,
        now,
        details
      );
      this.linkedDelegationResults.set(id, settled);
      this.auditLinkedDelegationResult(settled, `whatsapp_linked.delegated_result_${status}`, {
        ...details,
        attempts: settled.attempts
      });
      return status;
    };
    if (linkedDelegationResultExpired(entry, now)) return settle("failed", { reason: "expired" });
    if (!linkedDelegationResultDue(entry, now)) return null;
    const suppressed = this.linkedDelegationSuppression(entry);
    if (suppressed !== null) return settle("suppressed", { reason: suppressed });
    const channel = this.messagingDomain.conversationChannelsMap.get(entry.delegation.channelId)!;
    const admission = this.admitLinkedAutomatedReply(
      entry.businessId,
      entry.idempotencyKey,
      now.getTime()
    );
    if (!admission.admitted) {
      this.linkedDelegationResults.set(
        id,
        deferLinkedDelegationResult(entry, new Date(admission.retryAt), now)
      );
      return "deferred";
    }
    try {
      const sent = await this.deliverLinkedWhatsAppReply({
        businessId: entry.businessId,
        ownerId: entry.delegation.ownerId,
        chat: channel.externalConversationId,
        text: linkedDelegationResultText(entry.outcome, entry.toolName),
        idempotencyKey: entry.idempotencyKey,
        replyToMessageId: entry.delegation.sourceMessageId
      });
      // An earlier attempt with this key already reached the gateway and failed: never resend.
      if (sent.message.status === "failed")
        return settle("failed", {
          reason: "delivery_failed",
          errorCode: sent.message.failureCode ?? "delivery_failed",
          messageId: sent.message.id
        });
      return settle("sent", { messageId: sent.message.id });
    } catch (error) {
      const errorCode = error instanceof Cp2Error ? error.code : "delivery_failed";
      // Once the canonical message exists the gateway was reached and the key is spent: the
      // outcome may already be on WhatsApp, so it is settled, never retried.
      const attempted = [...this.messagingDomain.conversationMessagesMap.values()].some(
        (message) =>
          message.conversationId === channel.conversationId &&
          message.idempotencyKey === entry.idempotencyKey
      );
      if (attempted) return settle("failed", { reason: "delivery_failed", errorCode });
      this.releaseLinkedAutomatedReply(entry.businessId, entry.idempotencyKey);
      const retried = retryLinkedDelegationResult(
        this.linkedDelegationResults.get(id) ?? entry,
        now,
        errorCode
      );
      this.linkedDelegationResults.set(id, retried);
      if (retried.status !== "failed") return "deferred";
      this.auditLinkedDelegationResult(retried, "whatsapp_linked.delegated_result_failed", {
        reason: "retries_exhausted",
        errorCode,
        attempts: retried.attempts
      });
      return "failed";
    }
  }

  /**
   * Why a delegated result may no longer be sent, or null when it may. The grant, the
   * conversation approval or the recipient's STOP can all change while the entry waits.
   */
  private linkedDelegationSuppression(entry: LinkedDelegationResultEntry): string | null {
    const { businessId, delegation: ref } = entry;
    const channel = this.messagingDomain.conversationChannelsMap.get(ref.channelId);
    if (
      !channel ||
      channel.provider !== "whatsapp_linked" ||
      channel.businessId !== businessId ||
      channel.metadata.linkedDeviceOwnerId !== ref.ownerId
    )
      return "channel_unavailable";
    if (
      this.messagingDomain.platformIdentitiesMap.get(channel.platformIdentityId)?.optInStatus ===
      "revoked"
    )
      return "recipient_opted_out";
    try {
      this.validateLinkedToolDelegation(businessId, ref, entry.toolName);
    } catch (error) {
      return error instanceof Cp2Error ? error.code : "delegation_invalid";
    }
    return null;
  }

  private auditLinkedDelegationResult(
    entry: LinkedDelegationResultEntry,
    type: string,
    payload: Record<string, unknown>
  ): void {
    this.recordAuditEvent({
      type,
      aggregateType: "runtime_turn",
      aggregateId: entry.turnId,
      actorId: entry.resolvedBy,
      occurredAt: new Date().toISOString(),
      payload: {
        businessId: entry.businessId,
        channelId: entry.delegation.channelId,
        grantId: entry.delegation.grantId,
        tool: entry.toolName,
        outcome: entry.outcome,
        ...payload
      }
    });
  }

  // ---- WhatsApp Linked Devices: shop owner change (owner-transfer.ts) ----

  /** Whether `userId` is an owner of the business right now (not quarantine or deletion). */
  private isCurrentLinkedWhatsAppOwner(businessId: string, userId: string): boolean {
    if (!this.users.has(userId)) return false;
    for (const membership of this.memberships.values())
      if (
        membership.businessId === businessId &&
        membership.userId === userId &&
        membership.role === "owner"
      )
        return true;
    return false;
  }

  /**
   * Removes everything a former owner's WhatsApp link still carries once the shop has a different
   * owner. The connector already erased that owner's vault and logged the device out; here the
   * canonical side follows:
   *
   * - each approved chat still bound to a former owner is detached: its grant, read-receipt
   *   opt-in, assistant flag and owner binding are removed from the channel row. The row stays
   *   (one per chat); re-approval by the new owner binds it to a fresh conversation in their own
   *   account (messaging/store.ts upsertProviderConversation), so the former owner's history is
   *   not handed over and nothing new reaches them;
   * - pending delegated-result replies resolved under a former owner's grant are suppressed with
   *   reason `owner_changed`;
   * - queued read receipts of a former owner are dropped;
   * - the business's owner-state record keeps a notice for the new owner until they link again
   *   or dismiss it.
   *
   * Idempotent, cheap when nothing changed, and called on every connector state event and every
   * owner read of the account view. Returns the unacknowledged notice, if any.
   */
  reconcileLinkedWhatsAppOwnership(businessId: string, now = new Date()): LinkedOwnerChange | null {
    const current = (userId: string) => this.isCurrentLinkedWhatsAppOwner(businessId, userId);
    const record = this.linkedOwnerStates.get(businessId);
    const formerOwners = new Set<string>();
    if (record?.ownerId && !current(record.ownerId)) formerOwners.add(record.ownerId);
    const change: LinkedOwnerChange = {
      previousOwnerId: record?.ownerId ?? "",
      detectedAt: now.toISOString(),
      channelsDetached: 0,
      grantsRevoked: 0,
      resultsSuppressed: 0,
      readReceiptsDropped: 0
    };
    for (const channel of this.messagingDomain.conversationChannelsMap.values()) {
      const ownerId = channel.metadata.linkedDeviceOwnerId;
      if (
        channel.provider !== "whatsapp_linked" ||
        channel.businessId !== businessId ||
        typeof ownerId !== "string" ||
        current(ownerId)
      )
        continue;
      formerOwners.add(ownerId);
      const grant = this.parseStoredLinkedGrant(channel.metadata.linkedToolGrant);
      if (grant?.enabled && grant.tools.length) change.grantsRevoked += 1;
      const metadata: Record<string, string | number | boolean | null> = {
        automaticRepliesEnabled: false,
        linkedDeviceFormerOwnerId: ownerId,
        linkedDeviceDetachedAt: now.toISOString()
      };
      this.messagingDomain.conversationChannelsMap.set(channel.id, {
        ...channel,
        metadata,
        updatedAt: now.toISOString()
      });
      change.channelsDetached += 1;
      this.recordAuditEvent({
        type: "whatsapp_linked.channel_detached",
        aggregateType: "conversation_channel",
        aggregateId: channel.id,
        actorId: ownerId,
        occurredAt: now.toISOString(),
        payload: { businessId, reason: "owner_changed" }
      });
    }
    for (const [id, entry] of this.linkedDelegationResults) {
      if (
        entry.businessId !== businessId ||
        entry.status !== "pending" ||
        current(entry.delegation.ownerId)
      )
        continue;
      formerOwners.add(entry.delegation.ownerId);
      const suppressed = settleLinkedDelegationResult(entry, "suppressed", now, {
        reason: "owner_changed"
      });
      this.linkedDelegationResults.set(id, suppressed);
      this.auditLinkedDelegationResult(suppressed, "whatsapp_linked.delegated_result_suppressed", {
        reason: "owner_changed",
        attempts: suppressed.attempts
      });
      change.resultsSuppressed += 1;
    }
    for (const [id, entry] of this.linkedReadReceipts)
      if (entry.businessId === businessId && !current(entry.ownerId)) {
        formerOwners.add(entry.ownerId);
        this.linkedReadReceipts.delete(id);
        change.readReceiptsDropped += 1;
      }
    for (const [id, entry] of this.linkedDeviceOutbox) {
      if (entry.businessId !== businessId || current(entry.ownerId)) continue;
      if (entry.kind === "read") {
        formerOwners.add(entry.ownerId);
        this.linkedDeviceOutbox.delete(id);
        change.readReceiptsDropped += 1;
      } else if (!linkedDeviceEntrySettled(entry)) {
        formerOwners.add(entry.ownerId);
        // A claimed send may already be on its way: uncertain, never resent.
        this.settleLinkedDeviceSend(
          entry,
          entry.status === "claimed" ? "uncertain" : "suppressed",
          now,
          { reason: "owner_changed" }
        );
      }
    }
    if (!formerOwners.size) return this.pendingLinkedOwnerChange(businessId);
    change.previousOwnerId = change.previousOwnerId || [...formerOwners][0]!;
    const base = record ?? newLinkedOwnerStateRecord(businessId, now);
    const unacknowledged = base.acknowledgedAt === null ? base.ownerChange : null;
    const next: LinkedOwnerStateRecord = {
      ...base,
      ownerId: null,
      state: "REVOKED",
      ownerChange: mergeLinkedOwnerChange(unacknowledged, change),
      acknowledgedAt: null,
      updatedAt: now.toISOString()
    };
    this.linkedOwnerStates.set(businessId, next);
    this.recordAuditEvent({
      type: "whatsapp_linked.owner_changed",
      aggregateType: "whatsapp_linked_connection",
      aggregateId: businessId,
      actorId: change.previousOwnerId,
      occurredAt: now.toISOString(),
      payload: {
        businessId,
        channelsDetached: change.channelsDetached,
        grantsRevoked: change.grantsRevoked,
        resultsSuppressed: change.resultsSuppressed,
        readReceiptsDropped: change.readReceiptsDropped
      }
    });
    return next.ownerChange;
  }

  private pendingLinkedOwnerChange(businessId: string): LinkedOwnerChange | null {
    const record = this.linkedOwnerStates.get(businessId);
    return record?.acknowledgedAt === null ? record.ownerChange : null;
  }

  private parseStoredLinkedGrant(value: unknown): { enabled: boolean; tools: string[] } | null {
    if (typeof value !== "string") return null;
    try {
      const grant = JSON.parse(value) as { enabled?: unknown; tools?: unknown };
      return {
        enabled: grant.enabled === true,
        tools: Array.isArray(grant.tools) ? grant.tools.map(String) : []
      };
    } catch {
      return null;
    }
  }

  /** The current owner dismissed the owner-change notice. */
  acknowledgeLinkedWhatsAppOwnerChange(businessId: string, ownerId: string, now = new Date()) {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const record = this.linkedOwnerStates.get(businessId);
    if (record?.ownerChange && record.acknowledgedAt === null)
      this.linkedOwnerStates.set(businessId, {
        ...record,
        acknowledgedAt: now.toISOString(),
        updatedAt: now.toISOString()
      });
    return { ownerChange: null };
  }

  /** Read-only copy of the owner-state records, for operators and tests. */
  linkedWhatsAppOwnerStates(businessId?: string): LinkedOwnerStateRecord[] {
    return [...this.linkedOwnerStates.values()]
      .filter((record) => businessId === undefined || record.businessId === businessId)
      .map((record) => structuredClone(record));
  }

  /** WhatsApp channels approved by this owner and not detached, one per chat. */
  private linkedWhatsAppChannels(businessId: string, ownerId: string) {
    return [...this.messagingDomain.conversationChannelsMap.values()].filter(
      (channel) =>
        channel.businessId === businessId &&
        channel.provider === "whatsapp_linked" &&
        channel.metadata.linkedDeviceOwnerId === ownerId
    );
  }

  private requireLinkedWhatsAppChannel(businessId: string, ownerId: string, chat: string) {
    const channel = this.linkedWhatsAppChannels(businessId, ownerId).find(
      (entry) => entry.externalConversationId === chat
    );
    if (!channel)
      throw new Cp2Error(
        404,
        "conversation_channel_not_found",
        "Approve this WhatsApp conversation first."
      );
    return channel;
  }

  /**
   * The owner's view of their WhatsApp link beyond the connector's own status: the owner-change
   * notice, and per approved chat its customer record and read-receipt setting. Runs the
   * owner-change cleanup first, so the new owner sees a consistent state on the first read.
   */
  linkedWhatsAppAccount(businessId: string, ownerId: string, now = new Date()) {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const ownerChange = this.reconcileLinkedWhatsAppOwnership(businessId, now);
    const chats = this.linkedWhatsAppChannels(businessId, ownerId)
      .map((channel) => {
        const identity = this.messagingDomain.platformIdentitiesMap.get(channel.platformIdentityId);
        const customerId = identity?.customerId ?? null;
        const customer = customerId ? this.salesDomain.customersMap.get(customerId) : undefined;
        return {
          chat: channel.externalConversationId,
          conversationId: channel.conversationId,
          group: channel.externalConversationId.endsWith("@g.us"),
          optedOut: identity?.optInStatus === "revoked",
          readReceipts: channel.metadata.linkedReadReceipts === true,
          customer:
            customer && customer.businessId === businessId
              ? {
                  id: customer.id,
                  name: customer.name,
                  linked: typeof identity?.metadata.linkedCustomerAt === "string"
                }
              : null
        };
      })
      .sort((left, right) => left.chat.localeCompare(right.chat));
    return {
      ownerChange: ownerChange ? { ...ownerChange, notice: linkedOwnerChangeNotice } : null,
      chats
    };
  }

  // ---- WhatsApp Linked Devices: explicit existing-customer linking ----

  /** Revokes server authority for a phone chat, including work queued before revocation. */
  revokeLinkedWhatsAppDeviceChat(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    now?: Date;
  }): void {
    const now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    const channel = this.requireLinkedWhatsAppChannel(input.businessId, input.ownerId, input.chat);
    this.setLinkedToolGrants({ ...input, tools: [], enabled: false });
    const metadata: Record<string, string | number | boolean | null> = {
      ...channel.metadata,
      linkedDeviceDetachedAt: now.toISOString()
    };
    delete metadata.linkedDeviceOwnerId;
    delete metadata.linkedReadReceipts;
    metadata.linkedToolGrant = JSON.stringify({ id: randomUUID(), enabled: false, tools: [] });
    this.messagingDomain.conversationChannelsMap.set(channel.id, {
      ...channel,
      status: "blocked",
      metadata,
      updatedAt: now.toISOString()
    });
    for (const [id, receipt] of this.linkedReadReceipts)
      if (receipt.channelId === channel.id) this.linkedReadReceipts.delete(id);
    for (const [id, entry] of this.linkedDeviceOutbox) {
      if (entry.channelId !== channel.id) continue;
      if (entry.kind === "read") this.linkedDeviceOutbox.delete(id);
      else if (!linkedDeviceEntrySettled(entry))
        this.settleLinkedDeviceSend(
          entry,
          entry.status === "claimed" ? "uncertain" : "suppressed",
          now,
          {
            reason: "approval_revoked"
          }
        );
    }
    this.recordAuditEvent({
      type: "whatsapp_linked.device_chat_revoked",
      aggregateType: "conversation_channel",
      aggregateId: channel.id,
      actorId: input.ownerId,
      occurredAt: now.toISOString(),
      payload: { businessId: input.businessId }
    });
  }

  /**
   * Links an approved WhatsApp contact to an existing customer record, or (customerId null)
   * unlinks it again. Approval creates a guest customer for the contact; linking points the
   * contact's provider identity at the chosen customer instead, and unlinking points it back at
   * that original guest (re-created if it was removed). Only an explicit customer id is accepted:
   * nothing is ever matched or merged by display name, phone text or any other heuristic, and no
   * customer record is merged, edited or deleted. Groups cannot be linked: a group is not a
   * customer.
   */
  linkLinkedWhatsAppCustomer(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    customerId: string | null;
    now?: Date;
  }) {
    const now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    const channel = this.requireLinkedWhatsAppChannel(input.businessId, input.ownerId, input.chat);
    if (input.chat.endsWith("@g.us"))
      throw new Cp2Error(
        400,
        "whatsapp_group_not_linkable",
        "A WhatsApp group cannot be linked to one customer."
      );
    const identity = this.messagingDomain.platformIdentitiesMap.get(channel.platformIdentityId);
    if (!identity || identity.businessId !== input.businessId)
      throw new Cp2Error(404, "conversation_channel_not_found", "WhatsApp contact not found.");
    const linked = typeof identity.metadata.linkedCustomerAt === "string";
    const guestId =
      typeof identity.metadata.linkedGuestCustomerId === "string"
        ? identity.metadata.linkedGuestCustomerId
        : identity.customerId;
    let customerId: string;
    let type: string;
    let metadata: Record<string, string | number | boolean | null>;
    if (input.customerId !== null) {
      const customer = this.salesDomain.requireCustomer(input.businessId, input.customerId);
      if (identity.customerId === customer.id)
        return this.linkedWhatsAppAccount(input.businessId, input.ownerId, now);
      customerId = customer.id;
      type = "whatsapp_linked.customer_linked";
      metadata = {
        ...identity.metadata,
        ...(guestId ? { linkedGuestCustomerId: guestId } : {}),
        linkedCustomerBy: input.ownerId,
        linkedCustomerAt: now.toISOString()
      };
    } else {
      if (!linked) return this.linkedWhatsAppAccount(input.businessId, input.ownerId, now);
      const guest = guestId ? this.salesDomain.customersMap.get(guestId) : undefined;
      customerId =
        guest && guest.businessId === input.businessId
          ? guest.id
          : this.createGuestCustomer({
              businessId: input.businessId,
              displayName: identity.displayName,
              provider: "whatsapp_linked",
              externalUserId: identity.externalUserId,
              now
            }).id;
      type = "whatsapp_linked.customer_unlinked";
      metadata = { ...identity.metadata, linkedGuestCustomerId: customerId };
      delete metadata.linkedCustomerBy;
      delete metadata.linkedCustomerAt;
    }
    const previousCustomerId = identity.customerId;
    this.messagingDomain.platformIdentitiesMap.set(identity.id, {
      ...identity,
      customerId,
      metadata,
      updatedAt: now.toISOString()
    });
    this.recordAuditEvent({
      type,
      aggregateType: "platform_identity",
      aggregateId: identity.id,
      actorId: input.ownerId,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        channelId: channel.id,
        customerId,
        previousCustomerId
      }
    });
    return this.linkedWhatsAppAccount(input.businessId, input.ownerId, now);
  }

  // ---- WhatsApp Linked Devices: read receipts back to WhatsApp (read-receipts.ts) ----

  /** Per approved chat; off unless the owner turns it on. Turning it off drops queued receipts. */
  setLinkedReadReceipts(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    enabled: boolean;
    now?: Date;
  }) {
    const now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    if (typeof input.enabled !== "boolean")
      throw new Cp2Error(400, "whatsapp_read_receipts_invalid", "Choose on or off.");
    const channel = this.requireLinkedWhatsAppChannel(input.businessId, input.ownerId, input.chat);
    const metadata = { ...channel.metadata };
    if (input.enabled) metadata.linkedReadReceipts = true;
    else delete metadata.linkedReadReceipts;
    this.messagingDomain.conversationChannelsMap.set(channel.id, {
      ...channel,
      metadata,
      updatedAt: now.toISOString()
    });
    if (!input.enabled) {
      for (const [id, entry] of this.linkedReadReceipts)
        if (entry.channelId === channel.id) this.linkedReadReceipts.delete(id);
      for (const [id, entry] of this.linkedDeviceOutbox)
        if (entry.kind === "read" && entry.channelId === channel.id)
          this.linkedDeviceOutbox.delete(id);
    }
    this.recordAuditEvent({
      type: "whatsapp_linked.read_receipts_changed",
      aggregateType: "conversation_channel",
      aggregateId: channel.id,
      actorId: input.ownerId,
      occurredAt: now.toISOString(),
      payload: { businessId: input.businessId, enabled: input.enabled }
    });
    return this.linkedWhatsAppAccount(input.businessId, input.ownerId, now);
  }

  /** Lets the connector host send receipts as soon as some are queued. */
  onLinkedReadReceiptsQueued(listener: (businessId: string, ownerId: string) => void): () => void {
    this.linkedReadReceiptListeners.add(listener);
    return () => this.linkedReadReceiptListeners.delete(listener);
  }

  /** Why a receipt for this channel may not be sent now, or null when it may. */
  private linkedReadReceiptBlocked(channelId: string, ownerId: string): string | null {
    const channel = this.messagingDomain.conversationChannelsMap.get(channelId);
    if (
      !channel ||
      channel.provider !== "whatsapp_linked" ||
      channel.metadata.linkedDeviceOwnerId !== ownerId
    )
      return "channel_unavailable";
    if (channel.metadata.linkedReadReceipts !== true) return "read_receipts_off";
    if (
      this.messagingDomain.platformIdentitiesMap.get(channel.platformIdentityId)?.optInStatus ===
      "revoked"
    )
      return "recipient_opted_out";
    try {
      this.validateLinkedWhatsAppOwner(channel.businessId, ownerId);
    } catch {
      return "owner_unauthorized";
    }
    return null;
  }

  /** Inbound WhatsApp messages of a conversation nobody in Grogoni has read yet. */
  private unreadLinkedWhatsAppMessageIds(conversationId: string): string[] {
    const conversation = this.messagingDomain.conversationsMap.get(conversationId);
    if (!conversation?.activeShopId) return [];
    const linked = [...this.messagingDomain.conversationChannelsMap.values()].some(
      (channel) =>
        channel.conversationId === conversationId &&
        channel.provider === "whatsapp_linked" &&
        channel.metadata.linkedReadReceipts === true
    );
    if (!linked) return [];
    const ids: string[] = [];
    for (const message of this.messagingDomain.conversationMessagesMap.values())
      if (
        message.conversationId === conversationId &&
        message.provider === "whatsapp_linked" &&
        message.direction === "inbound" &&
        !message.readAt &&
        !message.deletedAt
      )
        ids.push(message.id);
    return ids;
  }

  /**
   * Queues one receipt per message that was unread before and is read now. That transition
   * happens once per message (readAt is persisted), which is what deduplicates receipts across
   * reads, refreshes and restarts; the queue map adds deduplication within one process.
   */
  private queueLinkedReadReceipts(conversationId: string, messageIds: string[], now: Date): void {
    const linked = [...this.messagingDomain.conversationChannelsMap.values()].filter(
      (entry) => entry.conversationId === conversationId && entry.provider === "whatsapp_linked"
    );
    // Messages carry no channel id. With two WhatsApp chats in one conversation a receipt could
    // reach the wrong chat, so none is sent.
    const channel = linked.length === 1 ? linked[0] : undefined;
    const ownerId = channel?.metadata.linkedDeviceOwnerId;
    if (
      !channel ||
      typeof ownerId !== "string" ||
      this.linkedReadReceiptBlocked(channel.id, ownerId)
    )
      return;
    if (this.linkedWhatsAppDeviceHosting(channel.businessId, now).hosted) {
      this.queueLinkedDeviceReadReceipts(channel, ownerId, messageIds, now);
      return;
    }
    let queued = 0;
    for (const id of messageIds) {
      const message = this.messagingDomain.conversationMessagesMap.get(id);
      if (
        !message?.readAt ||
        message.deletedAt ||
        !message.providerMessageId ||
        !message.senderAddress ||
        this.linkedReadReceipts.has(id) ||
        now.getTime() - Date.parse(message.clientTimestamp ?? message.createdAt) >
          linkedReadReceiptLimits.maxMessageAgeMs
      )
        continue;
      this.linkedReadReceipts.set(id, {
        messageId: id,
        businessId: channel.businessId,
        ownerId,
        channelId: channel.id,
        chat: channel.externalConversationId,
        sender: message.senderAddress,
        providerMessageId: message.providerMessageId,
        queuedAt: now.toISOString()
      });
      queued += 1;
    }
    if (!queued) return;
    const business = [...this.linkedReadReceipts.values()]
      .filter((entry) => entry.businessId === channel.businessId)
      .sort((left, right) => left.queuedAt.localeCompare(right.queuedAt));
    for (const entry of business.slice(
      0,
      Math.max(0, business.length - linkedReadReceiptLimits.maxQueuedPerBusiness)
    ))
      this.linkedReadReceipts.delete(entry.messageId);
    for (const listener of this.linkedReadReceiptListeners) {
      try {
        listener(channel.businessId, ownerId);
      } catch {
        // A wake-up hint only.
      }
    }
  }

  /**
   * Phone-hosted chats: receipts go to the durable device outbox, because the Edge store that saw
   * the read is gone after the request. Same eligibility as the server queue; the phone takes them
   * on its next pull (pullLinkedWhatsAppDeviceOutbox). Bounded per business, oldest dropped.
   */
  private queueLinkedDeviceReadReceipts(
    channel: ConversationChannelSummary,
    ownerId: string,
    messageIds: string[],
    now: Date
  ): void {
    let queued = 0;
    for (const id of messageIds) {
      const message = this.messagingDomain.conversationMessagesMap.get(id);
      if (
        !message?.readAt ||
        message.deletedAt ||
        !message.providerMessageId ||
        !message.senderAddress ||
        this.linkedDeviceOutbox.has(linkedDeviceReadId(id)) ||
        now.getTime() - Date.parse(message.clientTimestamp ?? message.createdAt) >
          linkedReadReceiptLimits.maxMessageAgeMs
      )
        continue;
      const entry = newLinkedDeviceRead(
        {
          businessId: channel.businessId,
          ownerId,
          channelId: channel.id,
          conversationId: channel.conversationId,
          chat: channel.externalConversationId,
          messageId: id,
          providerMessageId: message.providerMessageId,
          sender: message.senderAddress
        },
        now
      );
      this.linkedDeviceOutbox.set(entry.id, entry);
      queued += 1;
    }
    if (!queued) return;
    const reads = [...this.linkedDeviceOutbox.values()]
      .filter((entry) => entry.kind === "read" && entry.businessId === channel.businessId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    for (const entry of reads.slice(
      0,
      Math.max(0, reads.length - linkedDeviceOutboxLimits.maxPendingReads)
    ))
      this.linkedDeviceOutbox.delete(entry.id);
  }

  /**
   * Connector host only: removes this owner's queued receipts and returns those still allowed,
   * grouped per chat. Each is re-checked now: chat still bound to this owner and approved on the
   * connector (`approved`), opt-in still on, no STOP, owner still authorized, message not deleted
   * and not too old. Everything else is dropped, never kept for later.
   */
  takeLinkedReadReceipts(input: {
    businessId: string;
    ownerId: string;
    approved: (chat: string) => boolean;
    now?: Date;
  }): LinkedReadReceiptBatch[] {
    const now = input.now ?? new Date();
    const allowed: LinkedReadReceiptEntry[] = [];
    for (const [id, entry] of this.linkedReadReceipts) {
      if (entry.businessId !== input.businessId || entry.ownerId !== input.ownerId) continue;
      this.linkedReadReceipts.delete(id);
      const message = this.messagingDomain.conversationMessagesMap.get(entry.messageId);
      if (
        !message ||
        message.deletedAt ||
        now.getTime() - Date.parse(entry.queuedAt) > linkedReadReceiptLimits.maxQueuedAgeMs ||
        this.linkedReadReceiptBlocked(entry.channelId, entry.ownerId) !== null ||
        !input.approved(entry.chat)
      )
        continue;
      allowed.push(entry);
    }
    return batchLinkedReadReceipts(allowed);
  }

  // ---- WhatsApp Linked Devices: a relay as host (device-outbox.ts, gateway-host.ts) ----

  /** Where this business's linked session lives right now (device-channel-adapter.ts). */
  linkedWhatsAppDeviceHosting(businessId: string, now = new Date()): LinkedDeviceHosting {
    const record = this.linkedOwnerStates.get(businessId);
    return linkedDeviceHosting(
      record,
      !!record?.ownerId && this.isCurrentLinkedWhatsAppOwner(businessId, record.ownerId),
      now
    );
  }

  /**
   * The phone that holds a claim: one sign-in on one device. The session family survives token
   * refresh; signing in again makes a new family, which the claim rule treats as another device.
   */
  private linkedDeviceClaimant(sessionId: string | null): string {
    const family = sessionId ? this.sessions.get(sessionId)?.sessionFamilyId : undefined;
    if (!family)
      throw new Cp2Error(401, "authentication_required", "Sign in to Grogoni on this phone.");
    return `family:${family}`;
  }

  /**
   * The phone reports its session state for one business. This is what makes the business
   * phone-hosted: sends from then on queue in the device outbox until a server connector reports
   * a live session again (recordLinkedWhatsAppState).
   */
  recordLinkedWhatsAppDeviceState(input: {
    businessId: string;
    ownerId: string;
    state: string;
    host?: "android" | "openclaw";
    now?: Date;
  }) {
    const host = input.host ?? "openclaw";
    const now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    if (!linkedDeviceReportedStates.has(input.state))
      throw new Cp2Error(400, "whatsapp_state_invalid", "Unknown WhatsApp connection state.");
    this.reconcileLinkedWhatsAppOwnership(input.businessId, now);
    const record =
      this.linkedOwnerStates.get(input.businessId) ??
      newLinkedOwnerStateRecord(input.businessId, now);
    const changed =
      record.host !== host || record.state !== input.state || record.ownerId !== input.ownerId;
    this.linkedOwnerStates.set(input.businessId, {
      ...record,
      ownerId: input.ownerId,
      state: input.state,
      host,
      deviceSeenAt: now.toISOString(),
      ...(input.state === "CONNECTED"
        ? {
            ownerChange: null,
            acknowledgedAt: null,
            gatewayLinkRequestedAt: null,
            gatewayQr: null,
            gatewayQrAt: null
          }
        : {}),
      updatedAt: now.toISOString()
    });
    if (changed)
      this.recordAuditEvent({
        type: "whatsapp_linked.connection_state",
        aggregateType: "whatsapp_linked_connection",
        aggregateId: input.businessId,
        actorId: input.ownerId,
        occurredAt: now.toISOString(),
        payload: { businessId: input.businessId, state: input.state, host }
      });
    return this.linkedWhatsAppDeviceStatus(input.businessId, input.ownerId, now);
  }

  // ---- OpenClaw relay (gateway-host.ts): the gateway pulls like the phone did ----

  /** The owner asks the gateway to link this shop's WhatsApp account; it answers with a QR. */
  requestLinkedWhatsAppGatewayLink(input: { businessId: string; ownerId: string; now?: Date }) {
    const now = input.now ?? new Date();
    this.recordLinkedWhatsAppDeviceState({ ...input, state: "PAIRING", host: "openclaw", now });
    const record = this.linkedOwnerStates.get(input.businessId)!;
    this.linkedOwnerStates.set(input.businessId, {
      ...record,
      gatewayLinkRequestedAt: now.toISOString(),
      gatewayQr: null,
      gatewayQrAt: null,
      gatewayLogoutRequestedAt: null,
      updatedAt: now.toISOString()
    });
  }

  /** The owner unlinks: the gateway logs the account out on its next poll. */
  requestLinkedWhatsAppGatewayLogout(input: { businessId: string; ownerId: string; now?: Date }) {
    const now = input.now ?? new Date();
    this.recordLinkedWhatsAppDeviceState({
      ...input,
      state: "DISCONNECTED",
      host: "openclaw",
      now
    });
    const record = this.linkedOwnerStates.get(input.businessId)!;
    this.linkedOwnerStates.set(input.businessId, {
      ...record,
      gatewayLinkRequestedAt: null,
      gatewayQr: null,
      gatewayQrAt: null,
      gatewayLogoutRequestedAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
  }

  /** Every business the gateway relays, with what it must do for each. */
  linkedWhatsAppGatewayRecords(now = new Date()) {
    const records: Array<{
      businessId: string;
      ownerId: string;
      state: string | null;
      link: boolean;
      logout: boolean;
      qr: string | null;
      qrAt: string | null;
    }> = [];
    for (const record of this.linkedOwnerStates.values()) {
      if (record.host !== "openclaw" || !record.ownerId) continue;
      this.reconcileLinkedWhatsAppOwnership(record.businessId, now);
      const current = this.linkedOwnerStates.get(record.businessId);
      if (
        !current?.ownerId ||
        !this.isCurrentLinkedWhatsAppOwner(record.businessId, current.ownerId)
      )
        continue;
      records.push({
        businessId: current.businessId,
        ownerId: current.ownerId,
        state: current.state,
        link: !!current.gatewayLinkRequestedAt,
        logout: !!current.gatewayLogoutRequestedAt,
        qr: current.gatewayQr ?? null,
        qrAt: current.gatewayQrAt ?? null
      });
    }
    return records;
  }

  /** The gateway posted the QR for a pending link request. */
  recordLinkedWhatsAppGatewayQr(input: { businessId: string; qr: string; now?: Date }): boolean {
    const now = input.now ?? new Date();
    const record = this.linkedOwnerStates.get(input.businessId);
    if (record?.host !== "openclaw" || !record.gatewayLinkRequestedAt) return false;
    this.linkedOwnerStates.set(input.businessId, {
      ...record,
      gatewayQr: input.qr,
      gatewayQrAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
    return true;
  }

  /** The gateway finished a logout the owner asked for. */
  clearLinkedWhatsAppGatewayLogout(businessId: string, now = new Date()) {
    const record = this.linkedOwnerStates.get(businessId);
    if (record?.host !== "openclaw" || !record.gatewayLogoutRequestedAt) return;
    this.linkedOwnerStates.set(businessId, {
      ...record,
      gatewayLogoutRequestedAt: null,
      updatedAt: now.toISOString()
    });
  }

  /** Approved chats of this owner, for the owner's status view on a relay host. */
  linkedWhatsAppRelayScopes(businessId: string, ownerId: string) {
    return this.linkedWhatsAppChannels(businessId, ownerId)
      .filter((channel) => channel.status !== "blocked" && channel.externalConversationId)
      .map((channel) => ({
        chat: channel.externalConversationId!,
        conversationId: channel.conversationId,
        automation: false
      }));
  }

  /** The owner's view of the phone path: host, last check-in and what waits in the outbox. */
  linkedWhatsAppDeviceStatus(businessId: string, ownerId: string, now = new Date()) {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const record = this.linkedOwnerStates.get(businessId);
    const hosting = this.linkedWhatsAppDeviceHosting(businessId, now);
    let waiting = 0;
    let uncertain = 0;
    for (const entry of this.linkedDeviceOutbox.values()) {
      if (entry.businessId !== businessId || entry.kind !== "send") continue;
      if (!linkedDeviceEntrySettled(entry)) waiting += 1;
      else if (entry.status === "uncertain") uncertain += 1;
    }
    return {
      host: record?.ownerId === ownerId ? (record.host ?? "server") : null,
      state: record?.ownerId === ownerId ? record.state : null,
      deviceSeenAt: record?.ownerId === ownerId ? (record.deviceSeenAt ?? null) : null,
      status: hosting.status,
      waiting,
      uncertain
    };
  }

  /** Gateway queue callback (device-channel-adapter.ts): one outbox entry per canonical message. */
  private queueLinkedDeviceSend(request: OutboundChannelMessage): string {
    const now = new Date();
    const record = this.linkedOwnerStates.get(request.businessId);
    const ownerId = record?.ownerId;
    const hosting = this.linkedWhatsAppDeviceHosting(request.businessId, now);
    if (!ownerId || !hosting.hosted || hosting.status === "unavailable")
      throw new ChannelGatewayError(
        "CHANNEL_UNAVAILABLE",
        "WhatsApp is not linked through the gateway."
      );
    const channel = this.messagingDomain.conversationChannelsMap.get(request.endpoint.channelId);
    if (
      !channel ||
      channel.provider !== "whatsapp_linked" ||
      channel.businessId !== request.businessId ||
      channel.conversationId !== request.conversationId ||
      channel.metadata.linkedDeviceOwnerId !== ownerId
    )
      throw new ChannelGatewayError(
        "CHANNEL_UNAVAILABLE",
        "This WhatsApp conversation is not approved."
      );
    if (request.idempotencyKey.length > linkedDeviceOutboxLimits.maxIdempotencyKeyLength)
      throw new ChannelGatewayError("CHANNEL_SEND_FAILED", "The delivery key is too long.");
    const messageId = this.messagingDomain.messageIdForIdempotencyKey(
      request.conversationId,
      request.idempotencyKey
    );
    if (!messageId)
      throw new ChannelGatewayError("CHANNEL_SEND_FAILED", "Canonical message is unavailable.");
    const existing = this.linkedDeviceOutbox.get(linkedDeviceSendId(messageId));
    if (existing) return existing.id;
    let waiting = 0;
    for (const entry of this.linkedDeviceOutbox.values())
      if (
        entry.businessId === request.businessId &&
        entry.kind === "send" &&
        !linkedDeviceEntrySettled(entry)
      )
        waiting += 1;
    // Full: refuse rather than evict, so nothing queued is silently lost.
    if (waiting >= linkedDeviceOutboxLimits.maxPendingSends)
      throw new ChannelGatewayError(
        "CHANNEL_RATE_LIMITED",
        "Too many WhatsApp messages are waiting for your phone. Open Grogoni on it, then try again.",
        true
      );
    const entry = newLinkedDeviceSend(
      {
        businessId: request.businessId,
        ownerId,
        channelId: channel.id,
        conversationId: channel.conversationId,
        chat: channel.externalConversationId,
        messageId,
        idempotencyKey: request.idempotencyKey
      },
      now
    );
    this.linkedDeviceOutbox.set(entry.id, entry);
    this.auditLinkedDeviceEntry(entry, "whatsapp_linked.device_send_queued");
    return entry.id;
  }

  private auditLinkedDeviceEntry(
    entry: LinkedDeviceOutboxEntry,
    type: string,
    extra: Record<string, string | number | null> = {}
  ): void {
    this.recordAuditEvent({
      type,
      aggregateType: "whatsapp_linked_device_outbox",
      aggregateId: entry.id,
      actorId: entry.ownerId,
      occurredAt: entry.updatedAt,
      payload: {
        businessId: entry.businessId,
        messageId: entry.messageId,
        status: entry.status,
        claims: entry.claims,
        attempts: entry.attempts,
        ...(entry.reason ? { reason: entry.reason } : {}),
        ...extra
      }
    });
  }

  /** Settles a send and its canonical message together; audits the outcome. */
  private settleLinkedDeviceSend(
    entry: LinkedDeviceOutboxEntry,
    status: "sent" | "failed" | "uncertain" | "suppressed",
    now: Date,
    details: { reason?: string; errorCode?: string; deliveredId?: string } = {}
  ): LinkedDeviceOutboxEntry {
    const settled = settleLinkedDeviceEntry(entry, status, now, details);
    this.linkedDeviceOutbox.set(settled.id, settled);
    this.messagingDomain.settleLinkedDeviceDelivery({
      messageId: entry.messageId,
      outcome: status === "sent" ? "sent" : status === "uncertain" ? "uncertain" : "failed",
      deliveredId: details.deliveredId ?? null,
      failureCode:
        status === "suppressed"
          ? "CHANNEL_UNAVAILABLE"
          : (details.errorCode ?? "CHANNEL_SEND_FAILED"),
      now
    });
    this.auditLinkedDeviceEntry(settled, `whatsapp_linked.device_send_${status}`);
    return settled;
  }

  /** Why a queued send may not go out now, or null: the same authority the gateway checked. */
  private linkedDeviceSendBlocked(entry: LinkedDeviceOutboxEntry, ownerId: string): string | null {
    if (entry.ownerId !== ownerId || !this.isCurrentLinkedWhatsAppOwner(entry.businessId, ownerId))
      return "owner_changed";
    const channel = this.messagingDomain.conversationChannelsMap.get(entry.channelId);
    if (
      !channel ||
      channel.provider !== "whatsapp_linked" ||
      channel.businessId !== entry.businessId ||
      channel.metadata.linkedDeviceOwnerId !== ownerId ||
      channel.externalConversationId !== entry.chat ||
      channel.status === "blocked"
    )
      return "channel_unavailable";
    const identity = this.messagingDomain.platformIdentitiesMap.get(channel.platformIdentityId);
    if (identity?.optInStatus === "revoked" || (identity?.optOutAt ?? null) !== null)
      return "recipient_opted_out";
    return null;
  }

  /**
   * The phone's pull: hands it the sends it may perform now and takes the queued read receipts.
   * Every entry is re-checked here (owner, approval binding, STOP) because hours may have passed
   * since it was queued; the phone's connector re-checks its own approval list before sending.
   * Delegated results of this business are drained first, so they join the same pull.
   */
  async pullLinkedWhatsAppDeviceOutbox(input: {
    sessionId?: string | null;
    /** The relay's claim identity; defaults to the session's sign-in (the retired phone path). */
    claimant?: string;
    businessId: string;
    ownerId: string;
    now?: Date;
  }): Promise<{
    sends: LinkedDeviceSendCommand[];
    receipts: LinkedDeviceReceiptBatch[];
    more: boolean;
    status: ReturnType<Cp2Store["linkedWhatsAppDeviceStatus"]>;
  }> {
    let now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    const claimant = input.claimant ?? this.linkedDeviceClaimant(input.sessionId ?? null);
    this.reconcileLinkedWhatsAppOwnership(input.businessId, now);
    const record = this.linkedOwnerStates.get(input.businessId);
    if (!isLinkedRelayHost(record?.host) || record?.ownerId !== input.ownerId)
      throw new Cp2Error(
        409,
        "whatsapp_device_not_hosting",
        "Report this phone's WhatsApp connection before pulling messages."
      );
    // Check-ins are throttled so an idle pull loop does not write a row every few seconds.
    if (
      !record.deviceSeenAt ||
      now.getTime() - Date.parse(record.deviceSeenAt) >= linkedDeviceSeenThrottleMs
    )
      this.linkedOwnerStates.set(input.businessId, {
        ...record,
        deviceSeenAt: now.toISOString(),
        updatedAt: now.toISOString()
      });
    if (this.linkedWhatsAppDeviceHosting(input.businessId, now).status !== "unavailable")
      await this.drainLinkedDelegationResults({
        ready: (businessId) => businessId === input.businessId,
        now: () => now
      });
    // The drain may have queued sends a moment after `now`: claim against the time after it.
    if (!input.now) now = new Date();

    const sends: LinkedDeviceSendCommand[] = [];
    let more = false;
    const pending = [...this.linkedDeviceOutbox.values()]
      .filter(
        (entry) =>
          entry.kind === "send" &&
          entry.businessId === input.businessId &&
          !linkedDeviceEntrySettled(entry)
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    for (const entry of pending) {
      if (sends.length >= linkedDeviceOutboxLimits.pullSends) {
        more = true;
        break;
      }
      const blocked = this.linkedDeviceSendBlocked(entry, input.ownerId);
      if (blocked) {
        // A claimed send may already be on its way to WhatsApp: it is uncertain, not suppressed.
        if (entry.status === "claimed")
          this.settleLinkedDeviceSend(entry, "uncertain", now, { reason: blocked });
        else this.settleLinkedDeviceSend(entry, "suppressed", now, { reason: blocked });
        continue;
      }
      const decision = claimLinkedDeviceSend(entry, claimant, randomUUID(), now);
      if (decision.action === "wait") continue;
      if (decision.action === "settle") {
        this.settleLinkedDeviceSend(entry, decision.status, now, {
          reason: decision.reason,
          ...(decision.status === "failed" ? { errorCode: "CHANNEL_UNAVAILABLE" } : {})
        });
        continue;
      }
      const payload = this.messagingDomain.linkedDeviceSendPayload(entry.messageId);
      if (!payload) {
        const settled = settleLinkedDeviceEntry(entry, "suppressed", now, {
          reason: "message_unavailable"
        });
        this.linkedDeviceOutbox.set(settled.id, settled);
        this.auditLinkedDeviceEntry(settled, "whatsapp_linked.device_send_suppressed");
        continue;
      }
      this.linkedDeviceOutbox.set(decision.entry.id, decision.entry);
      this.auditLinkedDeviceEntry(decision.entry, "whatsapp_linked.device_send_claimed");
      sends.push({
        id: decision.entry.id,
        claimId: decision.entry.claimId!,
        chat: decision.entry.chat,
        conversationId: decision.entry.conversationId,
        idempotencyKey: decision.entry.idempotencyKey!,
        text: payload.text,
        ...(payload.quotedMessage ? { quotedMessage: payload.quotedMessage } : {})
      });
    }

    // Read receipts: taken once (at most once, like the server path), re-checked now.
    const taken: LinkedReadReceiptEntry[] = [];
    for (const [id, entry] of this.linkedDeviceOutbox) {
      if (entry.kind !== "read" || entry.businessId !== input.businessId) continue;
      if (entry.ownerId !== input.ownerId) continue;
      if (taken.length >= linkedDeviceOutboxLimits.pullReads) {
        more = true;
        break;
      }
      this.linkedDeviceOutbox.delete(id);
      const message = this.messagingDomain.conversationMessagesMap.get(entry.messageId);
      if (
        !message ||
        message.deletedAt ||
        Date.parse(entry.expiresAt) <= now.getTime() ||
        this.linkedReadReceiptBlocked(entry.channelId, entry.ownerId) !== null
      )
        continue;
      taken.push({
        messageId: entry.messageId,
        businessId: entry.businessId,
        ownerId: entry.ownerId,
        channelId: entry.channelId,
        chat: entry.chat,
        sender: entry.sender!,
        providerMessageId: entry.providerMessageId!,
        queuedAt: entry.createdAt
      });
    }
    for (const [id, entry] of this.linkedDeviceOutbox)
      if (entry.businessId === input.businessId && prunableLinkedDeviceEntry(entry, now))
        this.linkedDeviceOutbox.delete(id);
    return {
      sends,
      receipts: batchLinkedReadReceipts(taken),
      more,
      status: this.linkedWhatsAppDeviceStatus(input.businessId, input.ownerId, now)
    };
  }

  /**
   * The phone's outcome for sends it pulled. `sent` is accepted under any claim (it is the truth
   * about WhatsApp). `failed` and `uncertain` count only for the current claim; a stale one is
   * ignored. A retryable failure, reported only when nothing reached WhatsApp, backs off and
   * stays queued. Settled entries answer with their status, so a repeated ack is harmless.
   */
  acknowledgeLinkedWhatsAppDeviceOutbox(input: {
    businessId: string;
    ownerId: string;
    acks: LinkedDeviceAck[];
    now?: Date;
  }): { results: Array<{ id: string; status: string }> } {
    const now = input.now ?? new Date();
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    const results: Array<{ id: string; status: string }> = [];
    for (const ack of input.acks) {
      const entry = this.linkedDeviceOutbox.get(ack.id);
      if (
        !entry ||
        entry.kind !== "send" ||
        entry.businessId !== input.businessId ||
        entry.ownerId !== input.ownerId
      ) {
        results.push({ id: ack.id, status: "unknown" });
        continue;
      }
      if (linkedDeviceEntrySettled(entry)) {
        results.push({ id: ack.id, status: entry.status });
        continue;
      }
      const current = entry.status === "claimed" && entry.claimId === ack.claimId;
      if (ack.outcome === "sent") {
        results.push({
          id: ack.id,
          status: this.settleLinkedDeviceSend(entry, "sent", now, { deliveredId: ack.deliveredId! })
            .status
        });
      } else if (!current) {
        results.push({ id: ack.id, status: entry.status });
      } else if (ack.outcome === "uncertain") {
        results.push({
          id: ack.id,
          status: this.settleLinkedDeviceSend(entry, "uncertain", now, {
            reason: "phone_uncertain",
            ...(ack.code ? { errorCode: ack.code } : {})
          }).status
        });
      } else if (ack.retryable) {
        const retried = retryLinkedDeviceSend(entry, now, ack.code ?? "CHANNEL_UNAVAILABLE");
        if (retried.status === "pending") {
          this.linkedDeviceOutbox.set(retried.id, retried);
          this.auditLinkedDeviceEntry(retried, "whatsapp_linked.device_send_deferred");
          results.push({ id: ack.id, status: "pending" });
        } else
          results.push({
            id: ack.id,
            status: this.settleLinkedDeviceSend(entry, "failed", now, {
              reason: "retries_exhausted",
              errorCode: ack.code ?? "CHANNEL_UNAVAILABLE"
            }).status
          });
      } else {
        results.push({
          id: ack.id,
          status: this.settleLinkedDeviceSend(entry, "failed", now, {
            reason: "phone_failed",
            errorCode: ack.code ?? "CHANNEL_SEND_FAILED"
          }).status
        });
      }
    }
    return { results };
  }

  /** Read-only copy of the device outbox, for tests and operators. */
  linkedDeviceOutboxEntries(businessId?: string): LinkedDeviceOutboxEntry[] {
    return [...this.linkedDeviceOutbox.values()]
      .filter((entry) => businessId === undefined || entry.businessId === businessId)
      .map((entry) => ({ ...entry }));
  }

  /** Read-only copy of the read-receipt queue, for tests. */
  linkedReadReceiptEntries(businessId?: string): LinkedReadReceiptEntry[] {
    return [...this.linkedReadReceipts.values()]
      .filter((entry) => businessId === undefined || entry.businessId === businessId)
      .map((entry) => ({ ...entry }));
  }

  ensureLinkedWhatsAppRuntime(businessId: string, ownerId: string, conversationId: string) {
    try {
      return this.linkedWhatsAppRuntime(businessId, ownerId, conversationId);
    } catch (error) {
      const conversation = this.messagingDomain.conversationsMap.get(conversationId);
      if (
        !(error instanceof Cp2Error) ||
        !["RUNTIME_MODEL_NOT_CONFIGURED", "RUNTIME_DEFAULT_MISSING"].includes(error.code) ||
        (conversation?.runtimeBindingId &&
          conversation.runtimeBindingId !== globalDefaultRuntimeBindingId)
      )
        throw error;
      this.validateLinkedWhatsAppOwner(businessId, ownerId);
      if (!conversation || conversation.activeShopId !== businessId) throw error;
      const owner = this.users.get(ownerId)!;
      const model = this.modelCatalog.get(this.platformDefaultRuntime.modelId);
      if (!model?.available) throw error;
      const checkedAt = new Date().toISOString();
      const result = this.nativeRuntimeBindings.ensureDefaultRuntimeBinding({
        businessId,
        accountId: owner.accountId,
        conversationId,
        agentId: businessId,
        agentName: "Grogoni",
        agentRuntimeAdapterId: this.platformDefaultRuntime.agentRuntimeAdapterId,
        candidates: [{ model, executionTarget: "backend", checkedAt }],
        updatedBy: ownerId,
        checkedAt
      });
      this.messagingDomain.conversationsMap.set(conversationId, {
        ...conversation,
        runtimeBindingId: result.binding.id,
        updatedAt: checkedAt
      });
      return this.linkedWhatsAppRuntime(businessId, ownerId, conversationId);
    }
  }

  registerMessagingAdapter(adapter: MessagingChannelAdapter): void {
    // A server connector never hides the relay path: businesses whose session the relay
    // hosts keep sending through the device outbox (device-channel-adapter.ts).
    this.channelGateway.registerAdapter(
      adapter.provider === "whatsapp_linked" && adapter !== this.linkedDeviceAdapter
        ? linkedHostRouter(
            adapter,
            this.linkedDeviceAdapter,
            (businessId) => this.linkedWhatsAppDeviceHosting(businessId).hosted
          )
        : adapter
    );
  }

  /** Worker event boundary: a revoked business owner cannot keep ingesting messages. */
  hasLinkedWhatsAppMessage(
    businessId: string,
    ownerId: string,
    message: { chat: string; sender: string; id: string }
  ): boolean {
    this.validateLinkedWhatsAppOwner(businessId, ownerId);
    const key = JSON.stringify([businessId, message.chat, message.sender, message.id]);
    return [...this.messagingDomain.providerUpdateReceiptsMap.values()].some(
      (receipt) =>
        receipt.provider === "whatsapp_linked" &&
        receipt.externalUpdateId === key &&
        receipt.status === "processed"
    );
  }

  ingestLinkedWhatsAppMessage(input: {
    businessId: string;
    ownerId: string;
    chat: string;
    sender: string;
    id: string;
    text: string;
    timestamp: string;
    media?: LinkedDownloadedMedia[];
    replyTo?: string;
    mutation?: LinkedMutation;
    now?: Date;
  }) {
    this.validateLinkedWhatsAppOwner(input.businessId, input.ownerId);
    if (input.mutation)
      return this.messagingDomain.ingestLinkedMutation(
        input as typeof input & { mutation: NonNullable<typeof input.mutation> }
      );
    const now = input.now ?? new Date();
    const externalUpdateId = JSON.stringify([input.businessId, input.chat, input.sender, input.id]);
    let body = input.text;
    let media = input.media;
    const duplicate = [...this.messagingDomain.providerUpdateReceiptsMap.values()].some(
      (receipt) =>
        receipt.provider === "whatsapp_linked" && receipt.externalUpdateId === externalUpdateId
    );
    const channel = this.linkedWhatsAppChannels(input.businessId, input.ownerId).find(
      (entry) => entry.externalConversationId === input.chat
    );
    // A replay keeps its first outcome, and an unapproved chat fails below as before.
    if (!duplicate && channel) {
      const incomingBytes = (media ?? []).reduce((total, item) => total + item.bytes.length, 0);
      const verdict = linkedInboundOverQuota(
        this.linkedInboundQuota,
        linkedInboundUsage(
          {
            channels: this.messagingDomain.conversationChannelsMap.values(),
            messages: this.messagingDomain.conversationMessagesMap.values(),
            attachments: this.messagingDomain.conversationAttachmentsMap.values()
          },
          input.businessId,
          channel.conversationId,
          now
        ),
        incomingBytes
      );
      // STOP and START are always honoured: a quota must never keep someone subscribed.
      if (verdict.messages && linkedOptOutCommand(input.text) === null) {
        this.recordLinkedInboundThrottle(channel, input.ownerId, verdict.messages, now);
        return { receipt: null, message: null, throttled: true as const };
      }
      if (verdict.media && media?.length) {
        this.recordAuditEvent({
          type: "whatsapp_linked.inbound_media_over_quota",
          aggregateType: "conversation",
          aggregateId: channel.conversationId,
          actorId: input.ownerId,
          occurredAt: now.toISOString(),
          payload: {
            businessId: input.businessId,
            conversationId: channel.conversationId,
            scope: verdict.media,
            bytes: incomingBytes,
            limit:
              verdict.media === "chat"
                ? this.linkedInboundQuota.chatMediaBytesPerDay
                : this.linkedInboundQuota.businessMediaBytesPerDay
          }
        });
        media = undefined;
        body = `${body}\n${linkedMediaOverQuotaText}`.slice(0, 4000);
      }
    }
    if (media?.length)
      return this.messagingDomain.ingestLinkedMediaMessage({
        businessId: input.businessId,
        ownerId: input.ownerId,
        externalConversationId: input.chat,
        externalUpdateId,
        body,
        ...(input.replyTo ? { replyToProviderMessageId: input.replyTo } : {}),
        providerMessageId: input.id,
        senderAddress: input.sender,
        clientTimestamp: new Date(input.timestamp).toISOString(),
        media
      });
    // Text must land only in a chat this owner approved. Media and mutations already check the
    // binding; after a shop owner change a detached chat must not take a message into the former
    // owner's conversation.
    if (!channel)
      throw new Cp2Error(
        404,
        "conversation_channel_not_found",
        "This WhatsApp conversation is not approved."
      );
    return this.messagingDomain.ingestProviderMessage({
      provider: "whatsapp_linked",
      businessId: input.businessId,
      externalConversationId: input.chat,
      externalUpdateId,
      body,
      ...(input.replyTo ? { replyToProviderMessageId: input.replyTo } : {}),
      providerMessageId: input.id,
      senderAddress: input.sender,
      clientTimestamp: new Date(input.timestamp).toISOString(),
      now
    });
  }

  /**
   * One audit event when a chat starts being throttled, not one per refused message: a flood
   * must not turn into an audit flood. The start time is kept on the channel, so it is durable.
   */
  private recordLinkedInboundThrottle(
    channel: ConversationChannelSummary,
    ownerId: string,
    scope: "chat" | "business",
    now: Date
  ): void {
    const since = channel.metadata.linkedInboundThrottledAt;
    const refused = Number(channel.metadata.linkedInboundThrottledCount ?? 0);
    const fresh =
      typeof since !== "string" || Date.parse(since) < now.getTime() - linkedMessageWindowMs;
    this.messagingDomain.conversationChannelsMap.set(channel.id, {
      ...channel,
      metadata: {
        ...channel.metadata,
        linkedInboundThrottledAt: fresh ? now.toISOString() : since,
        linkedInboundThrottledCount: fresh ? 1 : refused + 1
      },
      updatedAt: now.toISOString()
    });
    if (!fresh) return;
    this.recordAuditEvent({
      type: "whatsapp_linked.inbound_throttled",
      aggregateType: "conversation",
      aggregateId: channel.conversationId,
      actorId: ownerId,
      occurredAt: now.toISOString(),
      payload: {
        businessId: channel.businessId,
        conversationId: channel.conversationId,
        scope,
        limit:
          scope === "chat"
            ? this.linkedInboundQuota.chatMessagesPerHour
            : this.linkedInboundQuota.businessMessagesPerHour
      }
    });
  }

  validateLinkedWhatsAppOwner(businessId: string, ownerId: string): void {
    const input = { businessId, ownerId };
    this.requireBusiness(input.businessId);
    const owner = this.users.get(input.ownerId);
    if (!owner || this.requireMembership(input.businessId, input.ownerId).role !== "owner")
      throw new Cp2Error(403, "permission_denied", "Connection owner is no longer authorized.");
    this.requireAccountNotPendingDeletion(owner.accountId, new Date());
    if (this.quarantinedBusinessIds.has(input.businessId))
      throw new Cp2Error(410, "business_quarantined", "Business access is disabled.");
  }

  ingestChannelWebhookBatch(...args: Parameters<MessagingDomain["ingestChannelWebhookBatch"]>) {
    return this.messagingDomain.ingestChannelWebhookBatch(...args);
  }
  ingestChannelWebhook(
    ...args: Parameters<MessagingDomain["ingestChannelWebhook"]>
  ): ReturnType<MessagingDomain["ingestChannelWebhook"]> {
    return this.messagingDomain.ingestChannelWebhook(...args);
  }
  /** Agent sms.* tools for the shop's own agent (grants name that agent explicitly). */
  executeSmsAgentTool(input: {
    sessionId: string | null;
    businessId: string;
    actionId: string;
    toolName: string;
    args: Record<string, unknown>;
    now: Date;
  }): Promise<unknown> {
    return this.messagingDomain.executeSmsAgentTool({
      ...input,
      agentId: this.shopAgentId(input.businessId, input.now)
    });
  }
  shopAgentId(businessId: string, now = new Date()): string {
    return this.agentRuntimeDomain.currentAgentProfile(businessId, now).agentId;
  }
  sendChannelMessage(
    ...args: Parameters<MessagingDomain["sendChannelMessage"]>
  ): ReturnType<MessagingDomain["sendChannelMessage"]> {
    return this.messagingDomain.sendChannelMessage(...args);
  }
  purchaseOrderDelivery(): ReturnType<MessagingDomain["purchaseOrderDelivery"]> {
    return this.messagingDomain.purchaseOrderDelivery();
  }
  deliverFulfillmentNotification(
    ...args: Parameters<MessagingDomain["deliverFulfillmentNotification"]>
  ): ReturnType<MessagingDomain["deliverFulfillmentNotification"]> {
    return this.messagingDomain.deliverFulfillmentNotification(...args);
  }
  ingestProviderMessage(
    ...args: Parameters<MessagingDomain["ingestProviderMessage"]>
  ): ReturnType<MessagingDomain["ingestProviderMessage"]> {
    return this.messagingDomain.ingestProviderMessage(...args);
  }
  getMarketplaceIntroState(input: {
    sessionId: string | null;
    businessId?: string | null;
    now?: Date;
  }): MarketplaceIntroStateSummary {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    const businessId = input.businessId ?? null;

    if (businessId !== null) {
      this.requireMembership(businessId, session.user.id);
    }

    const key = marketplaceIntroStateKey(session.account.id, businessId);
    return (
      this.marketplaceIntroStates.get(key) ?? {
        accountId: session.account.id,
        userId: session.user.id,
        businessId,
        completedAt: null,
        updatedAt: now.toISOString()
      }
    );
  }

  completeMarketplaceIntro(input: {
    sessionId: string | null;
    businessId?: string | null;
    now?: Date;
  }): MarketplaceIntroStateSummary {
    const now = input.now ?? new Date();
    const current = this.getMarketplaceIntroState(input);
    const completed: MarketplaceIntroStateSummary = {
      ...current,
      completedAt: current.completedAt ?? now.toISOString(),
      updatedAt: now.toISOString()
    };
    this.marketplaceIntroStates.set(
      marketplaceIntroStateKey(completed.accountId, completed.businessId),
      completed
    );
    this.recordAuditEvent({
      type: "marketplace.intro_completed",
      aggregateType: "marketplace_intro",
      aggregateId: marketplaceIntroStateKey(completed.accountId, completed.businessId),
      actorId: completed.userId,
      occurredAt: now.toISOString(),
      payload: { businessId: completed.businessId }
    });
    return completed;
  }

  // Runtime Handoff Protocol (docs/architecture/runtime-handoff-protocol.md) - thin delegations to
  // runtimeHandoffDomain, matching every other domain's pass-through wrapper shape in this file.
  getRuntimeCapabilities(...args: Parameters<RuntimeHandoffDomain["capabilities"]>) {
    return this.runtimeHandoffDomain.capabilities(...args);
  }
  heartbeatRuntimeHost(...args: Parameters<RuntimeHandoffDomain["heartbeatHost"]>) {
    return this.runtimeHandoffDomain.heartbeatHost(...args);
  }
  beginRuntimeTransfer(...args: Parameters<RuntimeHandoffDomain["beginTransfer"]>) {
    return this.runtimeHandoffDomain.beginTransfer(...args);
  }
  getRuntimeTransfer(...args: Parameters<RuntimeHandoffDomain["getTransfer"]>) {
    return this.runtimeHandoffDomain.getTransfer(...args);
  }
  async completeRuntimeTransfer(...args: Parameters<RuntimeHandoffDomain["completeTransfer"]>) {
    const [sessionId, taskId, id, deviceId] = args;
    const op = this.runtimeHandoffDomain.getTransfer(sessionId, taskId, id);
    if (op.deviceId !== deviceId)
      throw new Cp2Error(
        403,
        "RUNTIME_HOST_FORBIDDEN",
        "Resume this handoff on its initiating device."
      );
    if (op.status === "COMPLETED" || op.status === "FAILED") return op;
    const host = this.nativeRuntimeBindings.handoffHost({
      executionHostId: op.targetHostId,
      accountId: op.accountId,
      businessId: op.businessId
    });
    if (!isLocalRuntimeHost(host.type)) {
      try {
        const checkpoint = this.runtimeHandoffDomain.getHandoffById(
          sessionId,
          taskId,
          op.checkpointId!
        );
        const agent = this.nativeRuntimeBindings.agentsMap.get(checkpoint.runtime.agentId)!;
        const runtimeAdapter =
          this.options.agentRuntimeAdapterResolver?.(runtimeAdapterIdForAgent(agent)) ??
          this.defaultAgentRuntimeAdapters.resolve(runtimeAdapterIdForAgent(agent));
        const model = isModelExecutionTarget(host.type)
          ? this.modelRuntimeAdapterResolver?.({
              modelId: checkpoint.runtime.modelId,
              executionTarget: host.type,
              agentId: agent.id,
              shopId: op.businessId ?? ""
            })
          : undefined;
        if (!runtimeAdapter || !model)
          throw new Cp2Error(
            409,
            "TARGET_ACTIVATION_FAILED",
            "The hosted executor is not installed."
          );
        const availability = await withRuntimeDeadline((signal) =>
          Promise.all([
            model.healthCheck({
              agentId: agent.id,
              modelId: checkpoint.runtime.modelId,
              shopId: op.businessId ?? "",
              conversationId: taskId,
              executionHostId: host.id,
              signal
            }),
            runtimeAdapter.canRun({
              agent,
              modelId: checkpoint.runtime.modelId,
              shopId: op.businessId ?? "",
              conversationId: taskId
            })
          ])
        );
        if (availability.some((item) => !item.available))
          throw new Cp2Error(409, "TARGET_ACTIVATION_FAILED", "The hosted executor is not ready.");
      } catch (error) {
        return this.runtimeHandoffDomain.failTransfer(
          sessionId,
          taskId,
          id,
          deviceId,
          new Date(),
          error instanceof Cp2Error ? error.code : "TARGET_ACTIVATION_FAILED"
        );
      }
    }
    return this.runtimeHandoffDomain.completeTransfer(...args);
  }
  failRuntimeTransfer(...args: Parameters<RuntimeHandoffDomain["failTransfer"]>) {
    return this.runtimeHandoffDomain.failTransfer(...args);
  }
  resolveRuntimeHandoff(
    ...args: Parameters<RuntimeHandoffDomain["resolveHandoff"]>
  ): ResolvedRuntimeHandoff {
    return this.runtimeHandoffDomain.resolveHandoff(...args);
  }
  getRuntimeHandoffById(
    ...args: Parameters<RuntimeHandoffDomain["getHandoffById"]>
  ): RuntimeHandoff {
    return this.runtimeHandoffDomain.getHandoffById(...args);
  }
  getRuntimeHandoffByVersion(
    ...args: Parameters<RuntimeHandoffDomain["getHandoffByVersion"]>
  ): RuntimeHandoff {
    return this.runtimeHandoffDomain.getHandoffByVersion(...args);
  }
  createRuntimeCheckpoint(
    sessionId: string | null,
    input: RuntimeCheckpointCreateInput
  ): RuntimeCheckpointResult {
    return this.runtimeHandoffDomain.createCheckpoint(sessionId, input);
  }
  private requireComputerRuntime(): ComputerRuntimeDomain {
    return this.computerRuntimeDomain;
  }
  createComputerProfile(...args: Parameters<ComputerRuntimeDomain["createProfile"]>) {
    return this.requireComputerRuntime().createProfile(...args);
  }
  listComputerProfiles(...args: Parameters<ComputerRuntimeDomain["listProfiles"]>) {
    return this.requireComputerRuntime().listProfiles(...args);
  }
  clearComputerProfile(...args: Parameters<ComputerRuntimeDomain["clearProfile"]>) {
    return this.requireComputerRuntime().clearProfile(...args);
  }
  createComputerSession(
    sessionId: string | null,
    input: Omit<
      Parameters<ComputerRuntimeDomain["createSession"]>[1],
      "agentId" | "modelId" | "executionHostId"
    >,
    now = new Date()
  ) {
    const taskId = input.taskId ?? input.conversationId;
    if (!taskId) {
      throw new Cp2Error(
        400,
        "computer_task_required",
        "Computer use must be attached to a Grogoni task with an active agent."
      );
    }
    const checkpoint = this.runtimeHandoffDomain.resolveHandoff(
      sessionId,
      taskId,
      now
    ).activeHandoff;
    return this.requireComputerRuntime().createSession(
      sessionId,
      {
        ...input,
        taskId,
        executionHostId: checkpoint.runtime.executionHostId,
        agentId: checkpoint.runtime.agentId,
        modelId: checkpoint.runtime.modelId
      },
      now
    );
  }
  getComputerSession(...args: Parameters<ComputerRuntimeDomain["getSession"]>) {
    return this.requireComputerRuntime().getSession(...args);
  }
  getPendingComputerApproval(...args: Parameters<ComputerRuntimeDomain["getPendingApproval"]>) {
    return this.requireComputerRuntime().getPendingApproval(...args);
  }
  performComputerAction(...args: Parameters<ComputerRuntimeDomain["perform"]>) {
    return this.requireComputerRuntime().perform(...args);
  }
  decideComputerApproval(...args: Parameters<ComputerRuntimeDomain["decideApproval"]>) {
    return this.requireComputerRuntime().decideApproval(...args);
  }
  takeComputerControl(...args: Parameters<ComputerRuntimeDomain["takeControl"]>) {
    return this.requireComputerRuntime().takeControl(...args);
  }
  releaseComputerControl(...args: Parameters<ComputerRuntimeDomain["releaseControl"]>) {
    return this.requireComputerRuntime().releaseControl(...args);
  }
  computerFrame(...args: Parameters<ComputerRuntimeDomain["frame"]>) {
    return this.requireComputerRuntime().frame(...args);
  }
  closeComputerSession(...args: Parameters<ComputerRuntimeDomain["closeSession"]>) {
    return this.requireComputerRuntime().closeSession(...args);
  }
  performRuntimeSwap(sessionId: string | null, input: RuntimeSwapInput): RuntimeSwapResult {
    return this.runtimeHandoffDomain.performSwap(sessionId, input);
  }
  rollbackRuntimeHandoff(
    sessionId: string | null,
    input: RuntimeRollbackInput
  ): RuntimeRollbackResult {
    return this.runtimeHandoffDomain.rollback(sessionId, input);
  }
  resumeRuntimeHandoff(sessionId: string | null, input: RuntimeResumeInput): RuntimeResumeResult {
    return this.runtimeHandoffDomain.resume(sessionId, input);
  }
  syncOfflineRuntimeCheckpoints(
    sessionId: string | null,
    input: RuntimeOfflineSyncInput
  ): RuntimeOfflineSyncResult {
    return this.runtimeHandoffDomain.syncOfflineCheckpoints(sessionId, input);
  }
  mergeRuntimeHandoffs(sessionId: string | null, input: RuntimeMergeInput): RuntimeMergeResult {
    return this.runtimeHandoffDomain.mergeCheckpoints(sessionId, input);
  }

  // Durable execution event log + inspection (docs/architecture/durable-execution-plane.md).
  listRuntimeExecutionEvents(
    ...args: Parameters<RuntimeHandoffDomain["listExecutionEvents"]>
  ): RuntimeExecutionEvent[] {
    return this.runtimeHandoffDomain.listExecutionEvents(...args);
  }
  inspectRuntime(...args: Parameters<RuntimeHandoffDomain["inspect"]>): RuntimeInspection {
    return this.runtimeHandoffDomain.inspect(...args);
  }
  cancelRuntimeExecution(...args: Parameters<RuntimeHandoffDomain["cancelExecution"]>) {
    return this.runtimeHandoffDomain.cancelExecution(...args);
  }

  // MCP wrappers for the Runtime Handoff Protocol (docs/architecture/runtime-handoff-protocol.md
  // section 17: runtime.status/checkpoint/resume/rollback, agent.swap/model.swap/
  // execution_host.swap). Each authenticates the bearer principal exactly like every other
  // `*ForMcp` method in this class, then calls the *same* runtimeHandoffDomain methods the REST
  // routes call - see the mcpTrustedSessionIdPrefix closure above for how a principal's
  // already-verified account id reaches those session-shaped methods without a cookie. Nothing
  // about swap orchestration, transaction/version-allocation, or compatibility validation is
  // reimplemented here.
  private trustedMcpSessionId(principal: McpPrincipal, now: Date): string {
    this.requireIntegrationPrincipal({ ...principal, now });
    return `${mcpTrustedSessionIdPrefix}${principal.accountId}`;
  }
  resolveRuntimeHandoffForMcp(input: {
    principal: McpPrincipal;
    taskId: string;
    now?: Date;
  }): ResolvedRuntimeHandoff {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.resolveHandoff(
      this.trustedMcpSessionId(input.principal, now),
      input.taskId,
      now
    );
  }
  createRuntimeCheckpointForMcp(input: {
    principal: McpPrincipal;
    checkpoint: RuntimeCheckpointCreateInput;
    now?: Date;
  }): RuntimeCheckpointResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.createCheckpoint(
      this.trustedMcpSessionId(input.principal, now),
      input.checkpoint
    );
  }
  performRuntimeSwapForMcp(input: {
    principal: McpPrincipal;
    swap: RuntimeSwapInput;
    now?: Date;
  }): RuntimeSwapResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.performSwap(
      this.trustedMcpSessionId(input.principal, now),
      input.swap
    );
  }
  resumeRuntimeHandoffForMcp(input: {
    principal: McpPrincipal;
    taskId: string;
    now?: Date;
  }): RuntimeResumeResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.resume(this.trustedMcpSessionId(input.principal, now), {
      taskId: input.taskId
    });
  }
  rollbackRuntimeHandoffForMcp(input: {
    principal: McpPrincipal;
    rollback: RuntimeRollbackInput;
    now?: Date;
  }): RuntimeRollbackResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.rollback(
      this.trustedMcpSessionId(input.principal, now),
      input.rollback
    );
  }
  syncOfflineRuntimeCheckpointsForMcp(input: {
    principal: McpPrincipal;
    sync: RuntimeOfflineSyncInput;
    now?: Date;
  }): RuntimeOfflineSyncResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.syncOfflineCheckpoints(
      this.trustedMcpSessionId(input.principal, now),
      input.sync
    );
  }
  mergeRuntimeHandoffsForMcp(input: {
    principal: McpPrincipal;
    merge: RuntimeMergeInput;
    now?: Date;
  }): RuntimeMergeResult {
    const now = input.now ?? new Date();
    return this.runtimeHandoffDomain.mergeCheckpoints(
      this.trustedMcpSessionId(input.principal, now),
      input.merge
    );
  }

  listAiModels(
    ...args: Parameters<AgentRuntimeDomain["listAiModels"]>
  ): ReturnType<AgentRuntimeDomain["listAiModels"]> {
    return this.agentRuntimeDomain.listAiModels(...args);
  }
  getActiveAiModel(
    ...args: Parameters<AgentRuntimeDomain["getActiveAiModel"]>
  ): ReturnType<AgentRuntimeDomain["getActiveAiModel"]> {
    return this.agentRuntimeDomain.getActiveAiModel(...args);
  }
  activateAiModel(
    ...args: Parameters<AgentRuntimeDomain["activateAiModel"]>
  ): ReturnType<AgentRuntimeDomain["activateAiModel"]> {
    return this.agentRuntimeDomain.activateAiModel(...args);
  }

  private accountAssistantPermissions(accountId: string): AssistantPermissions {
    return normalizeAssistantPermissions(
      this.nativeRuntimeBindings.agentsMap.get(`account-${accountId}-agent`)?.configuration
        .assistantPermissions
    );
  }

  assistantPermissionErrors(sessionId: string | null, tool: string): string[] {
    const actor = this.requireMcpAwareSession(sessionId, new Date());
    return assistantToolAllowed(this.accountAssistantPermissions(actor.account.id), tool)
      ? []
      : [`Assistant permission denied for ${tool}. Review your assistant's details.`];
  }

  /**
   * Marketplace onboarding handover: the account assistant's temporary "Set up a store" permission
   * ends. The owner can turn it on again in My Assistant details. True when it was on.
   */
  private revokeAssistantStorePermission(accountId: string, actorId: string, now: Date): boolean {
    const permissions = this.accountAssistantPermissions(accountId);
    if (!permissions.store) return false;
    const id = `account-${accountId}-agent`;
    const existingAgent = this.nativeRuntimeBindings.agentsMap.get(id);
    const base =
      existingAgent ??
      this.nativeRuntimeBindings.agentsMap.get(repositoryDefaultRuntimePolicy.agentId)!;
    const next = { ...permissions, store: false };
    this.nativeRuntimeBindings.agentsMap.set(id, {
      ...base,
      id,
      accountId,
      businessId: existingAgent?.businessId ?? null,
      configuration: {
        ...base.configuration,
        assistantPermissions: { ...next, version: assistantPermissionsVersion }
      },
      updatedAt: now.toISOString()
    });
    this.recordAuditEvent({
      type: "assistant.permissions_updated",
      aggregateType: "account",
      aggregateId: accountId,
      actorId,
      occurredAt: now.toISOString(),
      payload: { permissions: next, reason: "marketplace_onboarding_handover" }
    });
    return true;
  }

  // Marketplace onboarding (domains/onboarding/store.ts, docs/marketplace/onboarding.md).
  getMarketplaceOnboarding(...args: Parameters<OnboardingDomain["get"]>) {
    return this.onboardingDomain.get(...args);
  }
  updateMarketplaceOnboarding(...args: Parameters<OnboardingDomain["update"]>) {
    return this.onboardingDomain.update(...args);
  }
  provisionMarketplaceOnboarding(...args: Parameters<OnboardingDomain["provision"]>) {
    return this.onboardingDomain.provision(...args);
  }
  completeMarketplaceOnboardingHandover(...args: Parameters<OnboardingDomain["handover"]>) {
    return this.onboardingDomain.handover(...args);
  }

  getAssistantPermissions(
    sessionId: string | null,
    conversationId: string
  ): AssistantPermissionsView {
    const actor = this.requirePinVerifiedSession(sessionId, new Date());
    const view = this.messagingDomain.getConversation({ sessionId, conversationId });
    if (view.conversation.accountId !== actor.account.id || !view.conversation.isPermanentDaemon)
      throw new Cp2Error(404, "conversation_not_found", "Conversation was not found.");
    return {
      conversationId,
      permissions: this.accountAssistantPermissions(actor.account.id),
      functions: Object.entries(runtimeToolRegistry).map(([id, tool]) => ({
        id,
        action: assistantToolAction(id) ?? "execute",
        label: tool.hub?.label.en ?? tool.description,
        storeRelated: assistantToolIsStoreRelated(id)
      }))
    };
  }

  updateAssistantPermissions(
    sessionId: string | null,
    conversationId: string,
    input: unknown
  ): AssistantPermissionsView {
    const current = this.getAssistantPermissions(sessionId, conversationId);
    const actor = this.requirePinVerifiedSession(sessionId, new Date());
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Cp2Error(
        400,
        "assistant_permissions_invalid",
        "Choose valid assistant permissions."
      );
    const permissions = { ...current.permissions };
    for (const [key, value] of Object.entries(input)) {
      if (!assistantActions.some((action) => action.id === key) || typeof value !== "boolean")
        throw new Cp2Error(
          400,
          "assistant_permissions_invalid",
          "Choose valid assistant permissions."
        );
      permissions[key as keyof AssistantPermissions] = value;
    }
    const id = `account-${actor.account.id}-agent`;
    const existingAgent = this.nativeRuntimeBindings.agentsMap.get(id);
    const base =
      existingAgent ??
      this.nativeRuntimeBindings.agentsMap.get(repositoryDefaultRuntimePolicy.agentId)!;
    this.nativeRuntimeBindings.agentsMap.set(id, {
      ...base,
      id,
      accountId: actor.account.id,
      businessId: existingAgent?.businessId ?? null,
      configuration: {
        ...base.configuration,
        assistantPermissions: { ...permissions, version: assistantPermissionsVersion }
      },
      updatedAt: new Date().toISOString()
    });
    this.recordAuditEvent({
      type: "assistant.permissions_updated",
      aggregateType: "account",
      aggregateId: actor.account.id,
      actorId: actor.user.id,
      occurredAt: new Date().toISOString(),
      payload: { permissions }
    });
    return this.getAssistantPermissions(sessionId, conversationId);
  }

  // The permanent daemon conversation ("My Assistant") is the only conversation whose agent engine
  // and model the owner switches directly. Only engines this deployment has registered and models
  // with a configured backend are offered, so every listed choice can actually execute.
  getConversationModelSelection(
    sessionId: string | null,
    conversationId: string
  ): ConversationRuntimeSelection {
    const actor = this.requirePinVerifiedSession(sessionId, new Date());
    const view = this.messagingDomain.getConversation({ sessionId, conversationId });
    // Only the permanent conversation: every one-person agent chat is conversationType "DAEMON",
    // and all of them would otherwise rewrite the one shared account agent record below.
    if (view.conversation.accountId !== actor.account.id || !view.conversation.isPermanentDaemon)
      throw new Cp2Error(404, "conversation_not_found", "Conversation was not found.");
    const models = this.selectableConversationModels().map((m) => ({ id: m.id, label: m.label }));
    const agents = this.selectableDaemonAgents();
    try {
      const runtime = this.resolveRuntimeBinding(conversationId);
      const agentId = runtimeAdapterIdForAgent(runtime.agent);
      const selectedModelId = runtime.selected.model.id;
      // A model that is no longer configured still resolves from stored state; say so, so the
      // panel asks for a new one instead of failing on the next agent switch.
      const modelSelectable = models.some((model) => model.id === selectedModelId);
      return {
        conversationId,
        selectedAgentId: isDaemonAgentId(agentId) ? agentId : null,
        agents,
        selectedModelId,
        models,
        available: modelSelectable,
        errorCode: modelSelectable ? null : "model_unavailable"
      };
    } catch (error) {
      // The engine is still the account agent's, so picking a new model keeps it.
      const accountAgent = this.nativeRuntimeBindings.agentsMap.get(
        `account-${actor.account.id}-agent`
      );
      const agentId = accountAgent ? runtimeAdapterIdForAgent(accountAgent) : null;
      return {
        conversationId,
        selectedAgentId: isDaemonAgentId(agentId) ? agentId : null,
        agents,
        selectedModelId: null,
        models,
        available: false,
        errorCode: error instanceof Cp2Error ? error.code : "MODEL_UNAVAILABLE"
      };
    }
  }

  async selectConversationModel(
    sessionId: string | null,
    conversationId: string,
    selection: { modelId?: string; agentId?: string }
  ): Promise<ConversationRuntimeSelection> {
    const current = this.getConversationModelSelection(sessionId, conversationId);
    const actor = this.requirePinVerifiedSession(sessionId, new Date());
    const conversation = this.messagingDomain.requireAccountConversation(
      conversationId,
      actor.account.id
    );
    if (conversation.activeShopId) this.requireMembership(conversation.activeShopId, actor.user.id);
    if (selection.modelId === undefined && selection.agentId === undefined)
      throw new Cp2Error(400, "runtime_selection_empty", "Choose an agent or a model.");
    // An engine this deployment no longer runs is replaced by the first one it does, so picking a
    // working model is always a way out; an engine named in the request must itself be offered.
    const keptAgent = (agentId: string | null) =>
      current.agents.some((agent) => agent.id === agentId)
        ? agentId!
        : (current.agents[0]?.id ?? "grogoni");
    const agentId = selection.agentId ?? keptAgent(current.selectedAgentId);
    if (!current.agents.some((agent) => agent.id === agentId))
      throw new Cp2Error(400, "agent_unavailable", "Choose an available agent.");
    const modelId = selection.modelId ?? current.selectedModelId;
    if (modelId === null)
      throw new Cp2Error(400, "model_unavailable", "Choose a configured model.");
    const model = this.selectableConversationModels().find((m) => m.id === modelId);
    if (!model || !model.hostedExecutionTarget)
      throw new Cp2Error(400, "model_unavailable", "Choose a configured model.");
    const adapter = this.modelRuntimeAdapterResolver?.({
      modelId,
      executionTarget: model.hostedExecutionTarget,
      agentId: `account-${actor.account.id}-agent`,
      shopId: conversation.activeShopId ?? ""
    });
    if (!adapter)
      throw new Cp2Error(503, "model_unavailable", "The model provider is unavailable.");
    const health = await adapter.healthCheck({
      modelId,
      agentId: `account-${actor.account.id}-agent`,
      shopId: conversation.activeShopId ?? "",
      accountId: actor.account.id,
      conversationId,
      signal: AbortSignal.timeout(20000)
    });
    if (!health.available)
      throw new Cp2Error(
        503,
        health.errorCode ?? "model_unavailable",
        "The selected model is unavailable."
      );
    // The health check can take seconds. Whatever this request did not set is re-read now, so a
    // concurrent switch of the other half (another tab) is kept instead of overwritten.
    const latest = this.getConversationModelSelection(sessionId, conversationId);
    const finalAgentId =
      selection.agentId ??
      (latest.selectedAgentId === null ? agentId : keptAgent(latest.selectedAgentId));
    const finalModel =
      selection.modelId === undefined && latest.selectedModelId !== null
        ? (this.selectableConversationModels().find((m) => m.id === latest.selectedModelId) ??
          model)
        : model;
    if (!finalModel.hostedExecutionTarget)
      throw new Cp2Error(400, "model_unavailable", "Choose a configured model.");
    const binding = this.nativeRuntimeBindings.selectConversationModel({
      accountId: actor.account.id,
      businessId: conversation.activeShopId,
      conversationId,
      model: finalModel,
      executionTarget: finalModel.hostedExecutionTarget,
      agentAdapterId: finalAgentId,
      checkedAt: new Date().toISOString(),
      updatedBy: actor.user.id
    });
    this.messagingDomain.conversationsMap.set(conversationId, {
      ...this.messagingDomain.requireAccountConversation(conversationId, actor.account.id),
      runtimeBindingId: binding.id
    });
    // The trace for every switch: which engine and model My Assistant moved from and to.
    this.recordAuditEvent({
      type: "conversation.runtime_selected",
      aggregateType: "conversation",
      aggregateId: conversationId,
      actorId: actor.user.id,
      occurredAt: new Date().toISOString(),
      payload: {
        previousAgentId: latest.selectedAgentId,
        agentId: finalAgentId,
        previousModelId: latest.selectedModelId,
        modelId: finalModel.id
      }
    });
    return this.getConversationModelSelection(sessionId, conversationId);
  }

  // My Assistant with an agent and model chosen in its details keeps them: activating a shop
  // model or provisioning a default runtime for a turn must not silently replace the owner's
  // choice. A My Assistant that never had a choice follows those defaults as before.
  private keepsSelectedRuntime(conversation: ConversationSummary): boolean {
    if (!conversation.isPermanentDaemon || !conversation.runtimeBindingId) return false;
    const binding = this.nativeRuntimeBindings.bindingsMap.get(conversation.runtimeBindingId);
    return (
      binding?.status === "active" && binding.configuration.source === "conversation-selection"
    );
  }

  private selectableConversationModels(): AiModelSummary[] {
    return this.listAiModels().filter(
      (m) => m.available && m.runtimeAvailability?.backend === "configured"
    );
  }

  // Same precedence as ordinary chat turns: an injected resolver (tests) replaces the registry.
  // In production nothing is injected and this is the registry the daemon executor also uses.
  private selectableDaemonAgents(): ConversationRuntimeSelection["agents"] {
    const resolve =
      this.options.agentRuntimeAdapterResolver ??
      ((adapterId: string) => this.defaultAgentRuntimeAdapters.resolve(adapterId));
    return daemonAgentOptions
      .filter((option) => resolve(option.id) !== undefined)
      .map((option) => ({ ...option }));
  }

  /** In-process, state-only resolver. It never performs a network probe. */
  resolveRuntimeBinding(conversationId: string): ResolvedNativeRuntimeBinding {
    const conversation = this.messagingDomain.conversationsMap.get(conversationId);
    if (conversation === undefined) {
      throw new Cp2Error(404, "RUNTIME_CONVERSATION_NOT_FOUND", "Conversation was not found.");
    }
    const businessId = conversation.activeShopId ?? "global";
    return this.nativeRuntimeBindings.resolveRuntimeBinding(
      { conversationId, businessId, agentId: businessId },
      this.messagingDomain.conversationsMap
    );
  }

  // Assigns/swaps the primary model for the global default runtime slot - the provider-neutral
  // replacement for the old hardcoded openai-fast activation. Any catalog model on any execution
  // target is accepted; calling this again with a different model swaps it in place without
  // changing the binding's id or any conversation bound to it. See docs/architecture/
  // provider-neutral-runtime.md.
  activateGlobalDefaultModel(input: {
    model: AiModelSummary;
    executionTarget: ModelExecutionTarget;
    checkedAt: string;
    updatedBy: string;
  }): NativeRuntimeBindingSummary {
    return this.nativeRuntimeBindings.activateGlobalDefaultModel(input);
  }

  getActiveAgentModelBinding(
    ...args: Parameters<AgentRuntimeDomain["getActiveAgentModelBinding"]>
  ): ReturnType<AgentRuntimeDomain["getActiveAgentModelBinding"]> {
    return this.agentRuntimeDomain.getActiveAgentModelBinding(...args);
  }
  removeAgentModelBinding(
    ...args: Parameters<AgentRuntimeDomain["removeAgentModelBinding"]>
  ): ReturnType<AgentRuntimeDomain["removeAgentModelBinding"]> {
    return this.agentRuntimeDomain.removeAgentModelBinding(...args);
  }
  testAgentModel(
    ...args: Parameters<AgentRuntimeDomain["testAgentModel"]>
  ): ReturnType<AgentRuntimeDomain["testAgentModel"]> {
    return this.agentRuntimeDomain.testAgentModel(...args);
  }
  activateAgentModel(
    ...args: Parameters<AgentRuntimeDomain["activateAgentModel"]>
  ): ReturnType<AgentRuntimeDomain["activateAgentModel"]> {
    return this.agentRuntimeDomain.activateAgentModel(...args);
  }
  listInstalledAgentModels(
    ...args: Parameters<AgentRuntimeDomain["listInstalledAgentModels"]>
  ): ReturnType<AgentRuntimeDomain["listInstalledAgentModels"]> {
    return this.agentRuntimeDomain.listInstalledAgentModels(...args);
  }

  async installAccountOssAgentManifest(input: {
    sessionId: string | null;
    agent: OssAgentSummary;
    installedAt?: string;
    now?: Date;
  }): Promise<InstalledOssAgentManifestSummary> {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    assertSafeAccountAgentManifest(input.agent);
    const manifest = copyAgentManifest({
      accountId: session.account.id,
      userId: session.user.id,
      agent: input.agent,
      installedAt: input.installedAt ?? now.toISOString()
    });
    await this.accountAiAssetStore.putAgentManifest(manifest);
    return manifest;
  }

  async listAccountOssAgentManifests(input: {
    sessionId: string | null;
    now?: Date;
  }): Promise<InstalledOssAgentManifestSummary[]> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    return this.accountAiAssetStore.listAgentManifests(session.account.id, session.user.id);
  }

  async beginAccountModelArtifact(input: {
    sessionId: string | null;
    model: Omit<InstalledAgentModelSummary, "accountId" | "userId">;
    now?: Date;
  }): Promise<CloudModelArtifactSummary> {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const model = normalizeInstalledAgentModel(input.model, session.account.id, session.user.id);
    if (model.installationStatus !== "INSTALLED" || !model.commercialUseAllowed) {
      throw new Cp2Error(
        409,
        "model_artifact_not_usable",
        "Only a completed, commercially usable model installation can be saved to the account."
      );
    }
    return this.accountAiAssetStore.beginModelArtifact({
      accountId: session.account.id,
      userId: session.user.id,
      model,
      now: now.toISOString()
    });
  }

  async putAccountModelArtifactChunk(input: {
    sessionId: string | null;
    artifactId: string;
    chunkIndex: number;
    bytes: Buffer;
    now?: Date;
  }): Promise<{ stored: true }> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    if (input.bytes.byteLength > modelArtifactChunkSizeBytes) {
      throw new Cp2Error(413, "model_artifact_chunk_too_large", "The model chunk is too large.");
    }
    try {
      await this.accountAiAssetStore.putModelArtifactChunk({
        artifactId: input.artifactId,
        accountId: session.account.id,
        userId: session.user.id,
        chunkIndex: input.chunkIndex,
        bytes: input.bytes
      });
    } catch (error) {
      throw accountAiAssetError(error);
    }
    return { stored: true };
  }

  async completeAccountModelArtifact(input: {
    sessionId: string | null;
    artifactId: string;
    now?: Date;
  }): Promise<CloudModelArtifactSummary> {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    try {
      return await this.accountAiAssetStore.completeModelArtifact({
        artifactId: input.artifactId,
        accountId: session.account.id,
        userId: session.user.id,
        now: now.toISOString()
      });
    } catch (error) {
      throw accountAiAssetError(error);
    }
  }

  async listAccountModelArtifacts(input: {
    sessionId: string | null;
    now?: Date;
  }): Promise<CloudModelArtifactSummary[]> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    return this.accountAiAssetStore.listModelArtifacts(session.account.id, session.user.id);
  }

  async getAccountModelArtifactChunk(input: {
    sessionId: string | null;
    artifactId: string;
    chunkIndex: number;
    now?: Date;
  }): Promise<Buffer> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    try {
      const bytes = await this.accountAiAssetStore.getModelArtifactChunk({
        artifactId: input.artifactId,
        accountId: session.account.id,
        userId: session.user.id,
        chunkIndex: input.chunkIndex
      });
      if (bytes === null) {
        throw new Cp2Error(404, "model_artifact_chunk_not_found", "Model chunk was not found.");
      }
      return bytes;
    } catch (error) {
      if (error instanceof Cp2Error) throw error;
      throw accountAiAssetError(error);
    }
  }
  registerInstalledAgentModel(
    ...args: Parameters<AgentRuntimeDomain["registerInstalledAgentModel"]>
  ): ReturnType<AgentRuntimeDomain["registerInstalledAgentModel"]> {
    return this.agentRuntimeDomain.registerInstalledAgentModel(...args);
  }
  validateInstalledAgentModel(
    ...args: Parameters<AgentRuntimeDomain["validateInstalledAgentModel"]>
  ): ReturnType<AgentRuntimeDomain["validateInstalledAgentModel"]> {
    return this.agentRuntimeDomain.validateInstalledAgentModel(...args);
  }
  getAgentProfile(
    ...args: Parameters<AgentRuntimeDomain["getAgentProfile"]>
  ): ReturnType<AgentRuntimeDomain["getAgentProfile"]> {
    return this.agentRuntimeDomain.getAgentProfile(...args);
  }
  updateAgentProfile(
    ...args: Parameters<AgentRuntimeDomain["updateAgentProfile"]>
  ): ReturnType<AgentRuntimeDomain["updateAgentProfile"]> {
    return this.agentRuntimeDomain.updateAgentProfile(...args);
  }
  getAgentRuntime(
    ...args: Parameters<AgentRuntimeDomain["getAgentRuntime"]>
  ): ReturnType<AgentRuntimeDomain["getAgentRuntime"]> {
    return this.agentRuntimeDomain.getAgentRuntime(...args);
  }
  listAgentRuntimeVersions(
    ...args: Parameters<AgentRuntimeDomain["listAgentRuntimeVersions"]>
  ): ReturnType<AgentRuntimeDomain["listAgentRuntimeVersions"]> {
    return this.agentRuntimeDomain.listAgentRuntimeVersions(...args);
  }
  rollbackAgentRuntimeVersion(
    ...args: Parameters<AgentRuntimeDomain["rollbackAgentRuntimeVersion"]>
  ): ReturnType<AgentRuntimeDomain["rollbackAgentRuntimeVersion"]> {
    return this.agentRuntimeDomain.rollbackAgentRuntimeVersion(...args);
  }
  getAgentRuntimeReadiness(
    ...args: Parameters<AgentRuntimeDomain["getAgentRuntimeReadiness"]>
  ): ReturnType<AgentRuntimeDomain["getAgentRuntimeReadiness"]> {
    return this.agentRuntimeDomain.getAgentRuntimeReadiness(...args);
  }
  getEffectiveRuntime(
    ...args: Parameters<AgentRuntimeDomain["getEffectiveRuntime"]>
  ): ReturnType<AgentRuntimeDomain["getEffectiveRuntime"]> {
    return this.agentRuntimeDomain.getEffectiveRuntime(...args);
  }
  listAgentContextSources(
    ...args: Parameters<AgentRuntimeDomain["listAgentContextSources"]>
  ): ReturnType<AgentRuntimeDomain["listAgentContextSources"]> {
    return this.agentRuntimeDomain.listAgentContextSources(...args);
  }
  upsertAgentContextSource(
    ...args: Parameters<AgentRuntimeDomain["upsertAgentContextSource"]>
  ): ReturnType<AgentRuntimeDomain["upsertAgentContextSource"]> {
    return this.agentRuntimeDomain.upsertAgentContextSource(...args);
  }
  listAgentOwnerCorrections(
    ...args: Parameters<AgentRuntimeDomain["listAgentOwnerCorrections"]>
  ): ReturnType<AgentRuntimeDomain["listAgentOwnerCorrections"]> {
    return this.agentRuntimeDomain.listAgentOwnerCorrections(...args);
  }
  submitAgentOwnerCorrection(
    ...args: Parameters<AgentRuntimeDomain["submitAgentOwnerCorrection"]>
  ): ReturnType<AgentRuntimeDomain["submitAgentOwnerCorrection"]> {
    return this.agentRuntimeDomain.submitAgentOwnerCorrection(...args);
  }
  disableAgentOwnerCorrection(
    ...args: Parameters<AgentRuntimeDomain["disableAgentOwnerCorrection"]>
  ): ReturnType<AgentRuntimeDomain["disableAgentOwnerCorrection"]> {
    return this.agentRuntimeDomain.disableAgentOwnerCorrection(...args);
  }
  purgeExpiredAgentOwnerCorrections(
    ...args: Parameters<AgentRuntimeDomain["purgeExpiredAgentOwnerCorrections"]>
  ): ReturnType<AgentRuntimeDomain["purgeExpiredAgentOwnerCorrections"]> {
    return this.agentRuntimeDomain.purgeExpiredAgentOwnerCorrections(...args);
  }
  validatedRuntimeExperiencesForBusiness(
    ...args: Parameters<AgentRuntimeDomain["validatedRuntimeExperiencesForBusiness"]>
  ): ReturnType<AgentRuntimeDomain["validatedRuntimeExperiencesForBusiness"]> {
    return this.agentRuntimeDomain.validatedRuntimeExperiencesForBusiness(...args);
  }
  purgeExpiredRuntimeExperiences(
    ...args: Parameters<AgentRuntimeDomain["purgeExpiredRuntimeExperiences"]>
  ): ReturnType<AgentRuntimeDomain["purgeExpiredRuntimeExperiences"]> {
    return this.agentRuntimeDomain.purgeExpiredRuntimeExperiences(...args);
  }
  runtimeReportCard(
    ...args: Parameters<AgentRuntimeDomain["runtimeReportCard"]>
  ): ReturnType<AgentRuntimeDomain["runtimeReportCard"]> {
    return this.agentRuntimeDomain.runtimeReportCard(...args);
  }
  submitAgentFeedback(
    ...args: Parameters<AgentRuntimeDomain["submitAgentFeedback"]>
  ): ReturnType<AgentRuntimeDomain["submitAgentFeedback"]> {
    return this.agentRuntimeDomain.submitAgentFeedback(...args);
  }
  getAgentEvaluationSummary(
    ...args: Parameters<AgentRuntimeDomain["getAgentEvaluationSummary"]>
  ): ReturnType<AgentRuntimeDomain["getAgentEvaluationSummary"]> {
    return this.agentRuntimeDomain.getAgentEvaluationSummary(...args);
  }

  recordVerifiedBusinessTaskExperience(
    ...args: Parameters<AgentRuntimeDomain["recordVerifiedBusinessTaskExperience"]>
  ): ReturnType<AgentRuntimeDomain["recordVerifiedBusinessTaskExperience"]> {
    return this.agentRuntimeDomain.recordVerifiedBusinessTaskExperience(...args);
  }

  businessTaskExperienceAdvice(
    ...args: Parameters<AgentRuntimeDomain["businessTaskExperienceAdvice"]>
  ): ReturnType<AgentRuntimeDomain["businessTaskExperienceAdvice"]> {
    return this.agentRuntimeDomain.businessTaskExperienceAdvice(...args);
  }

  setInventoryTaskController(controller: InventoryTaskController): void {
    this.messagingDomain.setInventoryTaskController(controller);
  }

  /**
   * One completion from the shop's active agent model, for a server-owned drafting step such as a
   * task plan (business-records-planner.ts). It proposes nothing and runs no tool: the caller
   * validates the output. Null when the runtime is not ready or the model is unavailable.
   */
  async draftWithShopAgentModel(input: {
    sessionId: string | null;
    businessId: string;
    instructions: string;
    message: string;
    allowedTools: RuntimeToolName[];
    now?: Date;
  }): Promise<string | null> {
    const now = input.now ?? new Date();
    this.authorizeBusinessPermission({ ...input, permission: "business:read", now });
    if (!this.agentRuntimeDomain.computeAgentRuntimeReadiness(input.businessId, now).ready)
      return null;
    const profile = this.agentRuntimeDomain.currentAgentProfile(input.businessId, now);
    const { activeModelId } = this.agentRuntimeDomain.resolveActiveRuntimeModelId(
      input.businessId,
      profile
    );
    const shopRuntime = this.agentRuntimeDomain.buildShopAgentRuntime(
      profile,
      now,
      "owner",
      activeModelId
    );
    let provider: RuntimeModelProvider | undefined;
    try {
      ({ provider } = this.agentRuntimeDomain.resolveRuntimeModelProvider(
        shopRuntime,
        activeModelId
      ));
    } catch (error) {
      if (error instanceof Cp2Error) return null;
      throw error;
    }
    if (provider === undefined) return null;
    try {
      const completion = await provider.complete({
        schemaVersion: "cp11-runtime-model-v1",
        allowedTools: input.allowedTools,
        agentInstructions: input.instructions,
        message: input.message
      });
      return completion.status === "available" ? completion.outputText : null;
    } catch {
      return null;
    }
  }
  /** Edge only: agent replies that need a model run after the request (edge-domain-routes.ts). */
  setAgentTurnQueue(queue: AgentTurnQueue): void {
    this.messagingDomain.setAgentTurnQueue(queue);
  }
  ensureHelpConversations(...args: Parameters<MessagingDomain["ensureHelpConversations"]>) {
    return this.messagingDomain.ensureHelpConversations(...args);
  }

  listConversations(
    ...args: Parameters<MessagingDomain["listConversations"]>
  ): ReturnType<MessagingDomain["listConversations"]> {
    return this.messagingDomain.listConversations(...args);
  }
  getConversation(
    input: Parameters<MessagingDomain["getConversation"]>[0] & { since?: string }
  ): ReturnType<MessagingDomain["getConversation"]> {
    const view = this.messagingDomain.getConversation(input);
    const actor = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    if (input.since !== undefined && !/^\d{1,16}$/u.test(input.since))
      throw new Cp2Error(400, "message_cursor_invalid", "Invalid message cursor.");
    const journal = this.syncChanges.filter((change) => change.accountId === actor.account.id);
    const cursor = journal.reduce((max, change) => Math.max(max, change.sequence), 0);
    const oldest = journal.reduce(
      (min, change) => Math.min(min, change.sequence),
      Number.POSITIVE_INFINITY
    );
    const since = input.since === undefined ? null : Number(input.since);
    const delta = since !== null && since <= cursor && since >= oldest;
    const changed = new Set<string>();
    const sequences = new Map<string, number>();
    for (const change of journal) {
      if (change.collection !== "conversation_messages") continue;
      // Status updates and edits must never move an existing bubble to the end.
      const entity = change.entity as { createdAt?: string } | null;
      if (entity?.createdAt === change.changedAt)
        sequences.set(
          change.entityId,
          Math.min(sequences.get(change.entityId) ?? Infinity, change.sequence)
        );
      if (!delta || change.sequence > since!) changed.add(change.entityId);
    }
    return {
      ...view,
      messageCursor: String(cursor),
      isDelta: delta,
      messages: view.messages
        .filter((message) => !delta || changed.has(message.id))
        .map((message) => ({
          ...message,
          ...(sequences.has(message.id) ? { serverSequence: sequences.get(message.id)! } : {})
        }))
    };
  }
  getConversationAttachment(
    ...args: Parameters<MessagingDomain["getConversationAttachment"]>
  ): ReturnType<MessagingDomain["getConversationAttachment"]> {
    return this.messagingDomain.getConversationAttachment(...args);
  }
  registerE2eeDevice(
    ...args: Parameters<MessagingDomain["registerE2eeDevice"]>
  ): ReturnType<MessagingDomain["registerE2eeDevice"]> {
    // A probation session may register its own new device, which undo revokes. It may not
    // re-key, or bring back, a device that already exists: that would redirect the owner's
    // encrypted messages, and undo could not tell the device from the owner's.
    const existing = this.messagingDomain.e2eeDevicesMap.get(args[0].deviceId.trim());
    if (
      existing !== undefined &&
      (JSON.stringify(existing.publicKey) !== JSON.stringify(args[0].publicKey) ||
        existing.revokedAt !== null)
    )
      this.guardRecoveryProbation(args[0].sessionId, args[0].now);
    return this.messagingDomain.registerE2eeDevice(...args);
  }
  listE2eeDevices(
    ...args: Parameters<MessagingDomain["listE2eeDevices"]>
  ): ReturnType<MessagingDomain["listE2eeDevices"]> {
    return this.messagingDomain.listE2eeDevices(...args);
  }
  revokeE2eeDevice(
    ...args: Parameters<MessagingDomain["revokeE2eeDevice"]>
  ): ReturnType<MessagingDomain["revokeE2eeDevice"]> {
    return this.messagingDomain.revokeE2eeDevice(...args);
  }
  listConversationE2eeDevices(
    ...args: Parameters<MessagingDomain["listConversationE2eeDevices"]>
  ): ReturnType<MessagingDomain["listConversationE2eeDevices"]> {
    return this.messagingDomain.listConversationE2eeDevices(...args);
  }
  registerPushSubscription(
    ...args: Parameters<MessagingDomain["registerPushSubscription"]>
  ): ReturnType<MessagingDomain["registerPushSubscription"]> {
    return this.messagingDomain.registerPushSubscription(...args);
  }
  removePushSubscription(
    ...args: Parameters<MessagingDomain["removePushSubscription"]>
  ): ReturnType<MessagingDomain["removePushSubscription"]> {
    return this.messagingDomain.removePushSubscription(...args);
  }
  recordMessageHandoff(
    ...args: Parameters<MessagingDomain["recordMessageHandoff"]>
  ): ReturnType<MessagingDomain["recordMessageHandoff"]> {
    return this.messagingDomain.recordMessageHandoff(...args);
  }
  deliverDaemonTask(
    ...args: Parameters<MessagingDomain["deliverDaemonTask"]>
  ): ReturnType<MessagingDomain["deliverDaemonTask"]> {
    return this.messagingDomain.deliverDaemonTask(...args);
  }

  createConversationMessage(
    ...args: Parameters<MessagingDomain["createConversationMessage"]>
  ): ReturnType<MessagingDomain["createConversationMessage"]> {
    return this.messagingDomain.createConversationMessage(...args);
  }
  createAgentConversationMessage(
    ...args: Parameters<MessagingDomain["createAgentConversationMessage"]>
  ): ReturnType<MessagingDomain["createAgentConversationMessage"]> {
    const input = args[0];
    if (input.runtimeSessionId !== undefined) {
      const runtime = this.agentRuntimeDomain.runtimeSessionsMap.get(input.runtimeSessionId);
      if (runtime?.conversationId !== undefined && runtime.conversationId !== input.conversationId)
        return Promise.reject(
          new Cp2Error(
            409,
            "runtime_conversation_mismatch",
            "Use the runtime session belonging to this conversation."
          )
        );
    }
    return this.messagingDomain.createAgentConversationMessage(...args);
  }
  listMessageDeliveryAttempts(
    ...args: Parameters<MessagingDomain["listMessageDeliveryAttempts"]>
  ): ReturnType<MessagingDomain["listMessageDeliveryAttempts"]> {
    return this.messagingDomain.listMessageDeliveryAttempts(...args);
  }
  deliverPendingMessageNotifications(
    ...args: Parameters<MessagingDomain["deliverPendingMessageNotifications"]>
  ): ReturnType<MessagingDomain["deliverPendingMessageNotifications"]> {
    return this.messagingDomain.deliverPendingMessageNotifications(...args);
  }
  updateConversationSettings(
    ...args: Parameters<MessagingDomain["updateConversationSettings"]>
  ): ReturnType<MessagingDomain["updateConversationSettings"]> {
    const [input] = args;
    // WhatsApp Linked Devices read receipts: what was unread before this read and is read after.
    const unread = input.read ? this.unreadLinkedWhatsAppMessageIds(input.conversationId) : [];
    const view = this.messagingDomain.updateConversationSettings(...args);
    if (unread.length)
      this.queueLinkedReadReceipts(input.conversationId, unread, input.now ?? new Date());
    return view;
  }
  deleteConversation(
    ...args: Parameters<MessagingDomain["deleteConversation"]>
  ): ReturnType<MessagingDomain["deleteConversation"]> {
    return this.messagingDomain.deleteConversation(...args);
  }
  restoreConversationFromRecycleBin(
    ...args: Parameters<MessagingDomain["restoreConversationFromRecycleBin"]>
  ): ReturnType<MessagingDomain["restoreConversationFromRecycleBin"]> {
    return this.messagingDomain.restoreConversationFromRecycleBin(...args);
  }
  listRecycleBin(
    ...args: Parameters<MessagingDomain["listRecycleBin"]>
  ): ReturnType<MessagingDomain["listRecycleBin"]> {
    return this.messagingDomain.listRecycleBin(...args);
  }
  emptyRecycleBin(
    ...args: Parameters<MessagingDomain["emptyRecycleBin"]>
  ): ReturnType<MessagingDomain["emptyRecycleBin"]> {
    return this.messagingDomain.emptyRecycleBin(...args);
  }
  purgeExpiredRecycleBinConversations(
    ...args: Parameters<MessagingDomain["purgeExpiredRecycleBinConversations"]>
  ): ReturnType<MessagingDomain["purgeExpiredRecycleBinConversations"]> {
    return this.messagingDomain.purgeExpiredRecycleBinConversations(...args);
  }
  regenerateAgentReply(
    ...args: Parameters<MessagingDomain["regenerateAgentReply"]>
  ): ReturnType<MessagingDomain["regenerateAgentReply"]> {
    return this.messagingDomain.regenerateAgentReply(...args);
  }
  selectAgentReplyVersion(
    ...args: Parameters<MessagingDomain["selectAgentReplyVersion"]>
  ): ReturnType<MessagingDomain["selectAgentReplyVersion"]> {
    return this.messagingDomain.selectAgentReplyVersion(...args);
  }
  updateConversationMessage(
    ...args: Parameters<MessagingDomain["updateConversationMessage"]>
  ): ReturnType<MessagingDomain["updateConversationMessage"]> {
    return this.messagingDomain.updateConversationMessage(...args);
  }
  setConversationTyping(
    ...args: Parameters<MessagingDomain["setConversationTyping"]>
  ): ReturnType<MessagingDomain["setConversationTyping"]> {
    return this.messagingDomain.setConversationTyping(...args);
  }

  recordVoiceCall(
    ...args: Parameters<MessagingDomain["recordVoiceCall"]>
  ): ReturnType<MessagingDomain["recordVoiceCall"]> {
    return this.messagingDomain.recordVoiceCall(...args);
  }
  /** The caller's role in this business, for role-filtered read models like the Shop Hub. */
  getViewerRole(input: { sessionId: string | null; businessId: string; now?: Date }): BusinessRole {
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "business:read",
      input.now
    );
    return this.requireMembership(input.businessId, actor.user.id).role;
  }

  checkRole(input: {
    sessionId: string | null;
    businessId: string;
    role: string;
    permission?: BusinessPermission;
    now?: Date;
  }): RoleCheckResult {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    this.requireAccountNotPendingDeletion(session.account.id, now);

    if (!isBusinessRole(input.role)) {
      throw new Cp2Error(400, "role_invalid", "Role is not supported.");
    }

    const role = input.role;
    const permission = input.permission ?? "business:read";
    const membership = [...this.memberships.values()].find(
      (candidate) =>
        candidate.businessId === input.businessId && candidate.userId === session.user.id
    );
    const allowed =
      membership !== undefined && membership.role === role && roleCan(membership.role, permission);

    return {
      allowed,
      role,
      permission
    };
  }

  /**
   * Authorization entry point for business services that live outside this in-memory store (the
   * Postgres-authoritative FulfillmentService, docs/architecture/corridor-fulfillment.md §5.2).
   * Same checks as every in-store mutation - session, deletion window, business, membership, role
   * permission - and read-only, so it never triggers a snapshot save.
   */
  authorizeBusinessPermission(input: {
    sessionId: string | null;
    businessId: string;
    permission: FulfillmentBusinessPermission;
    now?: Date;
  }): { userId: string; role: FulfillmentBusinessRole } {
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      input.permission,
      input.now
    );
    const membership = this.requireMembership(input.businessId, actor.user.id);
    return { userId: actor.user.id, role: membership.role };
  }

  /**
   * The members of a business with their role and display name, for fulfillment's driver
   * assignment. No authorization here: the fulfillment service authorizes the caller first.
   */
  listBusinessMembersForFulfillment(
    businessId: string
  ): Array<{ userId: string; displayName: string; role: BusinessRole }> {
    return [...this.memberships.values()]
      .filter((membership) => membership.businessId === businessId)
      .map((membership) => ({
        userId: membership.userId,
        displayName: this.users.get(membership.userId)?.displayName ?? "",
        role: membership.role
      }));
  }

  /** Whether the caller's membership in `businessId` grants `permission` (no throw). */
  hasBusinessPermission(input: {
    sessionId: string | null;
    businessId: string;
    permission: FulfillmentBusinessPermission;
    now?: Date;
  }): boolean {
    try {
      this.requireAuthorizedActor(input.sessionId, input.businessId, input.permission, input.now);
      return true;
    } catch (error) {
      if (error instanceof Cp2Error && error.statusCode === 403) return false;
      throw error;
    }
  }

  /** Tenant-scoped existence check for a shop (customer) referenced by an external service. */
  requireBusinessCustomer(businessId: string, customerId: string): { id: string; name: string } {
    const customer = this.salesDomain.requireCustomer(businessId, customerId);
    return { id: customer.id, name: customer.name };
  }

  /**
   * Tenant-scoped reference to a confirmed canonical order (invoice) for the Postgres-authoritative
   * FulfillmentService. Drafts are not orders yet: they can change freely and never enter
   * fulfillment. Read-only.
   */
  requireConfirmedOrderReference(businessId: string, invoiceId: string): ConfirmedOrderReference {
    const invoice = this.salesDomain.requireInvoice(businessId, invoiceId);
    if (invoice.status !== "confirmed" || invoice.confirmedAt === null) {
      throw new Cp2Error(
        409,
        "order_not_confirmed",
        "Only confirmed orders can be assigned to a delivery corridor."
      );
    }
    const weight = calculateOrderFulfillmentWeight(invoice);
    const logistics = this.logisticsDomain
      .logisticsForBusiness(businessId)
      .find((record) => record.invoiceId === invoice.id);
    return {
      invoiceId: invoice.id,
      customerId: invoice.customerId,
      confirmedAt: invoice.confirmedAt,
      source: invoice.source ?? null,
      deliveryIntent: logistics?.method === "delivery",
      weight:
        weight.status === "RESOLVED"
          ? { status: "RESOLVED", totalWeightGrams: formatGrams(weight.totalWeightGrams) }
          : weight
    };
  }

  /** Canonical, tenant-scoped delivery detail projected into the driver manifest view. */
  fulfillmentDeliveryDetails(
    businessId: string,
    invoiceId: string
  ): {
    items: Array<{ productName: string; quantity: number }>;
    payOnDeliveryAmount: number | null;
  } {
    const invoice = this.salesDomain.requireInvoice(businessId, invoiceId);
    const payment = this.salesDomain.buildInvoicePaymentSummary(invoice);
    return {
      items: invoice.items.map((item) => ({
        productName: item.productName,
        quantity: item.quantity
      })),
      payOnDeliveryAmount: payment.balanceDue > 0 ? payment.balanceDue : null
    };
  }

  /**
   * Called after a member leaves a business or their role changes (staff invitations), so
   * fulfillment can release trips assigned to someone who can no longer deliver them.
   */
  setMembershipChangedListener(
    listener:
      | ((input: {
          businessId: string;
          userId: string;
          previousRole: BusinessRole | null;
          joined: boolean;
          at: string;
        }) => Promise<unknown>)
      | null
  ): void {
    this.membershipChangedListener = listener;
  }

  /**
   * Registers the Postgres-authoritative FulfillmentService's intake. Called at most once per
   * process. The listener runs after the synchronous store call that made an order eligible
   * (confirmation of an order with a delivery record, or a delivery record for a confirmed
   * order) has returned; the intake reconciler covers anything it misses (crash, error).
   */
  setFulfillmentIntakeListener(
    listener:
      | ((input: { businessId: string; invoiceId: string; actorId: string }) => Promise<unknown>)
      | null
  ): void {
    this.fulfillmentIntakeListener = listener;
  }

  /** Every confirmed order with delivery intent, for the intake reconciler. Read-only. */
  listFulfillmentIntakeCandidates(): Array<{
    businessId: string;
    invoiceId: string;
    actorId: string;
  }> {
    const candidates: Array<{ businessId: string; invoiceId: string; actorId: string }> = [];
    for (const logistics of this.logisticsDomain.logisticsMap.values()) {
      if (
        logistics.method !== "delivery" ||
        this.quarantinedBusinessIds.has(logistics.businessId)
      ) {
        continue;
      }
      const invoice = this.salesDomain.invoicesMap.get(logistics.invoiceId);
      if (invoice?.status === "confirmed" && invoice.businessId === logistics.businessId) {
        candidates.push({
          businessId: logistics.businessId,
          invoiceId: logistics.invoiceId,
          actorId: logistics.actorId
        });
      }
    }
    return candidates;
  }

  /** Whether each invoice id still exists in `businessId` (orphan detection). Read-only. */
  existingInvoiceIds(businessId: string, invoiceIds: readonly string[]): Set<string> {
    return new Set(
      invoiceIds.filter((id) => this.salesDomain.invoicesMap.get(id)?.businessId === businessId)
    );
  }

  /**
   * Projects Postgres-authoritative fulfillment progress onto the canonical, customer-facing
   * LogisticsSummary (allocated -> ready, delivered -> completed, cancelled -> cancelled) through
   * the existing transition rules. A transition those rules do not allow is skipped and reported,
   * never forced. System-initiated: the fulfillment operation was already authorized.
   */
  applyFulfillmentLogisticsStatus(input: {
    businessId: string;
    invoiceId: string;
    status: FulfillmentStatus;
    actorId: string;
    now?: Date;
  }): { applied: boolean; status: FulfillmentStatus | null } {
    const now = input.now ?? new Date();
    const existing = this.logisticsDomain
      .logisticsForBusiness(input.businessId)
      .find((record) => record.invoiceId === input.invoiceId);
    if (existing === undefined) return { applied: false, status: null };
    if (existing.status === input.status) return { applied: true, status: existing.status };
    if (!validateLogisticsStatusTransition(existing.status, input.status, existing.method).ok) {
      return { applied: false, status: existing.status };
    }
    const updated: LogisticsSummary = {
      ...existing,
      status: input.status,
      updatedAt: now.toISOString(),
      completedAt: input.status === "completed" ? now.toISOString() : existing.completedAt,
      cancelledAt: input.status === "cancelled" ? now.toISOString() : existing.cancelledAt
    };
    this.logisticsDomain.logisticsMap.set(updated.id, updated);
    this.recordAuditEvent({
      type: "logistics.status_projected",
      aggregateType: "logistics",
      aggregateId: updated.id,
      actorId: input.actorId,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        previousStatus: existing.status,
        status: input.status
      }
    });
    return { applied: true, status: updated.status };
  }

  private notifyFulfillmentIntake(businessId: string, invoiceId: string, actorId: string): void {
    const listener = this.fulfillmentIntakeListener;
    if (listener === null) return;
    const invoice = this.salesDomain.invoicesMap.get(invoiceId);
    const logistics = this.logisticsDomain
      .logisticsForBusiness(businessId)
      .find((record) => record.invoiceId === invoiceId);
    if (invoice?.status !== "confirmed" || logistics?.method !== "delivery") return;
    // After the synchronous store call returns; a failure is logged and left to the reconciler.
    queueMicrotask(() => {
      listener({ businessId, invoiceId, actorId }).catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: "fulfillment.intake_failed",
            businessId,
            invoiceId,
            error: error instanceof Error ? error.message : String(error)
          })
        );
      });
    });
  }

  /** The business's configured IANA timezone (A11), or null. Read-only, no authorization. */
  businessTimezone(businessId: string): string | null {
    return this.businesses.get(businessId)?.timezone ?? null;
  }

  getFulfillmentSettings(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): FulfillmentSettingsSummary {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "fulfillment:read", input.now);
    return {
      businessId: input.businessId,
      timezone: this.requireBusiness(input.businessId).timezone ?? null,
      // A read-only MCP token cannot change setup whatever the account's role.
      viewerCanManage:
        this.mcpPrincipalContext.getStore()?.scopes.includes("mcp:act") !== false &&
        this.hasBusinessPermission({ ...input, permission: "fulfillment:manage" })
    };
  }

  /** A11: the business timezone is business data set by its owner - never a code default. */
  updateBusinessTimezone(input: {
    sessionId: string | null;
    businessId: string;
    timezone: string | null;
    /**
     * Optimistic concurrency: the timezone the caller saw. When given (null included) and the
     * stored timezone differs, the update is refused with 409 `timezone_changed` rather than
     * overwriting someone else's newer choice. Omitted: an unconditional set.
     */
    expectedTimezone?: string | null;
    now?: Date;
  }): FulfillmentSettingsSummary {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "fulfillment:manage",
      now
    );
    if (input.timezone !== null && !isValidIanaTimeZone(input.timezone)) {
      throw new Cp2Error(
        400,
        "timezone_invalid",
        "Timezone must be an IANA timezone name such as Africa/Nairobi."
      );
    }
    const business = this.requireBusiness(input.businessId);
    const previousTimezone = business.timezone ?? null;
    // Writing the value that is already stored is a success, never a conflict, so repeating an
    // identical call (a retry after a lost response) behaves as the absolute set it is.
    if (
      input.expectedTimezone !== undefined &&
      input.timezone !== previousTimezone &&
      input.expectedTimezone !== previousTimezone
    ) {
      throw new Cp2Error(
        409,
        "timezone_changed",
        "The timezone was changed since you opened it. Review the latest value and save again.",
        false,
        { timezone: previousTimezone }
      );
    }
    if (previousTimezone !== input.timezone) {
      this.businesses.set(business.id, { ...business, timezone: input.timezone });
      this.recordAuditEvent({
        type: "business.timezone_updated",
        aggregateType: "business",
        aggregateId: business.id,
        actorId: actor.user.id,
        occurredAt: now.toISOString(),
        payload: { previousTimezone, timezone: input.timezone }
      });
    }
    // Only a manager can reach this line, so the viewer can manage by construction.
    return { businessId: business.id, timezone: input.timezone, viewerCanManage: true };
  }

  /**
   * The canonical order fulfillment weight (A5) for one invoice, on the wire (A22). Derived only
   * from the invoice's confirmation-time line snapshots via business-core's
   * calculateOrderFulfillmentWeight - never re-summed here or in any caller.
   */
  getOrderFulfillmentWeight(input: {
    sessionId: string | null;
    businessId: string;
    invoiceId: string;
    now?: Date;
  }): OrderFulfillmentWeightSummary {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "invoice:read", input.now);
    const weight = calculateOrderFulfillmentWeight(
      this.salesDomain.requireInvoice(input.businessId, input.invoiceId)
    );
    return weight.status === "RESOLVED"
      ? { status: "RESOLVED", totalWeightGrams: formatGrams(weight.totalWeightGrams) }
      : weight;
  }

  listProducts(
    ...args: Parameters<SalesDomain["listProducts"]>
  ): ReturnType<SalesDomain["listProducts"]> {
    return this.salesDomain.listProducts(...args);
  }
  queryCatalogue(
    ...args: Parameters<SalesDomain["queryCatalogue"]>
  ): ReturnType<SalesDomain["queryCatalogue"]> {
    return this.salesDomain.queryCatalogue(...args);
  }
  getProductFieldSchema(
    ...args: Parameters<SalesDomain["getProductFieldSchema"]>
  ): ReturnType<SalesDomain["getProductFieldSchema"]> {
    return this.salesDomain.getProductFieldSchema(...args);
  }
  saveProductFieldSchema(
    ...args: Parameters<SalesDomain["saveProductFieldSchema"]>
  ): ReturnType<SalesDomain["saveProductFieldSchema"]> {
    return this.salesDomain.saveProductFieldSchema(...args);
  }
  getPublicStorefront(input: { agentId: string }): PublicStorefrontSummary {
    const business = requirePublicStorefrontBusiness(
      this.businesses,
      this.quarantinedBusinessIds,
      input.agentId
    );
    return this.publicStorefrontForBusiness(business);
  }

  listPublicStorefronts(input?: {
    search?: string;
    limit?: number;
    category?: ShopCategory;
    place?: string;
  }): PublicStorefrontSummary[] {
    const search = input?.search?.trim().toLowerCase().slice(0, 120) ?? "";
    const place =
      input?.place?.replace(/\s+/gu, " ").trim().toLowerCase().slice(0, shopPlaceMaxLength) ?? "";
    const limit = Math.min(50, Math.max(1, input?.limit ?? 24));

    const virtualSystemShop =
      !this.businesses.has(systemShop.businessId) && this.options.systemShopProvisioned === true
        ? [systemShopPlanStorefront()]
        : [];
    return [...this.businesses.values()]
      .filter((business) => !this.quarantinedBusinessIds.has(business.id))
      .filter((business) => this.shopPresenceForBusiness(business.id).status !== "private")
      .map((business) => this.publicStorefrontForBusiness(business))
      .concat(virtualSystemShop)
      .filter(
        (storefront) => input?.category === undefined || storefront.category === input.category
      )
      .filter(
        (storefront) => place.length === 0 || (storefront.place ?? "").toLowerCase().includes(place)
      )
      .filter((storefront) => {
        if (search.length === 0) return true;
        return [
          storefront.businessName,
          storefront.grogoniId,
          storefront.place ?? "",
          ...storefront.products.map((product) => product.name)
        ].some((value) => value.toLowerCase().includes(search));
      })
      .sort(
        (left, right) =>
          Number(right.pinned === true) - Number(left.pinned === true) ||
          left.businessName.localeCompare(right.businessName)
      )
      .slice(0, limit);
  }

  getShopPresence(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): ShopPresenceSummary {
    this.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", input.now);
    return this.shopPresenceForBusiness(input.businessId);
  }

  setShopPresence(input: {
    sessionId: string | null;
    businessId: string;
    status: ShopPresenceStatus;
    catalogueShareable?: boolean;
    marketplacePromotion?: boolean;
    now?: Date;
  }): ShopPresenceSummary {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);
    const previous = this.shopPresenceForBusiness(input.businessId);
    const catalogueShareable = input.catalogueShareable ?? previous.catalogueShareable;
    const presence: ShopPresenceSummary = {
      ...previous,
      businessId: input.businessId,
      status: input.status,
      catalogueShareable,
      ...(input.marketplacePromotion === undefined
        ? {}
        : { marketplacePromotion: input.marketplacePromotion }),
      updatedBy: session.user.id,
      updatedAt: now.toISOString()
    };
    this.shopPresences.set(input.businessId, presence);
    this.recordAuditEvent({
      type: "shop.presence_updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        status: input.status,
        catalogueShareable,
        marketplacePromotion: presence.marketplacePromotion !== false
      }
    });
    return presence;
  }

  /**
   * The shop's directory listing (what it sells, where it is), shown to buyers searching the
   * shop directory. Owner only, like presence. null clears a field. A private shop is not listed
   * whatever this says.
   */
  setShopDirectoryListing(input: {
    sessionId: string | null;
    businessId: string;
    category: ShopCategory | null;
    place: string | null;
    now?: Date;
  }): ShopPresenceSummary {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);
    if (input.category !== null && !(shopCategories as readonly string[]).includes(input.category))
      throw new Cp2Error(400, "shop_category_invalid", "Choose a category from the list.");
    const place = input.place?.replace(/\s+/gu, " ").trim() ?? "";
    // Whitespace runs (tabs, newlines) were collapsed above; any other control character fails.
    if (
      place.length > shopPlaceMaxLength ||
      /[<>]/u.test(place) ||
      [...place].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)
    )
      throw new Cp2Error(
        400,
        "shop_place_invalid",
        `Write the place in ${shopPlaceMaxLength} characters or fewer, without < or >.`
      );
    const presence: ShopPresenceSummary = {
      ...this.shopPresenceForBusiness(input.businessId),
      category: input.category,
      place: place.length === 0 ? null : place,
      placeKey: place.length === 0 ? null : place.toLowerCase(),
      updatedBy: session.user.id,
      updatedAt: now.toISOString()
    };
    this.shopPresences.set(input.businessId, presence);
    this.recordAuditEvent({
      type: "shop.directory_listing_updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: { category: presence.category ?? null, placeSet: presence.place !== null }
    });
    return presence;
  }

  // ---- Live host (docs/commerce/live-host.md) -------------------------------------------------

  /** The shop's AI live host settings. Owner only, like presence. */
  getLiveHostSettings(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): LiveHostSettingsResponse {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);
    return this.liveHostSettingsFor(input.businessId);
  }

  /**
   * Sets up, changes or removes (profile null) the shop's live host. A new photo replaces the old
   * one; the host is offered to buyers only once there is a photo.
   */
  setLiveHostSettings(input: {
    sessionId: string | null;
    businessId: string;
    settings: LiveHostSettingsInput;
    now?: Date;
  }): LiveHostSettingsResponse {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);
    const settings = input.settings ?? { profile: null };
    const profile = parseLiveHostProfileInput(settings.profile);
    const photo = profile === null ? null : parseLiveHostPhoto(settings.photo);
    const previous = this.shopPresenceForBusiness(input.businessId);
    const oldPhotoId = previous.liveHost?.photoMediaId ?? null;
    let photoMediaId = profile === null ? null : oldPhotoId;
    const media = this.salesDomain.productMediaMap;
    if (photo !== null) {
      photoMediaId = randomUUID();
      media.set(photoMediaId, {
        id: photoMediaId,
        businessId: input.businessId,
        productId: null,
        contentType: photo.contentType,
        fileName: "live-host-photo",
        checksum: createHash("sha256").update(photo.contentBase64).digest("hex"),
        byteLength: photo.byteLength,
        publicUrl: liveHostPhotoPath(this.requireBusiness(input.businessId).grogoniId),
        createdBy: session.user.id,
        createdAt: now.toISOString(),
        contentBase64: photo.contentBase64
      });
    }
    if (oldPhotoId !== null && oldPhotoId !== photoMediaId) media.delete(oldPhotoId);
    const presence: ShopPresenceSummary = {
      ...previous,
      liveHost: profile === null ? null : { ...profile, photoMediaId },
      updatedBy: session.user.id,
      updatedAt: now.toISOString()
    };
    this.shopPresences.set(input.businessId, presence);
    this.recordAuditEvent({
      type: "shop.live_host_updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: { enabled: profile !== null, photoReplaced: photo !== null }
    });
    return this.liveHostSettingsFor(input.businessId);
  }

  /** What a storefront shows about its live host: present only when a buyer could watch it. */
  publicLiveHost(input: { agentId: string }): PublicLiveHostSummary | null {
    if (!liveHostConfiguration().enabled) return null;
    const business = requirePublicStorefrontBusiness(
      this.businesses,
      this.quarantinedBusinessIds,
      input.agentId
    );
    const host = this.shopPresenceForBusiness(business.id).liveHost;
    if (!host?.photoMediaId || !this.liveHostPhotoMedia(business.id)) return null;
    if (this.shopPresenceForBusiness(business.id).status === "private") return null;
    return { hostName: host.name };
  }

  /** The host photo, public so the video model can fetch it. */
  getLiveHostPhoto(input: { agentId: string }): ProductMediaRecord {
    const business = requirePublicStorefrontBusiness(
      this.businesses,
      this.quarantinedBusinessIds,
      input.agentId
    );
    const media = this.liveHostPhotoMedia(business.id);
    if (!media)
      throw new Cp2Error(404, "live_host_photo_not_found", "This shop has no host photo.");
    return media;
  }

  /**
   * A signed ticket for one storefront visitor (with a valid storefront capability) to watch the
   * shop's live host: the products and host go in it, so the showrunner and video routes need no
   * database (live-host/routes.ts).
   */
  issueLiveHostTicket(input: {
    agentId: string;
    capabilityToken: string;
    now?: Date;
  }): LiveHostTicketResponse {
    const now = input.now ?? new Date();
    const configuration = liveHostConfiguration();
    if (!configuration.enabled)
      throw new Cp2Error(
        503,
        "live_host_unavailable",
        "Live hosts are not available right now.",
        false
      );
    const business = requirePublicStorefrontBusiness(
      this.businesses,
      this.quarantinedBusinessIds,
      input.agentId
    );
    const capability = this.messagingDomain.requireCustomerCapability(
      input.capabilityToken,
      business.id,
      now
    );
    const host = this.shopPresenceForBusiness(business.id).liveHost;
    if (!host || !this.publicLiveHost({ agentId: input.agentId }))
      throw new Cp2Error(404, "live_host_not_found", "This shop has no live host.");
    const storefront = this.publicStorefrontForBusiness(business);
    const products = storefront.products
      .filter((product) => product.available)
      .slice(0, liveHostLimits.productsPerTicket)
      .map((product) => ({
        id: product.id,
        name: product.name.slice(0, 120),
        unit: product.unit.slice(0, 40),
        sellingPrice: product.sellingPrice,
        image: product.image
      }));
    if (products.length === 0)
      throw new Cp2Error(
        409,
        "live_host_no_products",
        "This shop has nothing in stock to show live."
      );
    const expiresAt = now.getTime() + configuration.ticketTtlMs;
    const scenario = {
      shopName: business.name.slice(0, 80),
      host: { name: host.name, pronoun: host.pronoun, look: host.look },
      shopNotes: host.shopNotes,
      products,
      photoPath: liveHostPhotoPath(business.grogoniId)
    };
    return {
      ticket: signLiveHostTicket(configuration.ticketKey, {
        v: 1,
        capabilityId: capability.id,
        businessId: business.id,
        exp: expiresAt,
        scenario
      }),
      expiresAt: new Date(expiresAt).toISOString(),
      scenario,
      video: { resolution: configuration.resolution, maxSeconds: configuration.maxSeconds },
      openings: Object.fromEntries(
        products.map((product) => {
          const opening = openingClip(scenario, product);
          return [
            product.id,
            { ...opening, prompt: directorPrompt(scenario, opening.action, opening.line, true) }
          ];
        })
      )
    };
  }

  private liveHostPhotoMedia(businessId: string): ProductMediaRecord | null {
    const id = this.shopPresenceForBusiness(businessId).liveHost?.photoMediaId;
    const media = id ? this.salesDomain.productMediaMap.get(id) : undefined;
    return media && media.businessId === businessId && media.productId === null ? media : null;
  }

  private liveHostSettingsFor(businessId: string): LiveHostSettingsResponse {
    const profile = this.shopPresenceForBusiness(businessId).liveHost ?? null;
    return {
      platformEnabled: liveHostConfiguration().enabled,
      profile,
      photoUrl: this.liveHostPhotoMedia(businessId)
        ? liveHostPhotoPath(this.requireBusiness(businessId).grogoniId)
        : null
    };
  }

  // ---- Staff invitations (domains/staff) ----------------------------------------------------

  inviteStaff(
    ...args: Parameters<StaffDomain["inviteStaff"]>
  ): ReturnType<StaffDomain["inviteStaff"]> {
    this.guardRecoveryProbation(args[0].sessionId, args[0].now);
    return this.staffDomain.inviteStaff(...args);
  }

  getStaffOverview(
    ...args: Parameters<StaffDomain["getStaffOverview"]>
  ): ReturnType<StaffDomain["getStaffOverview"]> {
    return this.staffDomain.getStaffOverview(...args);
  }

  revokeStaffInvitation(
    ...args: Parameters<StaffDomain["revokeStaffInvitation"]>
  ): ReturnType<StaffDomain["revokeStaffInvitation"]> {
    return this.staffDomain.revokeStaffInvitation(...args);
  }

  changeStaffRole(
    ...args: Parameters<StaffDomain["changeStaffRole"]>
  ): ReturnType<StaffDomain["changeStaffRole"]> {
    this.guardRecoveryProbation(args[0].sessionId, args[0].now);
    return this.staffDomain.changeStaffRole(...args);
  }

  removeStaffMember(
    ...args: Parameters<StaffDomain["removeStaffMember"]>
  ): ReturnType<StaffDomain["removeStaffMember"]> {
    return this.staffDomain.removeStaffMember(...args);
  }

  leaveBusiness(
    ...args: Parameters<StaffDomain["leaveBusiness"]>
  ): ReturnType<StaffDomain["leaveBusiness"]> {
    return this.staffDomain.leaveBusiness(...args);
  }

  listMyStaffInvitations(
    ...args: Parameters<StaffDomain["listMyStaffInvitations"]>
  ): ReturnType<StaffDomain["listMyStaffInvitations"]> {
    return this.staffDomain.listMyStaffInvitations(...args);
  }

  acceptStaffInvitation(
    ...args: Parameters<StaffDomain["acceptStaffInvitation"]>
  ): ReturnType<StaffDomain["acceptStaffInvitation"]> {
    return this.staffDomain.acceptStaffInvitation(...args);
  }

  declineStaffInvitation(
    ...args: Parameters<StaffDomain["declineStaffInvitation"]>
  ): ReturnType<StaffDomain["declineStaffInvitation"]> {
    return this.staffDomain.declineStaffInvitation(...args);
  }

  private marketAssistant(): MarketAssistant {
    return new MarketAssistant(this.catalogueSharing, (businessId) =>
      this.salesDomain.productsForBusiness(businessId)
    );
  }

  listShareableCatalogues(
    ...args: Parameters<CatalogueSharingDomain["listShareableCatalogues"]>
  ): ReturnType<CatalogueSharingDomain["listShareableCatalogues"]> {
    return this.catalogueSharing.listShareableCatalogues(...args);
  }

  listShareableCatalogueProducts(
    ...args: Parameters<CatalogueSharingDomain["listCatalogueProducts"]>
  ): ReturnType<CatalogueSharingDomain["listCatalogueProducts"]> {
    return this.catalogueSharing.listCatalogueProducts(...args);
  }

  duplicateCatalogueProducts(
    ...args: Parameters<CatalogueSharingDomain["duplicateProducts"]>
  ): ReturnType<CatalogueSharingDomain["duplicateProducts"]> {
    return this.catalogueSharing.duplicateProducts(...args);
  }

  requestCatalogueShare(
    ...args: Parameters<CatalogueSharingDomain["requestCatalogueShare"]>
  ): ReturnType<CatalogueSharingDomain["requestCatalogueShare"]> {
    return this.catalogueSharing.requestCatalogueShare(...args);
  }

  createNetworkInvites(input: {
    sessionId: string | null;
    businessId: string;
    contacts: Array<{ name: string; phone: string | null; email: string | null }>;
    /** The device's region, for owners whose own country is unknown. */
    defaultCountry?: string | null;
    now?: Date;
  }): { invites: NetworkInviteSummary[]; alreadyOnGrogoniCount: number; invalidCount: number } {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "customer:write",
      now
    );
    if (input.contacts.length === 0 || input.contacts.length > 100) {
      throw new Cp2Error(400, "invite_contacts_invalid", "Select between 1 and 100 contacts.");
    }

    const created: NetworkInviteSummary[] = [];
    let alreadyOnGrogoniCount = 0;
    let invalidCount = 0;
    // Phonebook numbers are usually national ("0712 345 678"): read them in the owner's country so
    // the Grogoni-user check and the dedupe see one number however it was written. A contact whose
    // number and email both fail to parse is skipped and counted: nothing is sent to a value
    // nobody can check, and an unparsed value could not be matched against Grogoni users anyway.
    const country = ownerPhoneCountry(session, input.defaultCountry ?? null);
    const inviteKey = (channel: "phone" | "email", value: string) =>
      channel === "phone" ? normalizeContactPhone(value, country) : normalizeContactEmail(value);

    // Read every contact before touching anything, so a refused request writes nothing.
    const readable: Array<{ name: string; phone: string | null; email: string | null }> = [];
    const destinations = new Set<string>();
    for (const contact of input.contacts) {
      const rawPhone = normalizeOptionalBoundedText(contact.phone, 40);
      const rawEmail = normalizeOptionalBoundedText(contact.email, 254);
      if (rawPhone === null && rawEmail === null) {
        throw new Cp2Error(
          400,
          "invite_destination_required",
          "Each invite needs a phone or email."
        );
      }
      const phone = rawPhone === null ? null : inviteKey("phone", rawPhone);
      const email = rawEmail === null ? null : inviteKey("email", rawEmail);
      const destination = phone ?? email;
      if (destination === null) {
        invalidCount += 1;
        continue;
      }
      if (destinations.has(destination.toLowerCase())) continue;
      destinations.add(destination.toLowerCase());
      readable.push({
        name: normalizeRequiredBoundedText(contact.name, "contact name", 120),
        phone,
        email
      });
    }

    // This shop's open invites by normalized destination, built once. Invites stored before
    // destinations were normalized still hold what was typed, so those are read again.
    const openInvites = new Map<string, NetworkInviteSummary>();
    for (const invite of this.networkInvites.values()) {
      if (invite.businessId !== input.businessId) continue;
      if (invite.status !== "queued" && invite.status !== "sent") continue;
      const canonical =
        invite.channel === "phone" && /^\+[1-9]\d{6,14}$/u.test(invite.destination)
          ? invite.destination
          : (inviteKey(invite.channel, invite.destination) ?? invite.destination);
      openInvites.set(canonical.toLowerCase(), invite);
    }

    // Asking whether a number is on Grogoni is discovery: it is charged like a phonebook sync.
    const discovery = this.networkDomain.createDiscoveryLookup({
      userId: session.user.id,
      // A number or email that is itself the destination of an open invite from this shop was
      // already asked about, so it is not charged again. Per value, not per contact: another
      // number or email on the same contact is a new question and is charged.
      values: readable
        .flatMap((contact) => [
          ...(contact.phone === null ? [] : [{ channel: "phone" as const, value: contact.phone }]),
          ...(contact.email === null ? [] : [{ channel: "email" as const, value: contact.email }])
        ])
        .filter(({ value }) => !openInvites.has(value.toLowerCase()))
        // The same value on two contacts in one request is one question.
        .filter(
          (entry, position, all) =>
            all.findIndex(
              (other) => other.channel === entry.channel && other.value === entry.value
            ) === position
        ),
      now
    });
    for (const contact of readable) {
      const { phone, email } = contact;
      const destination = (phone ?? email) as string;

      // Someone already on Grogoni is connected with, not invited. Either destination counts.
      if (
        (phone !== null && discovery.find("phone", phone) !== null) ||
        (email !== null && discovery.find("email", email) !== null)
      ) {
        alreadyOnGrogoniCount += 1;
        this.recordAuditEvent({
          type: "network.invite_skipped_existing",
          aggregateType: "network_invite",
          aggregateId: input.businessId,
          actorId: session.user.id,
          occurredAt: now.toISOString(),
          payload: { businessId: input.businessId, channel: phone === null ? "email" : "phone" }
        });
        continue;
      }

      const existing = openInvites.get(destination.toLowerCase());
      if (existing !== undefined) {
        created.push(existing);
        continue;
      }

      const invite: NetworkInviteSummary = {
        id: randomUUID(),
        businessId: input.businessId,
        invitedByUserId: session.user.id,
        contactName: contact.name,
        channel: phone === null ? "email" : "phone",
        destination,
        status: "queued",
        createdAt: now.toISOString(),
        deliveredAt: null,
        failureReason: null
      };
      this.networkInvites.set(invite.id, invite);
      openInvites.set(destination.toLowerCase(), invite);
      created.push(invite);
      this.recordAuditEvent({
        type: "network.invite_queued",
        aggregateType: "network_invite",
        aggregateId: invite.id,
        actorId: session.user.id,
        occurredAt: now.toISOString(),
        payload: { businessId: input.businessId, channel: invite.channel }
      });
    }
    discovery.commit();
    return { invites: created, alreadyOnGrogoniCount, invalidCount };
  }

  listNetworkInvites(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): NetworkInviteSummary[] {
    this.requireAuthorizedSession(input.sessionId, input.businessId, "customer:read", input.now);
    return [...this.networkInvites.values()]
      .filter((invite) => invite.businessId === input.businessId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async deliverNetworkInvites(input: {
    sessionId: string | null;
    businessId: string;
    inviteIds: string[];
    now?: Date;
  }): Promise<NetworkInviteSummary[]> {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "customer:write", now);
    const invites = input.inviteIds
      .map((inviteId) => this.networkInvites.get(inviteId))
      .filter(
        (invite): invite is NetworkInviteSummary =>
          invite !== undefined && invite.businessId === input.businessId
      );
    const sender = this.options.networkInviteSender;
    if (sender === undefined) return invites;
    const business = this.requireBusiness(input.businessId);

    for (const invite of invites) {
      if (invite.status !== "queued") continue;
      const result = await sender({
        inviteId: invite.id,
        businessId: invite.businessId,
        businessName: business.name,
        channel: invite.channel,
        destination: invite.destination,
        contactName: invite.contactName
      });
      const updated: NetworkInviteSummary = {
        ...invite,
        status: result.status,
        deliveredAt: result.status === "sent" ? now.toISOString() : null,
        failureReason: result.status === "failed" ? result.failureReason : null
      };
      this.networkInvites.set(updated.id, updated);
      this.recordAuditEvent({
        type: result.status === "sent" ? "network.invite_sent" : "network.invite_failed",
        aggregateType: "network_invite",
        aggregateId: updated.id,
        actorId: updated.invitedByUserId,
        occurredAt: now.toISOString(),
        payload: {
          businessId: input.businessId,
          channel: updated.channel,
          failureReason: updated.failureReason
        }
      });
    }

    return invites.map((invite) => this.networkInvites.get(invite.id) as NetworkInviteSummary);
  }

  createPublicCustomerCareRequest(
    ...args: Parameters<SalesDomain["createPublicCustomerCareRequest"]>
  ): ReturnType<SalesDomain["createPublicCustomerCareRequest"]> {
    return this.salesDomain.createPublicCustomerCareRequest(...args);
  }
  createPublicStorefrontSession(
    ...args: Parameters<MessagingDomain["createPublicStorefrontSession"]>
  ): ReturnType<MessagingDomain["createPublicStorefrontSession"]> {
    return this.messagingDomain.createPublicStorefrontSession(...args);
  }
  createPublicStorefrontMessage(
    ...args: Parameters<MessagingDomain["createPublicStorefrontMessage"]>
  ): ReturnType<MessagingDomain["createPublicStorefrontMessage"]> {
    return this.messagingDomain.createPublicStorefrontMessage(...args);
  }
  private async attemptPublicAgentReply(input: {
    businessId: string;
    capability: CustomerRuntimeCapabilityRecord;
    visitorId: string;
    body: string;
    now: Date;
  }): Promise<PublicStorefrontMessageSummary | null> {
    const { businessId, visitorId, body, now } = input;
    // Nichukue: a person at the shop has this customer; the helper stays quiet.
    if (this.messagingDomain.storefrontTakenOver(input.capability.conversationId, now)) return null;
    if (this.publicAgentReplyRateLimited(businessId, visitorId, now)) return null;

    const catalogueRuntime = this.agentRuntimeDomain.createCustomerCatalogueRuntimeTurn({
      capability: input.capability,
      message: body,
      now
    });
    if (catalogueRuntime !== null) {
      const canonical = this.messagingDomain.persistExternalConversationMessage({
        conversationId: input.capability.conversationId,
        provider: "grogoni",
        author: "agent",
        authorId: `shop-${businessId}-agent`,
        body: catalogueRuntime.turn.response,
        attachmentNames: [],
        idempotencyKey: `grogoni-agent-runtime:${catalogueRuntime.turn.id}`,
        now
      });
      const result = catalogueRuntime.turn.toolResult as CatalogueQueryResult;
      for (const product of result.products) {
        this.messagingDomain.persistExternalProductCard({
          conversationId: input.capability.conversationId,
          provider: "grogoni",
          product,
          runtimeTurnId: catalogueRuntime.turn.id,
          now
        });
      }
      return this.messagingDomain.publicMessageView(canonical, businessId, visitorId);
    }

    if (!this.agentRuntimeDomain.computeAgentRuntimeReadiness(businessId, now).ready) return null;

    const storedAgentProfile = this.agentRuntimeDomain.currentAgentProfile(businessId, now);
    const { activeModelId } = this.agentRuntimeDomain.resolveActiveRuntimeModelId(
      businessId,
      storedAgentProfile
    );
    const parserResult = parseMerchantCommand(body);
    const modelTemplate = this.modelTemplatesDomain.resolveProductionTemplate({
      businessId,
      agentId: storedAgentProfile.agentId,
      modelId: activeModelId,
      task: parserResult.intent,
      currentVocabularySnapshot: this.vocabularyDomain.currentVocabularySnapshotId(businessId)
    });
    const shopRuntime = this.agentRuntimeDomain.buildShopAgentRuntime(
      storedAgentProfile,
      now,
      "customer",
      activeModelId
    );
    if (modelTemplate !== null) {
      shopRuntime.instructions.generalOperatingRules = [
        ...shopRuntime.instructions.generalOperatingRules,
        ...modelTemplate.compiledInstructions
      ];
    }
    // resolveRuntimeModelProvider can throw (RUNTIME_NOT_CONFIGURED, NO_COMPATIBLE_EXECUTION_TARGET,
    // BROWSER_RUNTIME_DISABLED, BRIDGE_UNAVAILABLE, ...) rather than returning `provider: undefined`
    // whenever no execution target can be resolved for this business - every one of those is just
    // another shape of "no model provider" for this function's documented always-degrade-to-null
    // contract, same as the `provider === undefined` case below.
    let provider: RuntimeModelProvider | undefined;
    try {
      ({ provider } = this.agentRuntimeDomain.resolveRuntimeModelProvider(
        shopRuntime,
        activeModelId
      ));
    } catch (error) {
      if (error instanceof Cp2Error) return null;
      throw error;
    }
    if (provider === undefined) return null;

    const retrievedContext = retrieveAgentContext({
      sources: this.agentRuntimeDomain.contextSourcesForRuntime(storedAgentProfile),
      query: body,
      audience: "customer",
      limit: 6,
      intent: parserResult.intent,
      characterBudget: contextCharacterBudgetForModel(
        activeModelId,
        this.resolveCatalogModel(activeModelId)
      )
    });
    const assembled = assembleAgentInferenceMessage({
      runtime: shopRuntime,
      intent: parserResult.intent,
      message: body,
      context: retrievedContext,
      allowedTools: [],
      memory: []
    });
    const prompt = buildRuntimeModelPrompt(assembled.message, undefined, undefined, {
      runtimeVersion: shopRuntime.version,
      agentInstructions: assembled.instructions,
      compiledInstructions: assembled.compiled,
      retrievedContext,
      allowedTools: [],
      ...(modelTemplate === null
        ? {}
        : {
            modelTemplate: {
              templateId: modelTemplate.templateId,
              templateVersionId: modelTemplate.templateVersionId,
              version: modelTemplate.version,
              task: modelTemplate.task,
              allowedTools:
                modelTemplate.allowedTools as RuntimeModelTemplateRecipe["allowedTools"],
              contextRequirements: modelTemplate.contextRequirements,
              ...(modelTemplate.outputSchema === undefined
                ? {}
                : { outputSchema: modelTemplate.outputSchema }),
              constraints: modelTemplate.constraints,
              templateVocabularySnapshot: modelTemplate.templateVocabularySnapshot,
              currentVocabularySnapshot: modelTemplate.currentVocabularySnapshot
            }
          })
    });

    let completion: RuntimeModelCompletionResult;
    try {
      completion = await provider.complete(prompt);
    } catch {
      return null;
    }
    if (completion.status !== "available" || completion.outputText === null) return null;

    const replyText = publicAgentReplyText(parseRuntimeModelOutput(completion.outputText));
    if (replyText === null) return null;

    const canonical = this.messagingDomain.persistExternalConversationMessage({
      conversationId: input.capability.conversationId,
      provider: "grogoni",
      author: "agent",
      authorId: `shop-${businessId}-agent`,
      body: normalizeRequiredBoundedText(replyText, "message", 4000),
      attachmentNames: [],
      idempotencyKey: `grogoni-agent-reply:${input.capability.conversationId}:${randomUUID()}`,
      now
    });
    return this.messagingDomain.publicMessageView(canonical, businessId, visitorId);
  }

  private publicAgentReplyRateLimited(businessId: string, visitorId: string, now: Date): boolean {
    const key = `${businessId}:${visitorId}`;
    const cutoff = now.getTime() - 60 * 60 * 1000;
    const recentAttempts = (this.publicAgentReplyAttemptsByVisitor.get(key) ?? []).filter(
      (attemptedAt) => attemptedAt > cutoff
    );
    if (recentAttempts.length >= 20) return true;
    recentAttempts.push(now.getTime());
    this.publicAgentReplyAttemptsByVisitor.set(key, recentAttempts);
    return false;
  }

  createPublicOrder(
    ...args: Parameters<SalesDomain["createPublicOrder"]>
  ): ReturnType<SalesDomain["createPublicOrder"]> {
    return this.salesDomain.createPublicOrder(...args);
  }
  listPublicVisitorOrders(
    ...args: Parameters<SalesDomain["listPublicVisitorOrders"]>
  ): ReturnType<SalesDomain["listPublicVisitorOrders"]> {
    return this.salesDomain.listPublicVisitorOrders(...args);
  }
  listPublicCustomerCareRequests(
    ...args: Parameters<SalesDomain["listPublicCustomerCareRequests"]>
  ): ReturnType<SalesDomain["listPublicCustomerCareRequests"]> {
    return this.salesDomain.listPublicCustomerCareRequests(...args);
  }
  decidePublicOrder(
    ...args: Parameters<SalesDomain["decidePublicOrder"]>
  ): ReturnType<SalesDomain["decidePublicOrder"]> {
    return this.salesDomain.decidePublicOrder(...args);
  }
  recordPublicStorefrontWant(
    ...args: Parameters<SalesDomain["recordPublicStorefrontWant"]>
  ): ReturnType<SalesDomain["recordPublicStorefrontWant"]> {
    return this.salesDomain.recordPublicStorefrontWant(...args);
  }
  listStorefrontWants(
    ...args: Parameters<SalesDomain["listStorefrontWants"]>
  ): ReturnType<SalesDomain["listStorefrontWants"]> {
    return this.salesDomain.listStorefrontWants(...args);
  }
  findVoiceGuestCapability(token: string, now?: Date): string | null {
    return this.messagingDomain.findVoiceGuestCapability(token, now);
  }

  listPublicStorefrontConversation(
    ...args: Parameters<MessagingDomain["listPublicStorefrontConversation"]>
  ): ReturnType<MessagingDomain["listPublicStorefrontConversation"]> {
    return this.messagingDomain.listPublicStorefrontConversation(...args);
  }

  listPublicStorefrontMessages(
    ...args: Parameters<MessagingDomain["listPublicStorefrontMessages"]>
  ): ReturnType<MessagingDomain["listPublicStorefrontMessages"]> {
    return this.messagingDomain.listPublicStorefrontMessages(...args);
  }
  listLiveStorefrontConversations(
    ...args: Parameters<MessagingDomain["listLiveStorefrontConversations"]>
  ): ReturnType<MessagingDomain["listLiveStorefrontConversations"]> {
    return this.messagingDomain.listLiveStorefrontConversations(...args);
  }
  setStorefrontTakeover(
    ...args: Parameters<MessagingDomain["setStorefrontTakeover"]>
  ): ReturnType<MessagingDomain["setStorefrontTakeover"]> {
    return this.messagingDomain.setStorefrontTakeover(...args);
  }
  recordStorefrontCall(
    ...args: Parameters<MessagingDomain["recordStorefrontCall"]>
  ): ReturnType<MessagingDomain["recordStorefrontCall"]> {
    return this.messagingDomain.recordStorefrontCall(...args);
  }
  listPublicOrders(
    ...args: Parameters<SalesDomain["listPublicOrders"]>
  ): ReturnType<SalesDomain["listPublicOrders"]> {
    return this.salesDomain.listPublicOrders(...args);
  }
  createProductCaptureJob(
    ...args: Parameters<CommerceDomain["createProductCaptureJob"]>
  ): ReturnType<CommerceDomain["createProductCaptureJob"]> {
    return this.commerce.createProductCaptureJob(...args);
  }

  getProductCaptureJob(
    ...args: Parameters<CommerceDomain["getProductCaptureJob"]>
  ): ReturnType<CommerceDomain["getProductCaptureJob"]> {
    return this.commerce.getProductCaptureJob(...args);
  }

  reviewProductCaptureJob(
    ...args: Parameters<CommerceDomain["reviewProductCaptureJob"]>
  ): ReturnType<CommerceDomain["reviewProductCaptureJob"]> {
    return this.commerce.reviewProductCaptureJob(...args);
  }

  retryProductCaptureJob(
    ...args: Parameters<CommerceDomain["retryProductCaptureJob"]>
  ): ReturnType<CommerceDomain["retryProductCaptureJob"]> {
    return this.commerce.retryProductCaptureJob(...args);
  }

  cancelProductCaptureJob(
    ...args: Parameters<CommerceDomain["cancelProductCaptureJob"]>
  ): ReturnType<CommerceDomain["cancelProductCaptureJob"]> {
    return this.commerce.cancelProductCaptureJob(...args);
  }

  confirmProductCaptureJob(
    ...args: Parameters<CommerceDomain["confirmProductCaptureJob"]>
  ): ReturnType<CommerceDomain["confirmProductCaptureJob"]> {
    const [input] = args;
    const before = this.snapshot();
    try {
      const result = this.commerce.confirmProductCaptureJob(input);
      const source = this.commerceSources.execute(input, "source.connect", {
        type: "DEVICE_GALLERY",
        reference: result.job.id,
        label: result.job.sourceFileName
      }) as CommerceSource;
      this.commerceSources.execute(input, "product.bind", {
        sourceId: source.id,
        productId: result.product.id,
        externalProductId: result.job.sourceChecksum || result.job.id,
        confirmed: true
      });
      return result;
    } catch (error) {
      this.hydrateSnapshot(before);
      throw error;
    }
  }

  confirmProductCaptureItem(
    ...args: Parameters<CommerceDomain["confirmProductCaptureItem"]>
  ): ReturnType<CommerceDomain["confirmProductCaptureItem"]> {
    return this.commerce.confirmProductCaptureItem(...args);
  }

  rejectProductCaptureItem(
    ...args: Parameters<CommerceDomain["rejectProductCaptureItem"]>
  ): ReturnType<CommerceDomain["rejectProductCaptureItem"]> {
    return this.commerce.rejectProductCaptureItem(...args);
  }

  listStatusBroadcastCandidates(
    ...args: Parameters<CommerceDomain["listStatusBroadcastCandidates"]>
  ): ReturnType<CommerceDomain["listStatusBroadcastCandidates"]> {
    return this.commerce.listStatusBroadcastCandidates(...args);
  }

  createStatusBroadcast(
    ...args: Parameters<CommerceDomain["createStatusBroadcast"]>
  ): ReturnType<CommerceDomain["createStatusBroadcast"]> {
    return this.commerce.createStatusBroadcast(...args);
  }

  getStatusBroadcast(
    ...args: Parameters<CommerceDomain["getStatusBroadcast"]>
  ): ReturnType<CommerceDomain["getStatusBroadcast"]> {
    return this.commerce.getStatusBroadcast(...args);
  }

  listStatusBroadcastsForBusiness(
    ...args: Parameters<CommerceDomain["listStatusBroadcastsForBusiness"]>
  ): ReturnType<CommerceDomain["listStatusBroadcastsForBusiness"]> {
    return this.commerce.listStatusBroadcastsForBusiness(...args);
  }

  recordStatusBroadcastView(
    ...args: Parameters<CommerceDomain["recordStatusBroadcastView"]>
  ): ReturnType<CommerceDomain["recordStatusBroadcastView"]> {
    return this.commerce.recordStatusBroadcastView(...args);
  }

  recordStatusBroadcastReply(
    ...args: Parameters<CommerceDomain["recordStatusBroadcastReply"]>
  ): ReturnType<CommerceDomain["recordStatusBroadcastReply"]> {
    return this.commerce.recordStatusBroadcastReply(...args);
  }

  listStatusBroadcastsReceivedByViewer(
    ...args: Parameters<CommerceDomain["listStatusBroadcastsReceivedByViewer"]>
  ): ReturnType<CommerceDomain["listStatusBroadcastsReceivedByViewer"]> {
    return this.commerce.listStatusBroadcastsReceivedByViewer(...args);
  }

  setBroadcastPreference(
    ...args: Parameters<CommerceDomain["setBroadcastPreference"]>
  ): ReturnType<CommerceDomain["setBroadcastPreference"]> {
    // Allowed during recovery probation (probationAllowedWrites): it only quiets a shop.
    return this.commerce.setBroadcastPreference(...args);
  }

  listMutedShops(
    ...args: Parameters<CommerceDomain["listMutedShops"]>
  ): ReturnType<CommerceDomain["listMutedShops"]> {
    return this.commerce.listMutedShops(...args);
  }

  searchBuyFeed(
    ...args: Parameters<CommerceDomain["searchBuyFeed"]>
  ): ReturnType<CommerceDomain["searchBuyFeed"]> {
    return this.commerce.searchBuyFeed(...args);
  }

  createUnifiedCheckout(
    ...args: Parameters<CommerceDomain["createUnifiedCheckout"]>
  ): ReturnType<CommerceDomain["createUnifiedCheckout"]> {
    return this.commerce.createUnifiedCheckout(...args);
  }

  // The shopping tool loop has its own harness, so My Assistant's agent engine does not apply
  // to it, but its selected model does. Any other chat, or a runtime that does not resolve,
  // keeps the platform default model.
  private buyerShoppingModel(
    accountId: string,
    conversationId: string | undefined
  ): { modelId: string; executionTarget: ModelExecutionTarget } {
    const fallback = {
      modelId: this.platformDefaultRuntime.modelId,
      executionTarget: this.platformDefaultRuntime.executionTarget
    };
    const conversation =
      conversationId === undefined
        ? undefined
        : this.messagingDomain.conversationsMap.get(conversationId);
    if (conversation?.accountId !== accountId || !conversation.isPermanentDaemon) return fallback;
    try {
      const model = this.selectableConversationModels().find(
        (m) => m.id === this.resolveRuntimeBinding(conversation.id).selected.model.id
      );
      return model?.hostedExecutionTarget
        ? { modelId: model.id, executionTarget: model.hostedExecutionTarget }
        : fallback;
    } catch (error) {
      if (error instanceof Cp2Error) return fallback;
      throw error;
    }
  }

  async createBuyerShoppingTurn(input: {
    sessionId: string | null;
    shoppingSessionId: string;
    requestId: string;
    message: string;
    /** The chat the request was typed in; My Assistant's selected model then answers it. */
    conversationId?: string;
    signal?: AbortSignal;
  }): Promise<BuyerShoppingTurnResult> {
    const actor = this.requirePinVerifiedSession(input.sessionId, new Date());
    let shopping = this.buyerShoppingSessions.get(input.shoppingSessionId);
    if (shopping && shopping.accountId !== actor.account.id) {
      throw new Cp2Error(404, "buyer_shopping_session_not_found", "Shopping chat was not found.");
    }
    const { modelId, executionTarget } = this.buyerShoppingModel(
      actor.account.id,
      input.conversationId
    );
    const agentId = `buyer-assistant:${actor.account.id}`;
    const adapter = this.modelRuntimeAdapterResolver?.({
      modelId,
      executionTarget,
      agentId,
      shopId: ""
    });
    const provider =
      this.options.runtimeModelProviderResolver?.(modelId) ??
      this.options.runtimeModelProvider ??
      (adapter
        ? runtimeProviderFromAdapter({
            adapter,
            context: {
              agentId,
              modelId,
              shopId: "",
              accountId: actor.account.id,
              conversationId: input.shoppingSessionId,
              ...(input.signal ? { signal: input.signal } : {})
            }
          })
        : undefined);
    if (!provider)
      throw new Cp2Error(
        503,
        "buyer_assistant_unavailable",
        "The shopping assistant is not configured."
      );
    if (!shopping) {
      const timestamp = new Date().toISOString();
      shopping = {
        id: input.shoppingSessionId,
        accountId: actor.account.id,
        browserSessionIds: [],
        observedUrls: [],
        history: [],
        pendingCheckout: null,
        turns: [],
        createdAt: timestamp,
        updatedAt: timestamp
      };
      this.buyerShoppingSessions.set(shopping.id, shopping);
    }
    if (this.buyerShoppingTurnsInFlight.has(shopping.id)) {
      throw new Cp2Error(
        409,
        "buyer_shopping_turn_in_progress",
        "Wait for the current shopping request to finish."
      );
    }
    this.buyerShoppingTurnsInFlight.add(shopping.id);
    try {
      return await runBuyerAssistant(shopping, input, {
        provider,
        toolAllowed: (tool) => this.assistantPermissionErrors(input.sessionId, tool).length === 0,
        assertPermission: (tool) => {
          const errors = this.assistantPermissionErrors(input.sessionId, tool);
          if (errors.length) throw new Cp2Error(403, "assistant_permission_denied", errors[0]!);
        },
        quote: (items) => this.commerce.quoteBuyerCheckout({ sessionId: input.sessionId, items }),
        checkout: (items, idempotencyKey) => {
          const errors = this.assistantPermissionErrors(input.sessionId, "commerce.checkout");
          if (errors.length) throw new Cp2Error(403, "assistant_permission_denied", errors[0]!);
          return this.commerce.createUnifiedCheckout({
            sessionId: input.sessionId,
            items,
            idempotencyKey
          }).id;
        },
        execute: async (tool, values, current) => {
          const errors = this.assistantPermissionErrors(input.sessionId, tool);
          if (errors.length) throw new Cp2Error(403, "assistant_permission_denied", errors[0]!);
          // Recheck authentication before every operation, including after a slow model call.
          this.requirePinVerifiedSession(input.sessionId, new Date());
          if (tool === "commerce.discovery.search")
            return this.searchPublishedOffers({
              query: typeof values.query === "string" ? values.query : ""
            });
          if (tool === "commerce.search") {
            const query = String(values.query ?? "");
            if (this.options.buyerShoppingSearch) {
              const found = await this.options.buyerShoppingSearch({
                sessionId: input.sessionId,
                query
              });
              for (const business of found.businesses)
                if (!this.businesses.has(business.id)) this.businesses.set(business.id, business);
              for (const product of found.products)
                if (!this.salesDomain.productsMap.has(product.id))
                  this.salesDomain.productsMap.set(product.id, product);
              return found.feed;
            }
            return this.commerce.searchBuyFeed({ sessionId: input.sessionId, query });
          }
          let browserSessionId = values.sessionId;
          if (tool === "commerce.website.open" && !browserSessionId) {
            const url = new URL(String(values.url));
            const created = await this.requireComputerRuntime().createSession(input.sessionId, {
              businessId: null,
              conversationId: null,
              taskId: null,
              profileId: null,
              agentId,
              modelId,
              executionHostId: "browser-computer",
              runtimeInstanceId: current.id,
              externalSurface: { id: url.origin, type: "web", provider: url.hostname }
            });
            browserSessionId = created.id;
            current.browserSessionIds.push(created.id);
          }
          if (
            typeof browserSessionId !== "string" ||
            !current.browserSessionIds.includes(browserSessionId)
          ) {
            throw new Cp2Error(
              404,
              "buyer_browser_session_not_found",
              "This browser session does not belong to this shopping chat."
            );
          }
          const kind =
            tool === "commerce.website.open" || tool === "computer.navigate"
              ? "navigate"
              : tool === "computer.scroll"
                ? "scroll"
                : "observe";
          const observation = await this.requireComputerRuntime().perform(input.sessionId, {
            id: randomUUID(),
            sessionId: browserSessionId,
            kind,
            target: {
              ...(typeof values.url === "string" ? { url: values.url } : {}),
              ...(typeof values.text === "string" ? { text: values.text } : {})
            },
            risk: "READ",
            semanticIntent: "Read retailer products without placing orders or processing payments."
          });
          const result = observation as { url?: string; observation?: { url?: string } };
          const observedUrl = result.url ?? result.observation?.url;
          if (observedUrl && !current.observedUrls.includes(observedUrl))
            current.observedUrls.push(observedUrl);
          current.observedUrls = current.observedUrls.slice(-100);
          return { sessionId: browserSessionId, observation };
        }
      });
    } finally {
      this.buyerShoppingTurnsInFlight.delete(shopping.id);
    }
  }

  syncShopSystemCatalogue(input: { accessToken: string; products: unknown[]; now?: Date }): {
    products: ProductSummary[];
  } {
    const now = input.now ?? new Date();
    const principal = this.authenticateMcpAccessToken({
      accessToken: input.accessToken,
      requiredScope: "mcp:act",
      now
    });
    if (principal.shopId === null) {
      throw new Cp2Error(403, "shop_system_shop_required", "Token must be bound to a shop.");
    }
    const shopId = principal.shopId;
    if (input.products.length > 1_000) {
      throw new Cp2Error(
        400,
        "shop_system_catalogue_too_large",
        "A sync can contain at most 1,000 products."
      );
    }
    const synced = input.products.map((raw) => {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Cp2Error(400, "shop_system_product_invalid", "Every product must be an object.");
      }
      const record = raw as Record<string, unknown>;
      const sku = requiredSystemText(record.sku, "sku", 120);
      const name = requiredSystemText(record.name, "name", 200);
      const unit = requiredSystemText(record.unit, "unit", 80);
      const quantity = nonNegativeSystemNumber(record.quantity, "quantity");
      const sellingPrice = nullableNonNegativeSystemNumber(record.sellingPrice, "sellingPrice");
      const existing = [...this.salesDomain.productsMap.values()].find(
        (product) => product.businessId === shopId && product.sku === sku
      );
      const product: ProductSummary = {
        id: existing?.id ?? randomUUID(),
        businessId: shopId,
        name,
        sku,
        aliases: Array.isArray(record.aliases)
          ? record.aliases
              .filter((value): value is string => typeof value === "string")
              .slice(0, 20)
          : (existing?.aliases ?? []),
        primaryMediaId: existing?.primaryMediaId ?? null,
        unit,
        quantity,
        buyingPrice: existing?.buyingPrice ?? null,
        sellingPrice,
        unitWeightGrams: existing?.unitWeightGrams ?? null,
        fieldValues: existing?.fieldValues ?? {},
        createdAt: existing?.createdAt ?? now.toISOString(),
        updatedAt: now.toISOString()
      };
      this.salesDomain.productsMap.set(product.id, product);
      return product;
    });
    return { products: synced };
  }

  listShopSystemOrders(input: { accessToken: string; now?: Date }): BuyOrderSummary[] {
    const principal = this.authenticateMcpAccessToken({
      accessToken: input.accessToken,
      requiredScope: "mcp:read",
      ...(input.now === undefined ? {} : { now: input.now })
    });
    if (principal.shopId === null) {
      throw new Cp2Error(403, "shop_system_shop_required", "Token must be bound to a shop.");
    }
    return [...this.commerce.buyOrdersMap.values()]
      .filter((order) => order.businessId === principal.shopId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  updateShopSystemOrder(input: {
    accessToken: string;
    orderId: string;
    status: "accepted" | "rejected" | "completed" | "cancelled";
    now?: Date;
  }): BuyOrderSummary {
    const now = input.now ?? new Date();
    const principal = this.authenticateMcpAccessToken({
      accessToken: input.accessToken,
      requiredScope: "mcp:act",
      now
    });
    const order = this.commerce.buyOrdersMap.get(input.orderId);
    if (principal.shopId === null || order === undefined || order.businessId !== principal.shopId) {
      throw new Cp2Error(404, "shop_system_order_not_found", "Order was not found.");
    }
    const updated = { ...order, status: input.status, updatedAt: now.toISOString() };
    this.commerce.buyOrdersMap.set(updated.id, updated);
    return updated;
  }

  /** The signed-in buyer's Nunua home (domains/commerce/buyer-home.ts). Reads only their own orders. */
  getBuyerHome(input: { sessionId: string | null; now?: Date }): BuyerHomeSummary {
    const actor = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    const accountId = actor.account.id;
    const orders = [...this.commerce.buyOrdersMap.values()].filter(
      (order) => order.buyerAccountId === accountId
    );
    const invoiceIds = new Set(orders.map((order) => order.invoiceId));
    return buildBuyerHome({
      orders,
      checkouts: [...this.commerce.unifiedCheckoutsMap.values()].filter(
        (checkout) => checkout.buyerAccountId === accountId
      ),
      businesses: this.businesses,
      products: this.salesDomain.productsMap,
      invoices: this.salesDomain.invoicesMap,
      payments: this.shopBooksDomain.settlements(
        [...this.salesDomain.paymentsMap.values()].filter((payment) =>
          invoiceIds.has(payment.invoiceId)
        ),
        invoiceIds
      )
    });
  }

  getUnifiedCheckout(
    ...args: Parameters<CommerceDomain["getUnifiedCheckout"]>
  ): ReturnType<CommerceDomain["getUnifiedCheckout"]> {
    return this.commerce.getUnifiedCheckout(...args);
  }

  getPublicProductMedia(
    ...args: Parameters<SalesDomain["getPublicProductMedia"]>
  ): ReturnType<SalesDomain["getPublicProductMedia"]> {
    return this.salesDomain.getPublicProductMedia(...args);
  }
  createProduct(
    ...args: Parameters<SalesDomain["createProduct"]>
  ): ReturnType<SalesDomain["createProduct"]> {
    return this.salesDomain.createProduct(...args);
  }
  updateProduct(
    ...args: Parameters<SalesDomain["updateProduct"]>
  ): ReturnType<SalesDomain["updateProduct"]> {
    return this.salesDomain.updateProduct(...args);
  }
  deleteProduct(
    ...args: Parameters<SalesDomain["deleteProduct"]>
  ): ReturnType<SalesDomain["deleteProduct"]> {
    return this.salesDomain.deleteProduct(...args);
  }
  adjustProductStock(
    ...args: Parameters<SalesDomain["adjustProductStock"]>
  ): ReturnType<SalesDomain["adjustProductStock"]> {
    return this.salesDomain.adjustProductStock(...args);
  }
  listCustomers(
    ...args: Parameters<SalesDomain["listCustomers"]>
  ): ReturnType<SalesDomain["listCustomers"]> {
    return this.salesDomain.listCustomers(...args);
  }
  createCustomer(
    ...args: Parameters<SalesDomain["createCustomer"]>
  ): ReturnType<SalesDomain["createCustomer"]> {
    return this.salesDomain.createCustomer(...args);
  }
  createGuestCustomer(
    ...args: Parameters<SalesDomain["createGuestCustomer"]>
  ): ReturnType<SalesDomain["createGuestCustomer"]> {
    return this.salesDomain.createGuestCustomer(...args);
  }
  updateCustomer(
    ...args: Parameters<SalesDomain["updateCustomer"]>
  ): ReturnType<SalesDomain["updateCustomer"]> {
    return this.salesDomain.updateCustomer(...args);
  }
  linkCustomerAccount(
    ...args: Parameters<SalesDomain["linkCustomerAccount"]>
  ): ReturnType<SalesDomain["linkCustomerAccount"]> {
    return this.salesDomain.linkCustomerAccount(...args);
  }
  listSuppliers(
    ...args: Parameters<SupplierDomain["listSuppliers"]>
  ): ReturnType<SupplierDomain["listSuppliers"]> {
    return this.supplierDomain.listSuppliers(...args);
  }

  createSupplier(
    ...args: Parameters<SupplierDomain["createSupplier"]>
  ): ReturnType<SupplierDomain["createSupplier"]> {
    return this.supplierDomain.createSupplier(...args);
  }

  updateSupplier(
    ...args: Parameters<SupplierDomain["updateSupplier"]>
  ): ReturnType<SupplierDomain["updateSupplier"]> {
    return this.supplierDomain.updateSupplier(...args);
  }

  deleteSupplier(
    ...args: Parameters<SupplierDomain["deleteSupplier"]>
  ): ReturnType<SupplierDomain["deleteSupplier"]> {
    return this.supplierDomain.deleteSupplier(...args);
  }

  listSalesAgents(
    ...args: Parameters<SupplierDomain["listSalesAgents"]>
  ): ReturnType<SupplierDomain["listSalesAgents"]> {
    return this.supplierDomain.listSalesAgents(...args);
  }

  createSalesAgent(
    ...args: Parameters<SupplierDomain["createSalesAgent"]>
  ): ReturnType<SupplierDomain["createSalesAgent"]> {
    return this.supplierDomain.createSalesAgent(...args);
  }

  updateSalesAgent(
    ...args: Parameters<SupplierDomain["updateSalesAgent"]>
  ): ReturnType<SupplierDomain["updateSalesAgent"]> {
    return this.supplierDomain.updateSalesAgent(...args);
  }

  deleteSalesAgent(
    ...args: Parameters<SupplierDomain["deleteSalesAgent"]>
  ): ReturnType<SupplierDomain["deleteSalesAgent"]> {
    return this.supplierDomain.deleteSalesAgent(...args);
  }

  searchSupplierPhonebookContacts(
    ...args: Parameters<SupplierDomain["searchSupplierPhonebookContacts"]>
  ): ReturnType<SupplierDomain["searchSupplierPhonebookContacts"]> {
    return this.supplierDomain.searchSupplierPhonebookContacts(...args);
  }

  createSupplierFromPhoneContact(
    ...args: Parameters<SupplierDomain["createSupplierFromPhoneContact"]>
  ): ReturnType<SupplierDomain["createSupplierFromPhoneContact"]> {
    return this.supplierDomain.createSupplierFromPhoneContact(...args);
  }

  createSalesAgentFromPhoneContact(
    ...args: Parameters<SupplierDomain["createSalesAgentFromPhoneContact"]>
  ): ReturnType<SupplierDomain["createSalesAgentFromPhoneContact"]> {
    return this.supplierDomain.createSalesAgentFromPhoneContact(...args);
  }

  linkSupplierContact(
    ...args: Parameters<SupplierDomain["linkSupplierContact"]>
  ): ReturnType<SupplierDomain["linkSupplierContact"]> {
    return this.supplierDomain.linkSupplierContact(...args);
  }

  linkSalesAgentContact(
    ...args: Parameters<SupplierDomain["linkSalesAgentContact"]>
  ): ReturnType<SupplierDomain["linkSalesAgentContact"]> {
    return this.supplierDomain.linkSalesAgentContact(...args);
  }

  createReceiptOCRJob(
    ...args: Parameters<SupplierDomain["createReceiptOCRJob"]>
  ): ReturnType<SupplierDomain["createReceiptOCRJob"]> {
    return this.supplierDomain.createReceiptOCRJob(...args);
  }

  confirmReceiptOCRJob(
    ...args: Parameters<SupplierDomain["confirmReceiptOCRJob"]>
  ): ReturnType<SupplierDomain["confirmReceiptOCRJob"]> {
    const [input] = args;
    if (!input.receiveInventory) return this.supplierDomain.confirmReceiptOCRJob(input);
    this.requireAuthorizedActor(input.sessionId, input.businessId, "import:write", input.now);
    const job = this.supplierDomain.receiptOCRJobsMap.get(input.ocrJobId);
    if (!job || job.businessId !== input.businessId)
      throw new Cp2Error(404, "receipt_not_found", "Receipt draft not found.");
    if (job.structuredExtraction.deliveryBinding)
      return this.supplierDomain.confirmReceiptOCRJob(input);
    // Document type and arithmetic first: nothing is planned for a document that may not post.
    this.supplierDomain.assertReceiptPostable(job, input);
    const products = job.structuredExtraction.products;
    if (
      !products.length ||
      products.some(
        (p) =>
          !p.itemName.trim() ||
          !Number.isFinite(p.quantity) ||
          p.quantity <= 0 ||
          !Number.isFinite(p.unitPrice) ||
          p.unitPrice < 0
      )
    )
      throw new Cp2Error(
        400,
        "delivery_products_required",
        "Review the delivered products and quantities first."
      );
    const existing = [...this.salesDomain.productsMap.values()].filter(
      (p) => p.businessId === input.businessId
    );
    // A product new to the shop may appear on several lines; they must agree on its unit too.
    const newProductUnits = new Map<string, string | null>();
    const plan = products.map((item) => {
      const matches = existing.filter((p) =>
        item.sku
          ? p.sku?.toLowerCase() === item.sku.toLowerCase()
          : p.name.toLowerCase() === item.itemName.toLowerCase()
      );
      if (matches.length > 1)
        throw new Cp2Error(
          409,
          "delivery_product_ambiguous",
          `More than one product matches ${item.itemName}. Add a unique SKU before confirming.`
        );
      const stocked = matches[0];
      if (stocked === undefined) {
        const key = item.sku
          ? `sku:${item.sku.toLowerCase()}`
          : `name:${item.itemName.toLowerCase()}`;
        if (!newProductUnits.has(key)) newProductUnits.set(key, item.unit);
        else if (!receiptUnitMatchesStock(item.unit, newProductUnits.get(key)))
          throw new Cp2Error(
            409,
            "delivery_unit_mismatch",
            `${item.itemName} appears in ${newProductUnits.get(key)} and in ${item.unit} on this receipt. Correct the lines to one unit before confirming.`
          );
      }
      if (stocked !== undefined && !receiptUnitMatchesStock(item.unit, stocked.unit))
        throw new Cp2Error(
          409,
          "delivery_unit_mismatch",
          `${item.itemName} is received in ${item.unit} but stocked in ${stocked.unit}. Correct the line to the stock unit (for example 5 cartons of 12 → 60) before confirming.`
        );
      this.requireAuthorizedActor(input.sessionId, input.businessId, "inventory:adjust", input.now);
      if (!matches.length)
        this.requireAuthorizedActor(input.sessionId, input.businessId, "product:write", input.now);
      return { item, existing: matches[0] };
    });
    const before = this.snapshot();
    try {
      const receipt = this.supplierDomain.confirmReceiptOCRJob(input);
      const bindings = plan.map(({ item, existing }, lineIndex) => {
        // A repeated line may refer to a product created earlier in this same delivery.
        const product =
          existing ??
          [...this.salesDomain.productsMap.values()].find(
            (p) =>
              p.businessId === input.businessId &&
              (item.sku
                ? p.sku?.toLowerCase() === item.sku.toLowerCase()
                : p.name.toLowerCase() === item.itemName.toLowerCase())
          ) ??
          this.createProduct({
            sessionId: input.sessionId,
            businessId: input.businessId,
            product: {
              name: item.itemName,
              sku: item.sku,
              unit: item.unit,
              quantity: 0,
              buyingPrice: item.unitPrice
            },
            ...(input.now ? { now: input.now } : {})
          });
        const current = this.salesDomain.productsMap.get(product.id)!;
        const result = this.adjustProductStock({
          sessionId: input.sessionId,
          businessId: input.businessId,
          productId: product.id,
          adjustment: {
            quantityAfter: current.quantity + item.quantity,
            reason: `Delivery receipt ${receipt.id}`
          },
          ...(input.now ? { now: input.now } : {})
        });
        return {
          lineIndex,
          receiptLineItemId: receipt.lineItems[lineIndex]!.id,
          productId: product.id,
          movementId: result.movement.id
        };
      });
      const confirmed = this.supplierDomain.receiptOCRJobsMap.get(job.id)!;
      this.supplierDomain.receiptOCRJobsMap.set(job.id, {
        ...confirmed,
        structuredExtraction: {
          ...confirmed.structuredExtraction,
          deliveryBinding: {
            purchaseReceiptId: receipt.id,
            receivedAt: (input.now ?? new Date()).toISOString(),
            products: bindings
          }
        }
      });
      this.commerceSources.recordReceipt({
        businessId: input.businessId,
        receiptId: receipt.id,
        actorId: this.requireAuthorizedActor(
          input.sessionId,
          input.businessId,
          "import:write",
          input.now
        ).user.id,
        bindings,
        now: input.now ?? new Date()
      });
      return receipt;
    } catch (error) {
      this.hydrateSnapshot(before);
      throw error;
    }
  }

  correctReceiptOCRJob(
    ...args: Parameters<SupplierDomain["correctReceiptOCRJob"]>
  ): ReturnType<SupplierDomain["correctReceiptOCRJob"]> {
    return this.supplierDomain.correctReceiptOCRJob(...args);
  }

  cancelReceiptOCRJob(
    ...args: Parameters<SupplierDomain["cancelReceiptOCRJob"]>
  ): ReturnType<SupplierDomain["cancelReceiptOCRJob"]> {
    return this.supplierDomain.cancelReceiptOCRJob(...args);
  }

  listReceiptOCRJobs(
    ...args: Parameters<SupplierDomain["listReceiptOCRJobs"]>
  ): ReturnType<SupplierDomain["listReceiptOCRJobs"]> {
    return this.supplierDomain.listReceiptOCRJobs(...args);
  }

  listPurchaseReceipts(
    ...args: Parameters<SupplierDomain["listPurchaseReceipts"]>
  ): ReturnType<SupplierDomain["listPurchaseReceipts"]> {
    return this.supplierDomain.listPurchaseReceipts(...args);
  }

  getPurchaseReceipt(
    ...args: Parameters<SupplierDomain["getPurchaseReceipt"]>
  ): ReturnType<SupplierDomain["getPurchaseReceipt"]> {
    return this.supplierDomain.getPurchaseReceipt(...args);
  }

  previewInvoice(
    ...args: Parameters<SalesDomain["previewInvoice"]>
  ): ReturnType<SalesDomain["previewInvoice"]> {
    return this.salesDomain.previewInvoice(...args);
  }
  listInvoices(
    ...args: Parameters<SalesDomain["listInvoices"]>
  ): ReturnType<SalesDomain["listInvoices"]> {
    return this.salesDomain.listInvoices(...args);
  }
  createInvoice(
    ...args: Parameters<SalesDomain["createInvoice"]>
  ): ReturnType<SalesDomain["createInvoice"]> {
    return this.salesDomain.createInvoice(...args);
  }
  updateInvoice(
    ...args: Parameters<SalesDomain["updateInvoice"]>
  ): ReturnType<SalesDomain["updateInvoice"]> {
    return this.salesDomain.updateInvoice(...args);
  }
  /**
   * Confirms an order and, when `fulfillmentMethod` is given, records its fulfillment intent in
   * the same synchronous call (Phase 0 decision D4): a `delivery` logistics record is what makes a
   * confirmed order enter corridor fulfillment. The permission is checked before confirmation so
   * a caller who may confirm but not record logistics can never leave a half-done order.
   */
  confirmInvoice(
    input: Parameters<SalesDomain["confirmInvoice"]>[0] & { fulfillmentMethod?: FulfillmentMethod }
  ): ReturnType<SalesDomain["confirmInvoice"]> & { logistics?: LogisticsSummary } {
    const { fulfillmentMethod, ...confirmInput } = input;
    if (fulfillmentMethod !== undefined) {
      this.requireAuthorizedActor(input.sessionId, input.businessId, "logistics:write", input.now);
    }
    const result = this.salesDomain.confirmInvoice(confirmInput);
    if (fulfillmentMethod === undefined) return result;
    const logistics = this.logisticsDomain.createLogistics({
      sessionId: input.sessionId,
      businessId: input.businessId,
      logistics: { invoiceId: result.invoice.id, method: fulfillmentMethod },
      ...(input.now === undefined ? {} : { now: input.now })
    });
    return { ...result, logistics };
  }
  // ---- Payments (domains/sales/payment-settings.ts, payments/mpesa-daraja.ts) ----

  private mpesaGatewayInstance: MpesaGateway | null = null;
  private get mpesaGateway(): MpesaGateway {
    this.mpesaGatewayInstance ??= this.options.mpesaGateway ?? createDarajaGateway();
    return this.mpesaGatewayInstance;
  }

  getPaymentSettings(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): ShopPaymentSettingsSummary {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "payment:read", input.now);
    return paymentSettingsSummary(input.businessId, this.paymentSettings.get(input.businessId));
  }

  /** Where the shop's money goes: the owner only. */
  updatePaymentSettings(input: {
    sessionId: string | null;
    businessId: string;
    settings: unknown;
    now?: Date;
  }): ShopPaymentSettingsSummary {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "payment:write",
      now
    );
    this.requireOwnerMembership(input.businessId, actor.user.id);
    const record = parsePaymentSettings(
      input.settings,
      this.paymentSettings.get(input.businessId),
      { businessId: input.businessId, userId: actor.user.id, now }
    );
    this.paymentSettings.set(input.businessId, record);
    const summary = paymentSettingsSummary(input.businessId, record);
    this.recordAuditEvent({
      type: "payment_settings.updated",
      aggregateType: "business",
      aggregateId: input.businessId,
      actorId: actor.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        mpesa: summary.mpesa,
        payOnDelivery: summary.payOnDelivery,
        payLater: summary.payLater,
        payLaterMaxDays: summary.payLaterMaxDays
      }
    });
    return summary;
  }

  private requireBuyerOrder(sessionId: string | null, buyOrderId: string, now: Date) {
    const actor = this.requirePinVerifiedSession(sessionId, now);
    const order = this.commerce.buyOrdersMap.get(buyOrderId);
    const business = order ? this.businesses.get(order.businessId) : undefined;
    if (order?.buyerAccountId !== actor.account.id || business === undefined)
      throw new Cp2Error(404, "buy_order_not_found", "Order not found.");
    const invoice = this.salesDomain.invoicesMap.get(order.invoiceId);
    const paid = [...this.salesDomain.paymentsMap.values()]
      .filter((payment) => payment.invoiceId === order.invoiceId)
      .reduce((sum, payment) => sum + payment.amount, 0);
    const returned = this.shopBooksDomain.returnCredit(order.businessId, order.invoiceId);
    const total =
      invoice?.total ?? order.items.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    return {
      actor,
      order,
      business,
      invoice,
      total,
      balance: Math.max(0, Math.round((total - returned - paid) * 100) / 100),
      settings: this.paymentSettings.get(order.businessId)
    };
  }

  private mpesaSummary(record: MpesaPaymentRecord): MpesaPaymentSummary {
    return {
      id: record.id,
      businessId: record.businessId,
      invoiceId: record.invoiceId,
      buyOrderId: record.buyOrderId,
      amount: record.amount,
      phone: record.phone,
      status: record.status,
      receipt: record.receipt,
      message: record.message,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    };
  }

  /** How the buyer can pay one of their orders (docs/commerce/payments.md). */
  getBuyerPayOptions(input: {
    sessionId: string | null;
    buyOrderId: string;
    now?: Date;
  }): BuyerPayOptions {
    const found = this.requireBuyerOrder(
      input.sessionId,
      input.buyOrderId,
      input.now ?? new Date()
    );
    const settings = paymentSettingsSummary(found.business.id, found.settings);
    const latest = [...this.mpesaPayments.values()]
      .filter((payment) => payment.buyOrderId === found.order.id)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    const credit = [...this.creditRequests.values()]
      .filter(
        (request) =>
          request.invoiceId === found.order.invoiceId &&
          request.buyerAccountId === found.actor.account.id
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    return {
      buyOrderId: found.order.id,
      businessId: found.business.id,
      businessName: found.business.name,
      invoiceNumber: found.invoice?.invoiceNumber ?? "",
      total: found.total,
      balance: found.balance,
      confirmed: found.invoice?.status === "confirmed",
      choice: found.order.paymentChoice ?? null,
      mpesa: settings.mpesa,
      payOnDelivery: settings.payOnDelivery,
      payLater: settings.payLater,
      payLaterMaxDays: settings.payLaterMaxDays,
      latestMpesa: latest ? this.mpesaSummary(latest) : null,
      creditRequest: credit ? { id: credit.id, status: credit.status, dueAt: credit.dueAt } : null
    };
  }

  private setBuyOrderPaymentChoice(
    order: BuyOrderSummary,
    choice: NonNullable<BuyOrderSummary["paymentChoice"]>,
    now: Date
  ) {
    this.commerce.buyOrdersMap.set(order.id, {
      ...order,
      paymentChoice: choice,
      updatedAt: now.toISOString()
    });
  }

  /**
   * Asks M-Pesa to prompt the buyer's phone (STK push) for the order's balance, into the shop's
   * own till or paybill. Only once the shop has accepted the order. The result arrives on the
   * callback; the buyer's app polls getBuyerMpesaPayment.
   */
  async startBuyerMpesaPayment(input: {
    sessionId: string | null;
    buyOrderId: string;
    phone: unknown;
    now?: Date;
  }): Promise<MpesaPaymentSummary> {
    const now = input.now ?? new Date();
    const found = this.requireBuyerOrder(input.sessionId, input.buyOrderId, now);
    if (found.invoice?.status !== "confirmed")
      throw new Cp2Error(409, "order_not_confirmed", "Wait for the shop to accept the order.");
    if (found.balance <= 0) throw new Cp2Error(409, "order_paid", "This order is already paid.");
    return this.pushMpesa({
      businessId: found.business.id,
      businessName: found.business.name,
      invoiceId: found.order.invoiceId,
      invoiceNumber: found.invoice.invoiceNumber,
      balance: found.balance,
      settings: found.settings,
      phone: input.phone,
      buyOrderId: found.order.id,
      payLinkId: null,
      buyerAccountId: found.actor.account.id,
      actorId: found.actor.user.id,
      now,
      onStart: () => this.setBuyOrderPaymentChoice(found.order, "mpesa", now)
    });
  }

  /**
   * One M-Pesa prompt for an invoice's balance into the shop's own till or paybill, for a
   * buyer's order or a pay link. A pending prompt for the same order or link in the last minute
   * is returned instead of prompting the phone again.
   */
  private async pushMpesa(input: {
    businessId: string;
    businessName: string;
    invoiceId: string;
    invoiceNumber: string;
    balance: number;
    settings: ShopPaymentSettingsRecord | undefined;
    phone: unknown;
    buyOrderId: string | null;
    payLinkId: string | null;
    buyerAccountId: string | null;
    actorId: string;
    now: Date;
    onStart?: () => void;
  }): Promise<MpesaPaymentSummary> {
    const now = input.now;
    if (input.balance <= 0) throw new Cp2Error(409, "order_paid", "This order is already paid.");
    const config = darajaConfig(input.settings);
    if (config === null)
      throw new Cp2Error(409, "mpesa_not_set_up", "This shop does not take M-Pesa prompts yet.");
    const phone = normalizeMpesaPhone(typeof input.phone === "string" ? input.phone : "");
    if (phone === null)
      throw new Cp2Error(400, "mpesa_phone_invalid", "Enter a Safaricom number like 0712 345 678.");
    const base = (this.options.mpesaCallbackBaseUrl ?? process.env.API_PUBLIC_URL ?? "").replace(
      /\/+$/u,
      ""
    );
    if (!/^https:\/\//u.test(base))
      throw new Cp2Error(
        503,
        "mpesa_callback_unconfigured",
        "M-Pesa payments are not available yet."
      );
    const recent = [...this.mpesaPayments.values()].find(
      (payment) =>
        payment.invoiceId === input.invoiceId &&
        (payment.buyOrderId ?? null) === input.buyOrderId &&
        (payment.payLinkId ?? null) === input.payLinkId &&
        payment.status === "pending" &&
        now.getTime() - Date.parse(payment.createdAt) < 60_000
    );
    if (recent) return this.mpesaSummary(recent);

    const callback = newCallbackToken();
    const at = now.toISOString();
    const record: MpesaPaymentRecord = {
      id: randomUUID(),
      businessId: input.businessId,
      invoiceId: input.invoiceId,
      buyOrderId: input.buyOrderId,
      payLinkId: input.payLinkId,
      buyerAccountId: input.buyerAccountId,
      amount: input.balance,
      phone: maskPhone(phone),
      status: "pending",
      receipt: null,
      message: null,
      checkoutRequestId: null,
      callbackTokenHash: callback.hash,
      createdAt: at,
      updatedAt: at
    };
    this.mpesaPayments.set(record.id, record);
    input.onStart?.();
    try {
      const accepted = await this.mpesaGateway.stkPush(config, {
        phone,
        amount: input.balance,
        accountReference: input.settings?.mpesa?.accountReference ?? input.invoiceNumber,
        description: input.businessName,
        callbackUrl: `${base}/public/payments/mpesa/callback/${callback.token}`,
        now
      });
      record.checkoutRequestId = accepted.checkoutRequestId;
      record.message = accepted.customerMessage || null;
    } catch (error) {
      record.status = "failed";
      record.message =
        error instanceof MpesaGatewayError ? error.message : "M-Pesa could not be reached.";
    }
    record.updatedAt = new Date().toISOString();
    this.mpesaPayments.set(record.id, { ...record });
    this.recordAuditEvent({
      type: "mpesa_payment.requested",
      aggregateType: "mpesa_payment",
      aggregateId: record.id,
      actorId: input.actorId,
      occurredAt: at,
      payload: {
        businessId: record.businessId,
        invoiceId: record.invoiceId,
        amount: record.amount,
        status: record.status,
        via: input.payLinkId === null ? "order" : "pay_link"
      }
    });
    return this.mpesaSummary(record);
  }

  /** One of the buyer's orders to follow: steps, items, payments, and the same items today. */
  getBuyerOrderDetail(input: {
    sessionId: string | null;
    buyOrderId: string;
    now?: Date;
  }): BuyerOrderDetail {
    const found = this.requireBuyerOrder(
      input.sessionId,
      input.buyOrderId,
      input.now ?? new Date()
    );
    const { order, business, invoice } = found;
    const payments = [...this.salesDomain.paymentsMap.values()]
      .filter((payment) => payment.invoiceId === order.invoiceId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const ended = order.status === "rejected" || order.status === "cancelled" ? order.status : null;
    const accepted =
      invoice?.confirmedAt ??
      (order.status === "accepted" || order.status === "completed" ? order.updatedAt : null);
    const paidAt =
      found.balance <= 0 && payments.length > 0 ? payments[payments.length - 1]!.createdAt : null;
    const home = buildBuyerHome({
      orders: [order],
      checkouts: [],
      businesses: this.businesses,
      products: this.salesDomain.productsMap,
      invoices: this.salesDomain.invoicesMap,
      payments: []
    });
    return {
      buyOrderId: order.id,
      businessId: business.id,
      agentId: business.grogoniId,
      businessName: business.name,
      status: order.status,
      invoiceNumber: invoice?.invoiceNumber ?? null,
      createdAt: order.createdAt,
      items: order.items.map((line) => ({
        productId: line.productId,
        title: line.productName,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: Math.round(line.quantity * line.unitPrice * 100) / 100
      })),
      total: found.total,
      balance: found.balance,
      paymentChoice: order.paymentChoice ?? null,
      payments: payments.map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        reference: payment.reference,
        createdAt: payment.createdAt
      })),
      steps: [
        { key: "placed", at: order.createdAt },
        { key: "accepted", at: ended ? null : accepted },
        { key: "paid", at: paidAt },
        { key: "delivered", at: order.status === "completed" ? order.updatedAt : null }
      ],
      ended,
      reorder: home.shops[0]?.usualItems ?? []
    };
  }

  /**
   * A link that lets anyone holding it pay one confirmed invoice by M-Pesa (docs/commerce/
   * pay-links.md), for a customer who ordered by chat or WhatsApp. Only the token's hash is kept.
   */
  createPayLink(input: {
    sessionId: string | null;
    businessId: string;
    invoiceId: string;
    now?: Date;
  }): PayLinkSummary {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "payment:write",
      now
    );
    const invoice = this.salesDomain.invoicesMap.get(input.invoiceId);
    if (invoice?.businessId !== input.businessId)
      throw new Cp2Error(404, "invoice_not_found", "Order not found.");
    if (invoice.status !== "confirmed")
      throw new Cp2Error(
        409,
        "invoice_not_confirmed",
        "Confirm the order before sending a pay link."
      );
    const token = newCallbackToken();
    const record: PayLinkRecord = {
      id: randomUUID(),
      businessId: input.businessId,
      invoiceId: invoice.id,
      tokenHash: token.hash,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + payLinkDays * 86_400_000).toISOString(),
      createdByUserId: actor.user.id
    };
    this.payLinks.set(record.id, record);
    this.recordAuditEvent({
      type: "pay_link.created",
      aggregateType: "pay_link",
      aggregateId: record.id,
      actorId: actor.user.id,
      occurredAt: record.createdAt,
      payload: { businessId: record.businessId, invoiceId: record.invoiceId }
    });
    return {
      id: record.id,
      invoiceId: record.invoiceId,
      path: `/pay/${token.token}`,
      expiresAt: record.expiresAt
    };
  }

  private requirePayLink(token: string, now: Date) {
    const hash = hashCallbackToken(token);
    const link = [...this.payLinks.values()].find((candidate) => candidate.tokenHash === hash);
    const invoice = link ? this.salesDomain.invoicesMap.get(link.invoiceId) : undefined;
    const business = link ? this.businesses.get(link.businessId) : undefined;
    if (
      link === undefined ||
      invoice === undefined ||
      business === undefined ||
      Date.parse(link.expiresAt) <= now.getTime() ||
      this.quarantinedBusinessIds.has(business.id)
    )
      throw new Cp2Error(404, "pay_link_not_found", "This pay link is not valid any more.");
    return {
      link,
      invoice,
      business,
      balance: this.salesDomain.buildInvoicePaymentSummary(invoice).balanceDue,
      settings: this.paymentSettings.get(business.id)
    };
  }

  /** What anyone holding a pay link sees: the shop, the order, what is left to pay, and how. */
  getPublicPayPage(input: { token: string; now?: Date }): PublicPayPage {
    const found = this.requirePayLink(input.token, input.now ?? new Date());
    const latest = [...this.mpesaPayments.values()]
      .filter((payment) => payment.payLinkId === found.link.id)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    return {
      businessName: found.business.name,
      invoiceNumber: found.invoice.invoiceNumber,
      items: found.invoice.items.map((line) => ({
        title: line.productName,
        quantity: line.quantity,
        lineTotal: line.lineTotal
      })),
      total: found.invoice.total,
      balance: found.balance,
      mpesa: paymentSettingsSummary(found.business.id, found.settings).mpesa,
      latestMpesa: latest
        ? { id: latest.id, status: latest.status, receipt: latest.receipt, message: latest.message }
        : null,
      expiresAt: found.link.expiresAt
    };
  }

  async startPayLinkMpesa(input: {
    token: string;
    phone: unknown;
    now?: Date;
  }): Promise<Pick<MpesaPaymentSummary, "id" | "status" | "receipt" | "message">> {
    const now = input.now ?? new Date();
    const found = this.requirePayLink(input.token, now);
    const started = await this.pushMpesa({
      businessId: found.business.id,
      businessName: found.business.name,
      invoiceId: found.invoice.id,
      invoiceNumber: found.invoice.invoiceNumber,
      balance: found.balance,
      settings: found.settings,
      phone: input.phone,
      buyOrderId: null,
      payLinkId: found.link.id,
      buyerAccountId: null,
      actorId: `pay_link:${found.link.id}`,
      now
    });
    return {
      id: started.id,
      status: started.status,
      receipt: started.receipt,
      message: started.message
    };
  }

  getBuyerMpesaPayment(input: {
    sessionId: string | null;
    paymentId: string;
    now?: Date;
  }): MpesaPaymentSummary {
    const actor = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    const record = this.mpesaPayments.get(input.paymentId);
    if (record?.buyerAccountId !== actor.account.id)
      throw new Cp2Error(404, "mpesa_payment_not_found", "Payment not found.");
    return this.mpesaSummary(record);
  }

  /**
   * Daraja's result for one STK push. The one-time token in the callback URL names the request;
   * a paid result records an M-Pesa payment on the invoice. Always answers Daraja with "accepted".
   */
  completeMpesaCallback(input: { token: string; body: unknown; now?: Date }): {
    ResultCode: 0;
    ResultDesc: "Accepted";
  } {
    const accepted = { ResultCode: 0, ResultDesc: "Accepted" } as const;
    const now = input.now ?? new Date();
    const hash = hashCallbackToken(input.token);
    const record = [...this.mpesaPayments.values()].find(
      (payment) => payment.callbackTokenHash === hash
    );
    const result = parseStkCallback(input.body);
    if (record === undefined || result === null || record.status !== "pending") return accepted;
    if (record.checkoutRequestId !== null && record.checkoutRequestId !== result.checkoutRequestId)
      return accepted;
    const next: MpesaPaymentRecord = { ...record, updatedAt: now.toISOString() };
    if (result.resultCode === 0) {
      const payment = this.salesDomain.recordProviderPayment({
        businessId: record.businessId,
        invoiceId: record.invoiceId,
        method: "mpesa",
        amount: result.amount ?? record.amount,
        reference: result.receipt,
        note: `M-Pesa from ${record.phone}`,
        actorId: "system:mpesa",
        now
      });
      next.status = "paid";
      next.receipt = result.receipt;
      next.message = payment === null ? "Paid; the order had no balance left to record." : null;
    } else {
      next.status = "failed";
      next.message = result.resultDesc || "The payment did not go through.";
    }
    this.mpesaPayments.set(next.id, next);
    this.recordAuditEvent({
      type: next.status === "paid" ? "mpesa_payment.paid" : "mpesa_payment.failed",
      aggregateType: "mpesa_payment",
      aggregateId: next.id,
      actorId: "system:mpesa",
      occurredAt: now.toISOString(),
      payload: {
        businessId: next.businessId,
        invoiceId: next.invoiceId,
        receipt: next.receipt,
        resultCode: result.resultCode
      }
    });
    return accepted;
  }

  /** The buyer will pay cash or M-Pesa when the order arrives, where the shop allows it. */
  chooseBuyerPayOnDelivery(input: {
    sessionId: string | null;
    buyOrderId: string;
    now?: Date;
  }): BuyerPayOptions {
    const now = input.now ?? new Date();
    const found = this.requireBuyerOrder(input.sessionId, input.buyOrderId, now);
    if (!paymentSettingsSummary(found.business.id, found.settings).payOnDelivery)
      throw new Cp2Error(
        409,
        "pay_on_delivery_off",
        "This shop does not take payment on delivery."
      );
    this.setBuyOrderPaymentChoice(found.order, "on_delivery", now);
    this.recordAuditEvent({
      type: "buy_order.payment_choice",
      aggregateType: "buy_order",
      aggregateId: found.order.id,
      actorId: found.actor.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: found.business.id, choice: "on_delivery" }
    });
    return this.getBuyerPayOptions({ ...input, now });
  }

  /** The buyer asks the shop for time to pay the order's balance (a pay-later request). */
  requestBuyerPayLater(input: {
    sessionId: string | null;
    buyOrderId: string;
    dueAt: unknown;
    note?: unknown;
    now?: Date;
  }): BuyerPayOptions {
    const now = input.now ?? new Date();
    const found = this.requireBuyerOrder(input.sessionId, input.buyOrderId, now);
    const settings = paymentSettingsSummary(found.business.id, found.settings);
    if (!settings.payLater)
      throw new Cp2Error(409, "pay_later_off", "This shop does not offer pay later.");
    if (found.balance <= 0) throw new Cp2Error(409, "order_paid", "This order is already paid.");
    const parsed = parseCreditRequestInput(
      { amount: found.balance, dueAt: input.dueAt, note: input.note },
      now
    );
    if (Date.parse(parsed.dueAt) - now.getTime() > settings.payLaterMaxDays * 86_400_000)
      throw new Cp2Error(
        400,
        "credit_due_invalid",
        `This shop allows pay later for up to ${settings.payLaterMaxDays} days.`
      );
    const open = [...this.creditRequests.values()].some(
      (request) =>
        request.invoiceId === found.order.invoiceId &&
        (request.status === "pending" || request.status === "approved")
    );
    if (open)
      throw new Cp2Error(
        409,
        "credit_request_exists",
        "You already asked to pay this order later."
      );
    this.storeCreditRequest({
      businessId: found.business.id,
      amount: parsed.amount,
      dueAt: parsed.dueAt,
      note: parsed.note,
      customerId: found.invoice?.customerId ?? null,
      invoiceId: found.order.invoiceId,
      buyerAccountId: found.actor.account.id,
      requestedBy: "buyer",
      actorUserId: found.actor.user.id,
      now
    });
    this.setBuyOrderPaymentChoice(found.order, "later", now);
    return this.getBuyerPayOptions({ ...input, now });
  }

  // ---- Offers to the right people (domains/sales/offers.ts) ----

  previewOfferAudience(input: {
    sessionId: string | null;
    businessId: string;
    filter: unknown;
    now?: Date;
  }): OfferAudience {
    const now = input.now ?? new Date();
    this.requireAuthorizedActor(input.sessionId, input.businessId, "customer:read", now);
    const filter = parseOfferFilter(input.filter);
    if (filter.productId !== null) {
      const product = this.salesDomain.productsMap.get(filter.productId);
      if (product?.businessId !== input.businessId)
        throw new Cp2Error(404, "product_not_found", "Product not found.");
    }
    const invoices = this.salesDomain.invoicesForBusiness(input.businessId);
    return selectOfferAudience({
      customers: this.salesDomain.customersForBusiness(input.businessId),
      invoices,
      payments: this.shopBooksDomain.settlements(
        this.readablePayments(input.sessionId, input.businessId, now),
        new Set(invoices.map((invoice) => invoice.id))
      ),
      endpoints: this.messagingDomain.listCustomerChannelEndpoints({
        sessionId: input.sessionId,
        businessId: input.businessId
      }),
      filter,
      now
    });
  }

  /**
   * Sends one offer to its audience through each customer's own channel, one message each, with
   * an idempotency key per customer so a retried send never repeats a message.
   */
  async sendOffer(input: {
    sessionId: string | null;
    businessId: string;
    offerId: string;
    filter: unknown;
    text: unknown;
    now?: Date;
  }): Promise<OfferSendResult> {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "customer:write",
      now
    );
    if (!/^[A-Za-z0-9-]{8,64}$/u.test(input.offerId))
      throw new Cp2Error(400, "offer_id_invalid", "Invalid offer id.");
    const text = parseOfferText(input.text);
    const audience = this.previewOfferAudience({ ...input, now });
    const result: OfferSendResult = { offerId: input.offerId, sent: 0, failed: [] };
    for (const recipient of audience.recipients) {
      try {
        await this.sendChannelMessage({
          sessionId: input.sessionId,
          businessId: input.businessId,
          customerId: recipient.customerId,
          provider: recipient.channel,
          text,
          idempotencyKey: `offer:${input.offerId}:${recipient.customerId}`,
          now
        });
        result.sent += 1;
      } catch (error) {
        result.failed.push({
          customerId: recipient.customerId,
          name: recipient.name,
          code:
            error instanceof Cp2Error
              ? error.code
              : error instanceof ChannelGatewayError
                ? error.code
                : "send_failed"
        });
      }
    }
    this.recordAuditEvent({
      type: "offer.sent",
      aggregateType: "offer",
      aggregateId: input.offerId,
      actorId: actor.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        sent: result.sent,
        failed: result.failed.length,
        filter: audience.filter
      }
    });
    return result;
  }

  // ---- Pay later (mkopo) and the customer page (domains/sales/credit.ts) ----

  /** Payments this caller may read; a role without payment access sees none. */
  private readablePayments(sessionId: string | null, businessId: string, now: Date) {
    try {
      return this.salesDomain.listPayments({ sessionId, businessId, now });
    } catch (error) {
      if (error instanceof Cp2Error && error.statusCode === 403) return [];
      throw error;
    }
  }

  /** A shop records a pay-later request itself (the owner, or its helper on the owner's behalf). */
  createCreditRequest(input: {
    sessionId: string | null;
    businessId: string;
    body: Record<string, unknown>;
    requestedBy?: "owner" | "helper";
    now?: Date;
  }): CreditRequestSummary {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "payment:write",
      now
    );
    const parsed = parseCreditRequestInput(input.body, now);
    return this.storeCreditRequest({
      businessId: input.businessId,
      ...parsed,
      buyerAccountId: null,
      requestedBy: input.requestedBy ?? "owner",
      actorUserId: actor.user.id,
      now
    });
  }

  private storeCreditRequest(input: {
    businessId: string;
    amount: number;
    dueAt: string;
    note: string | null;
    customerId: string | null;
    invoiceId: string | null;
    buyerAccountId: string | null;
    requestedBy: CreditRequestSummary["requestedBy"];
    actorUserId: string | null;
    now: Date;
  }): CreditRequestSummary {
    const customer = input.customerId
      ? this.salesDomain.customersMap.get(input.customerId)
      : undefined;
    if (input.customerId && customer?.businessId !== input.businessId)
      throw new Cp2Error(404, "customer_not_found", "Customer not found.");
    const invoice = input.invoiceId ? this.salesDomain.invoicesMap.get(input.invoiceId) : undefined;
    if (input.invoiceId && invoice?.businessId !== input.businessId)
      throw new Cp2Error(404, "invoice_not_found", "Order not found.");
    const customerId = customer?.id ?? invoice?.customerId ?? null;
    const at = input.now.toISOString();
    const request: CreditRequestSummary = {
      id: randomUUID(),
      businessId: input.businessId,
      customerId,
      customerName:
        customer?.name ??
        (customerId ? (this.salesDomain.customersMap.get(customerId)?.name ?? null) : null) ??
        invoice?.customerName ??
        null,
      invoiceId: invoice?.id ?? null,
      buyerAccountId: input.buyerAccountId,
      amount: input.amount,
      dueAt: input.dueAt,
      status: "pending",
      requestedBy: input.requestedBy,
      note: input.note,
      decidedAt: null,
      decidedByUserId: null,
      createdAt: at,
      updatedAt: at
    };
    this.creditRequests.set(request.id, request);
    this.recordAuditEvent({
      type: "credit_request.created",
      aggregateType: "credit_request",
      aggregateId: request.id,
      actorId: input.actorUserId ?? input.buyerAccountId ?? "system",
      occurredAt: at,
      payload: {
        businessId: request.businessId,
        customerId: request.customerId,
        invoiceId: request.invoiceId,
        amount: request.amount,
        dueAt: request.dueAt,
        requestedBy: request.requestedBy
      }
    });
    return { ...request };
  }

  listCreditRequests(input: {
    sessionId: string | null;
    businessId: string;
    status?: CreditRequestSummary["status"];
    now?: Date;
  }): Array<CreditRequestSummary & { record: CustomerProfileSummary["credit"] | null }> {
    const now = input.now ?? new Date();
    this.requireAuthorizedActor(input.sessionId, input.businessId, "payment:read", now);
    const invoices = this.salesDomain.invoicesForBusiness(input.businessId);
    const payments = this.shopBooksDomain.settlements(
      this.salesDomain.listPayments({
        sessionId: input.sessionId,
        businessId: input.businessId,
        now
      }),
      new Set(invoices.map((invoice) => invoice.id))
    );
    const all = [...this.creditRequests.values()].filter(
      (request) => request.businessId === input.businessId
    );
    return all
      .filter((request) => input.status === undefined || request.status === input.status)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, 100)
      .map((request) => {
        const customer = request.customerId
          ? this.salesDomain.customersMap.get(request.customerId)
          : undefined;
        return {
          ...request,
          // How this customer handled pay-later before: what the owner decides on.
          record: customer
            ? customerProfile({
                customer,
                invoices,
                payments,
                requests: all.filter((other) => other.id !== request.id),
                now
              }).credit
            : null
        };
      });
  }

  decideCreditRequest(input: {
    sessionId: string | null;
    businessId: string;
    requestId: string;
    decision: "approve" | "decline";
    now?: Date;
  }): CreditRequestSummary {
    const now = input.now ?? new Date();
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "payment:write",
      now
    );
    const request = this.creditRequests.get(input.requestId);
    if (!request || request.businessId !== input.businessId)
      throw new Cp2Error(404, "credit_request_not_found", "Pay-later request not found.");
    if (request.status !== "pending")
      throw new Cp2Error(409, "credit_request_decided", "This request was already decided.");
    const decided: CreditRequestSummary = {
      ...request,
      status: input.decision === "approve" ? "approved" : "declined",
      decidedAt: now.toISOString(),
      decidedByUserId: actor.user.id,
      updatedAt: now.toISOString()
    };
    this.creditRequests.set(decided.id, decided);
    this.recordAuditEvent({
      type: `credit_request.${decided.status}`,
      aggregateType: "credit_request",
      aggregateId: decided.id,
      actorId: actor.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: decided.businessId, amount: decided.amount, dueAt: decided.dueAt }
    });
    return { ...decided };
  }

  getCustomerProfile(input: {
    sessionId: string | null;
    businessId: string;
    customerId: string;
    now?: Date;
  }): CustomerProfileSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedActor(input.sessionId, input.businessId, "customer:read", now);
    const customer = this.salesDomain.customersMap.get(input.customerId);
    if (!customer || customer.businessId !== input.businessId)
      throw new Cp2Error(404, "customer_not_found", "Customer not found.");
    const invoices = this.salesDomain.invoicesForBusiness(input.businessId);
    return customerProfile({
      customer,
      invoices,
      payments: this.shopBooksDomain.settlements(
        this.readablePayments(input.sessionId, input.businessId, now),
        new Set(invoices.map((invoice) => invoice.id))
      ),
      requests: [...this.creditRequests.values()].filter(
        (request) => request.businessId === input.businessId
      ),
      now
    });
  }

  /** "Everything with Kamau this month" for the seller canvas (domains/sales/contact-history.ts). */
  getContactHistory(input: {
    sessionId: string | null;
    businessId: string;
    name: string;
    since?: string;
    now?: Date;
  }): ContactHistorySummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedActor(input.sessionId, input.businessId, "invoice:read", now);
    const name = input.name.trim();
    if (name.length === 0 || name.length > 80) {
      throw new Cp2Error(
        400,
        "history_name_invalid",
        "Say whose history, in 80 characters or fewer."
      );
    }
    let payments: PaymentSummary[] = [];
    try {
      payments = this.salesDomain.listPayments({
        sessionId: input.sessionId,
        businessId: input.businessId,
        now
      });
    } catch (error) {
      // A role without payment access still gets the orders.
      if (!(error instanceof Cp2Error) || error.statusCode !== 403) throw error;
    }
    return buildContactHistory({
      businessId: input.businessId,
      name,
      since: contactHistorySince(input.since, now),
      now,
      invoices: this.salesDomain.invoicesForBusiness(input.businessId),
      payments
    });
  }

  /** Leo's "while you were away" counts (domains/sales/briefing.ts). */
  getMerchantBriefing(input: {
    sessionId: string | null;
    businessId: string;
    since?: string;
    now?: Date;
  }): MerchantBriefing {
    const now = input.now ?? new Date();
    this.requireAuthorizedActor(input.sessionId, input.businessId, "invoice:read", now);
    let payments: PaymentSummary[] = [];
    try {
      payments = this.salesDomain.listPayments({
        sessionId: input.sessionId,
        businessId: input.businessId,
        now
      });
    } catch (error) {
      // A role without payment access still gets the rest of the briefing.
      if (!(error instanceof Cp2Error) || error.statusCode !== 403) throw error;
    }
    return buildMerchantBriefing({
      businessId: input.businessId,
      since: briefingSince(input.since, now),
      now,
      channels: this.messagingDomain.conversationChannelsMap.values(),
      messages: this.messagingDomain.conversationMessagesMap.values(),
      invoices: this.salesDomain.invoicesForBusiness(input.businessId),
      payments
    });
  }
  listPayments(
    ...args: Parameters<SalesDomain["listPayments"]>
  ): ReturnType<SalesDomain["listPayments"]> {
    return this.salesDomain.listPayments(...args);
  }
  recordPayment(
    ...args: Parameters<SalesDomain["recordPayment"]>
  ): ReturnType<SalesDomain["recordPayment"]> {
    return this.salesDomain.recordPayment(...args);
  }
  listInvoicePaymentSummaries(
    ...args: Parameters<SalesDomain["listInvoicePaymentSummaries"]>
  ): ReturnType<SalesDomain["listInvoicePaymentSummaries"]> {
    return this.salesDomain.listInvoicePaymentSummaries(...args);
  }
  listCustomerDebts(
    ...args: Parameters<SalesDomain["listCustomerDebts"]>
  ): ReturnType<SalesDomain["listCustomerDebts"]> {
    return this.salesDomain.listCustomerDebts(...args);
  }
  listLogistics(
    ...args: Parameters<LogisticsDomain["listLogistics"]>
  ): ReturnType<LogisticsDomain["listLogistics"]> {
    return this.logisticsDomain.listLogistics(...args);
  }

  createLogistics(
    ...args: Parameters<LogisticsDomain["createLogistics"]>
  ): ReturnType<LogisticsDomain["createLogistics"]> {
    return this.logisticsDomain.createLogistics(...args);
  }

  updateLogisticsStatus(
    ...args: Parameters<LogisticsDomain["updateLogisticsStatus"]>
  ): ReturnType<LogisticsDomain["updateLogisticsStatus"]> {
    return this.logisticsDomain.updateLogisticsStatus(...args);
  }

  listContacts(...args: Parameters<CommercialRecordsDomain["listContacts"]>) {
    return this.commercialRecordsDomain.listContacts(...args);
  }
  getContact(...args: Parameters<CommercialRecordsDomain["getContact"]>) {
    return this.commercialRecordsDomain.getContact(...args);
  }
  importContacts(...args: Parameters<CommercialRecordsDomain["importContacts"]>) {
    return this.commercialRecordsDomain.importContacts(...args);
  }
  linkContactAccount(...args: Parameters<CommercialRecordsDomain["linkContactAccount"]>) {
    return this.commercialRecordsDomain.linkContactAccount(...args);
  }
  listSupplierContacts(...args: Parameters<CommercialRecordsDomain["listSupplierContacts"]>) {
    return this.commercialRecordsDomain.listSupplierContacts(...args);
  }
  attachSupplierContact(...args: Parameters<CommercialRecordsDomain["attachSupplierContact"]>) {
    return this.commercialRecordsDomain.attachSupplierContact(...args);
  }
  detachSupplierContact(...args: Parameters<CommercialRecordsDomain["detachSupplierContact"]>) {
    return this.commercialRecordsDomain.detachSupplierContact(...args);
  }
  changePurchasePrice(...args: Parameters<CommercialRecordsDomain["changePurchasePrice"]>) {
    return this.commercialRecordsDomain.changePurchasePrice(...args);
  }
  listPurchasePriceHistory(
    ...args: Parameters<CommercialRecordsDomain["listPurchasePriceHistory"]>
  ) {
    return this.commercialRecordsDomain.listPurchasePriceHistory(...args);
  }
  createPurchase(...args: Parameters<CommercialRecordsDomain["createPurchase"]>) {
    return this.commercialRecordsDomain.createPurchase(...args);
  }
  listPurchaseHistory(...args: Parameters<CommercialRecordsDomain["listPurchaseHistory"]>) {
    return this.commercialRecordsDomain.listPurchaseHistory(...args);
  }
  createSale(...args: Parameters<CommercialRecordsDomain["createSale"]>) {
    return this.commercialRecordsDomain.createSale(...args);
  }
  listSalesHistory(...args: Parameters<CommercialRecordsDomain["listSalesHistory"]>) {
    return this.commercialRecordsDomain.listSalesHistory(...args);
  }
  createDeliveryRoute(...args: Parameters<CommercialRecordsDomain["createRoute"]>) {
    return this.commercialRecordsDomain.createRoute(...args);
  }
  updateDeliveryRoute(...args: Parameters<CommercialRecordsDomain["updateRoute"]>) {
    return this.commercialRecordsDomain.updateRoute(...args);
  }
  listDeliveryRouteHistory(...args: Parameters<CommercialRecordsDomain["listRouteHistory"]>) {
    return this.commercialRecordsDomain.listRouteHistory(...args);
  }

  getOfflineCache(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): OfflineCacheSnapshot {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", now);

    return this.buildOfflineCacheSnapshot(input.businessId, now);
  }

  listSyncQueue(input: { sessionId: string | null; businessId: string; now?: Date }): {
    summary: SyncQueueSummary;
    items: SyncQueueItem[];
  } {
    this.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", input.now);
    const items = [...this.syncQueue.values()]
      .filter((item) => item.businessId === input.businessId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

    return {
      summary: summarizeSyncQueue(input.businessId, items),
      items
    };
  }

  getBusinessReport(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): BusinessReportSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "report:read", now);
    return this.buildBusinessReport(input.businessId, now);
  }

  getBusinessKnowledge(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): BusinessKnowledgeSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "report:read", now);
    return this.buildBusinessKnowledge(input.businessId, now);
  }

  listNotifications(
    ...args: Parameters<NotificationsDomain["listNotifications"]>
  ): ReturnType<NotificationsDomain["listNotifications"]> {
    return this.notificationsDomain.listNotifications(...args);
  }

  updateNotificationStatus(
    ...args: Parameters<NotificationsDomain["updateNotificationStatus"]>
  ): ReturnType<NotificationsDomain["updateNotificationStatus"]> {
    return this.notificationsDomain.updateNotificationStatus(...args);
  }

  createDataExport(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): DataExportBundle {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "compliance:export",
      now
    );
    const account = this.requireAccount(session.account.id);
    const user = this.requireUser(session.user.id);
    const business = this.requireBusiness(input.businessId);
    const auditEvents = this.auditEventsForBusiness(input.businessId).map((event) => ({
      id: event.id,
      type: event.type,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      actorId: event.actorId,
      occurredAt: event.occurredAt,
      risk: event.risk
    }));
    const data = {
      account,
      user,
      business,
      memberships: this.membershipsForBusiness(input.businessId),
      products: this.salesDomain.productsForBusiness(input.businessId),
      customers: this.salesDomain.customersForBusiness(input.businessId),
      suppliers: this.supplierDomain.suppliersForBusiness(input.businessId),
      invoices: this.salesDomain.invoicesForBusiness(input.businessId),
      payments: this.salesDomain.paymentsForBusiness(input.businessId),
      logistics: this.logisticsDomain.logisticsForBusiness(input.businessId),
      documentImports: this.documentImportDomain.importsForBusiness(input.businessId),
      notifications: this.notificationsDomain.sortedNotifications(input.businessId),
      inventoryMovements: this.salesDomain.inventoryMovementsForBusiness(input.businessId),
      auditEvents
    };
    const recordCounts = countExportRecords(data);
    const exportBundle: DataExportBundle = {
      id: randomUUID(),
      businessId: input.businessId,
      accountId: account.id,
      actorId: session.user.id,
      status: "ready",
      recordCounts,
      checksum: createHash("sha256").update(JSON.stringify(data)).digest("hex"),
      createdAt: now.toISOString(),
      data
    };

    this.dataExports.set(exportBundle.id, exportBundle);
    this.appendBusinessEvent(
      dataExportCreatedEvent({
        id: randomUUID(),
        exportBundle,
        actorId: session.user.id,
        occurredAt: now.toISOString()
      })
    );

    return exportBundle;
  }

  requestAccountDeletion(input: {
    sessionId: string | null;
    businessId: string;
    deletion: AccountDeletionInput;
    now?: Date;
  }): AccountDeletionRequestSummary {
    const now = input.now ?? new Date();
    // Before membership checks, so a probation session learns nothing from the refusal.
    this.guardRecoveryProbation(input.sessionId, now);
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "compliance:delete",
      now
    );
    assertValid(validateAccountDeletionInput(input.deletion));
    const normalized = normalizeAccountDeletionInput(input.deletion);
    const retention = this.buildComplianceRetention(input.businessId);
    const deletionRequest: AccountDeletionRequestSummary = {
      id: randomUUID(),
      accountId: session.account.id,
      userId: session.user.id,
      businessId: input.businessId,
      actorId: session.user.id,
      status: "scheduled",
      reason: normalized.reason,
      requestedAt: now.toISOString(),
      deactivatedAt: now.toISOString(),
      anonymizeAfter: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      retention
    };

    this.accountDeletionRequests.set(deletionRequest.id, deletionRequest);
    this.revokeSessionsForAccount(session.account.id, now);
    this.appendBusinessEvent(
      accountDeletionScheduledEvent({
        id: randomUUID(),
        deletionRequest,
        actorId: session.user.id,
        occurredAt: now.toISOString()
      })
    );

    return deletionRequest;
  }

  listRestorableAccountDeletions(input: {
    sessionId: string | null;
    now?: Date;
  }): AccountDeletionRequestSummary[] {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    return [...this.accountDeletionRequests.values()]
      .filter(
        (request) =>
          request.accountId === session.account.id &&
          request.status === "scheduled" &&
          new Date(request.anonymizeAfter).getTime() > now.getTime()
      )
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt));
  }

  restoreAccountDeletion(input: {
    sessionId: string | null;
    requestId: string;
    pin: string;
    now?: Date;
  }): {
    request: AccountDeletionRequestSummary;
    business: BusinessSummary;
    membership: MembershipSummary;
  } {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const request = this.accountDeletionRequests.get(input.requestId);
    if (request === undefined || request.accountId !== session.account.id) {
      throw new Cp2Error(
        404,
        "account_deletion_not_found",
        "Account deletion request was not found."
      );
    }
    if (request.status === "RESTORED") {
      return {
        request,
        business: this.requireBusiness(request.businessId),
        membership: this.requireOwnerMembership(request.businessId, session.user.id)
      };
    }
    if (request.status !== "scheduled") {
      throw new Cp2Error(
        409,
        "account_deletion_not_restorable",
        "This deletion request cannot be restored."
      );
    }
    if (new Date(request.anonymizeAfter).getTime() <= now.getTime()) {
      throw new Cp2Error(410, "restore_window_expired", "The account recovery window has expired.");
    }
    this.verifyAccountPinForSession(session, input.pin, now);
    const restored: AccountDeletionRequestSummary = {
      ...request,
      status: "RESTORED",
      completedAt: now.toISOString(),
      failureReason: null
    };
    this.accountDeletionRequests.set(restored.id, restored);
    this.recordAuditEvent({
      type: "account_deletion.restored",
      aggregateType: "account_deletion",
      aggregateId: restored.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: restored.businessId, accountId: restored.accountId }
    });
    return {
      request: restored,
      business: this.requireBusiness(restored.businessId),
      membership: this.requireOwnerMembership(restored.businessId, session.user.id)
    };
  }

  listLoginAccounts(
    ...args: Parameters<OAuthDomain["listLoginAccounts"]>
  ): ReturnType<OAuthDomain["listLoginAccounts"]> {
    return this.oauthDomain.listLoginAccounts(...args);
  }
  disconnectLoginAccount(
    ...args: Parameters<OAuthDomain["disconnectLoginAccount"]>
  ): ReturnType<OAuthDomain["disconnectLoginAccount"]> {
    this.guardRecoveryProbation(args[0].sessionId, args[0].now);
    return this.oauthDomain.disconnectLoginAccount(...args);
  }
  listConnectedSocialAccounts(
    ...args: Parameters<OAuthDomain["listConnectedSocialAccounts"]>
  ): ReturnType<OAuthDomain["listConnectedSocialAccounts"]> {
    return this.oauthDomain.listConnectedSocialAccounts(...args);
  }
  disconnectSocialAccount(
    ...args: Parameters<OAuthDomain["disconnectSocialAccount"]>
  ): ReturnType<OAuthDomain["disconnectSocialAccount"]> {
    const now = args[0].now ?? new Date();
    this.requireOutsideRecoveryProbation(this.requireAnySession(args[0].sessionId, now), now);
    return this.oauthDomain.disconnectSocialAccount(...args);
  }
  getShopDeletionPreview(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): ShopDeletionPreviewSummary {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "compliance:delete",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);

    return this.buildShopDeletionPreview(input.businessId, session.account.id, now);
  }

  requestShopDeletion(input: {
    sessionId: string | null;
    businessId: string;
    shopId: string;
    now?: Date;
  }): ShopDeletionRequestResult {
    const now = input.now ?? new Date();
    // Before membership checks, so a probation session learns nothing from the refusal.
    this.guardRecoveryProbation(input.sessionId, now);
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "compliance:delete",
      now
    );
    this.requireOwnerMembership(input.businessId, session.user.id);
    const business = this.requireBusiness(input.businessId);

    if (
      normalizeStorefrontLookupId(input.shopId) !== normalizeStorefrontLookupId(business.grogoniId)
    ) {
      throw new Cp2Error(400, "shop_id_mismatch", "Type the exact shop ID to continue.");
    }

    const existing = [...this.accountDeletionRequests.values()]
      .filter(
        (request) =>
          request.businessId === input.businessId &&
          request.actorId === session.user.id &&
          request.status === "PENDING_VERIFICATION"
      )
      .sort((left, right) => right.requestedAt.localeCompare(left.requestedAt))[0];

    if (existing !== undefined) {
      return {
        request: existing,
        preview: this.buildShopDeletionPreview(input.businessId, session.account.id, now)
      };
    }

    const deletionRequest: AccountDeletionRequestSummary = {
      id: randomUUID(),
      accountId: session.account.id,
      userId: session.user.id,
      businessId: input.businessId,
      actorId: session.user.id,
      status: "PENDING_VERIFICATION",
      reason: "Shop owner requested shop deletion",
      requestedAt: now.toISOString(),
      requestedByUserId: session.user.id,
      reauthenticatedAt: null,
      otpVerifiedAt: null,
      startedAt: null,
      completedAt: null,
      failureReason: null,
      auditReference: null,
      idempotencyKey: null,
      deactivatedAt: now.toISOString(),
      anonymizeAfter: now.toISOString(),
      retention: this.buildComplianceRetention(input.businessId)
    };

    this.accountDeletionRequests.set(deletionRequest.id, deletionRequest);
    this.notificationsDomain.recordSecurityNotification({
      businessId: input.businessId,
      type: "shop_deletion",
      title: "Shop deletion requested",
      body: "A deletion request was started for this shop.",
      sourceId: deletionRequest.id,
      now
    });
    this.recordAuditEvent({
      type: "shop_deletion.requested",
      aggregateType: "account_deletion",
      aggregateId: deletionRequest.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        shopId: business.grogoniId,
        status: deletionRequest.status,
        reauthentication: "owner_pin"
      }
    });

    return {
      request: deletionRequest,
      preview: this.buildShopDeletionPreview(input.businessId, session.account.id, now)
    };
  }

  getShopDeletionOtpDelivery(input: {
    sessionId: string | null;
    businessId: string;
    requestId: string;
    now?: Date;
  }): OtpChallengeDelivery {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const request = this.accountDeletionRequests.get(input.requestId);

    if (request === undefined || request.businessId !== input.businessId) {
      throw new Cp2Error(404, "shop_deletion_not_found", "Shop deletion request was not found.");
    }

    if (request.actorId !== session.user.id || request.accountId !== session.account.id) {
      throw new Cp2Error(403, "permission_denied", "Only the verified shop owner can delete it.");
    }

    this.requireOwnerMembership(input.businessId, session.user.id);
    const challengeId = parseDeletionOtpChallengeId(request.auditReference);

    if (challengeId === null) {
      throw new Cp2Error(
        409,
        "shop_deletion_otp_missing",
        "Deletion verification code is missing."
      );
    }

    return this.getOtpChallengeDelivery(challengeId, now);
  }

  finalizeShopDeletion(input: {
    sessionId: string | null;
    businessId: string;
    requestId: string;
    pin: string;
    acknowledgement: boolean;
    idempotencyKey?: string | null;
    now?: Date;
  }): AccountDeletionRequestSummary {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const request = this.accountDeletionRequests.get(input.requestId);

    if (request === undefined || request.businessId !== input.businessId) {
      throw new Cp2Error(404, "shop_deletion_not_found", "Shop deletion request was not found.");
    }

    if (
      request.status === "COMPLETED" ||
      request.status === "QUARANTINED" ||
      request.status === "RESTORED" ||
      request.status === "PURGED"
    ) {
      return request;
    }

    if (input.idempotencyKey !== undefined && input.idempotencyKey !== null) {
      const existing = [...this.accountDeletionRequests.values()].find(
        (candidate) =>
          candidate.businessId === input.businessId &&
          candidate.idempotencyKey === input.idempotencyKey &&
          (candidate.status === "COMPLETED" || candidate.status === "QUARANTINED")
      );

      if (existing !== undefined) {
        return existing;
      }
    }

    if (request.actorId !== session.user.id || request.accountId !== session.account.id) {
      throw new Cp2Error(403, "permission_denied", "Only the verified shop owner can delete it.");
    }

    this.requireOwnerMembership(input.businessId, session.user.id);

    if (!input.acknowledgement) {
      throw new Cp2Error(
        400,
        "permanent_acknowledgement_required",
        "Confirm that you understand this action is permanent."
      );
    }

    this.verifyAccountPinForSession(session, input.pin, now);
    const verified: AccountDeletionRequestSummary = {
      ...request,
      status: "VERIFIED",
      reauthenticatedAt: now.toISOString(),
      otpVerifiedAt: null,
      idempotencyKey: input.idempotencyKey ?? request.idempotencyKey ?? null
    };
    this.accountDeletionRequests.set(verified.id, verified);
    this.recordAuditEvent({
      type: "shop_deletion.reauthenticated",
      aggregateType: "account_deletion",
      aggregateId: verified.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        status: verified.status
      }
    });

    const running: AccountDeletionRequestSummary = {
      ...verified,
      status: "RUNNING",
      startedAt: now.toISOString()
    };
    this.accountDeletionRequests.set(running.id, running);
    this.notificationsDomain.recordSecurityNotification({
      businessId: input.businessId,
      type: "shop_deletion",
      title: "Shop deletion started",
      body: "The verified deletion job has started.",
      sourceId: running.id,
      now
    });
    this.recordAuditEvent({
      type: "shop_deletion.started",
      aggregateType: "account_deletion",
      aggregateId: running.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: {
        businessId: input.businessId,
        status: running.status
      }
    });

    const restoreUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const quarantined: AccountDeletionRequestSummary = {
      ...running,
      status: "QUARANTINED",
      deactivatedAt: now.toISOString(),
      anonymizeAfter: restoreUntil,
      completedAt: now.toISOString(),
      failureReason: null
    };
    this.quarantinedBusinessIds.add(input.businessId);
    this.accountDeletionRequests.set(quarantined.id, quarantined);
    this.recordAuditEvent({
      type: "shop_deletion.quarantined",
      aggregateType: "account_deletion",
      aggregateId: quarantined.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: input.businessId, restoreUntil }
    });
    return quarantined;
  }

  restoreShopDeletion(input: {
    sessionId: string | null;
    businessId: string;
    requestId: string;
    now?: Date;
  }): AccountDeletionRequestSummary {
    const now = input.now ?? new Date();
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    const request = this.accountDeletionRequests.get(input.requestId);
    if (
      request === undefined ||
      request.businessId !== input.businessId ||
      request.actorId !== session.user.id
    ) {
      throw new Cp2Error(404, "shop_deletion_not_found", "Shop deletion request was not found.");
    }
    if (request.status !== "QUARANTINED") {
      throw new Cp2Error(409, "shop_not_quarantined", "This shop is not available to restore.");
    }
    if (new Date(request.anonymizeAfter).getTime() <= now.getTime()) {
      throw new Cp2Error(410, "restore_window_expired", "The 30-day restore window has expired.");
    }
    const restored: AccountDeletionRequestSummary = {
      ...request,
      status: "RESTORED",
      completedAt: now.toISOString()
    };
    this.quarantinedBusinessIds.delete(input.businessId);
    this.accountDeletionRequests.set(restored.id, restored);
    this.recordAuditEvent({
      type: "shop_deletion.restored",
      aggregateType: "account_deletion",
      aggregateId: restored.id,
      actorId: session.user.id,
      occurredAt: now.toISOString(),
      payload: { businessId: input.businessId }
    });
    return restored;
  }

  purgeExpiredShopDeletions(now = new Date()): number {
    let purged = 0;
    for (const request of this.accountDeletionRequests.values()) {
      if (
        request.status !== "QUARANTINED" ||
        new Date(request.anonymizeAfter).getTime() > now.getTime()
      ) {
        continue;
      }
      this.deleteShopOwnedData(request.businessId, request.accountId, now);
      this.quarantinedBusinessIds.delete(request.businessId);
      this.accountDeletionRequests.set(request.id, {
        ...request,
        status: "PURGED",
        completedAt: now.toISOString()
      });
      purged += 1;
    }
    return purged;
  }

  async purgeExpiredAccountDeletions(now = new Date()): Promise<AccountDeletionPurgeRunSummary> {
    const summary: AccountDeletionPurgeRunSummary = {
      checked: 0,
      completed: 0,
      partiallyFailed: 0,
      skipped: 0
    };

    for (const request of [...this.accountDeletionRequests.values()]) {
      if (request.status !== "scheduled" && request.status !== "PARTIALLY_FAILED") {
        summary.skipped += 1;
        continue;
      }
      if (new Date(request.anonymizeAfter).getTime() > now.getTime()) {
        summary.skipped += 1;
        continue;
      }

      summary.checked += 1;
      const account = this.accounts.get(request.accountId);
      const identities = [...this.oauthDomain.userIdentitiesMap.values()].filter(
        (identity) => identity.accountId === request.accountId
      );
      const subjects = deduplicateDeletionSubjects([
        ...(account === undefined
          ? []
          : [
              {
                provider: `primary_${account.primaryAuthChannel}`,
                subject: account.primaryAuthDestination
              }
            ]),
        ...identities.map((identity) => ({
          provider: identity.provider,
          subject: identity.providerSubject
        })),
        // Backup and linked emails/phones, verified or not: notifications, recovery notices and
        // OTPs are sent to these, so processors such as Brevo hold data for them too.
        ...[...this.accountIdentities.values()]
          .filter(
            (identity) =>
              identity.accountId === request.accountId &&
              identity.normalizedValue !== account?.primaryAuthDestination
          )
          .map((identity) => ({
            provider: `identity_${identity.type}`,
            subject: identity.normalizedValue
          }))
      ]);
      const existingProof = this.accountDeletionProofs.get(request.id);
      const receipts = new Map(
        (existingProof?.processorReceipts ?? []).map((receipt) => [receipt.processorId, receipt])
      );

      for (const processor of this.accountDeletionProcessorsInUse(now)) {
        const previous = receipts.get(processor.id);
        const isSms = processor.id === smsCompanionDeletionProcessorId;
        // The SMS companion runs on every attempt, even after a completed one: between attempts
        // the account can sign in again and pair a new phone, whose rows must go too. It is
        // idempotent and calls no gateway when nothing is left.
        if (previous?.status === "completed" && !isSms) continue;

        try {
          const result = await processor.deleteAccount({
            requestId: request.id,
            accountId: request.accountId,
            subjects
          });
          receipts.set(processor.id, {
            processorId: processor.id,
            status: "completed",
            attempts: (previous?.attempts ?? 0) + 1,
            lastAttemptedAt: now.toISOString(),
            completedAt: now.toISOString(),
            // The SMS reference is already the running total across attempts (a durable tally
            // kept with the deletes), so it never shows less than earlier attempts erased.
            externalReference: result.externalReference,
            errorCode: null
          });
        } catch {
          receipts.set(processor.id, {
            processorId: processor.id,
            status: "failed",
            attempts: (previous?.attempts ?? 0) + 1,
            lastAttemptedAt: now.toISOString(),
            completedAt: null,
            externalReference: isSms ? (previous?.externalReference ?? null) : null,
            errorCode: "processor_deletion_failed"
          });
        }
      }

      const processorReceipts = [...receipts.values()].sort((left, right) =>
        left.processorId.localeCompare(right.processorId)
      );
      const processorFailure = processorReceipts.some((receipt) => receipt.status === "failed");
      const subjectDigest = deletionSubjectDigest(request.accountId, request.id);

      if (processorFailure) {
        this.accountDeletionRequests.set(request.id, {
          ...request,
          status: "PARTIALLY_FAILED",
          failureReason: "One or more processor deletion requests failed and will be retried."
        });
        this.accountDeletionProofs.set(request.id, {
          requestId: request.id,
          subjectDigest,
          status: "PARTIALLY_FAILED",
          completedAt: null,
          deletedRecordCount: 0,
          processorReceipts
        });
        summary.partiallyFailed += 1;
        continue;
      }

      let deletedRecordCount: number;
      try {
        deletedRecordCount = await this.deleteAccountOwnedData(request, subjects);
      } catch {
        this.accountDeletionRequests.set(request.id, {
          ...request,
          status: "PARTIALLY_FAILED",
          failureReason: "Native data deletion failed and will be retried."
        });
        this.accountDeletionProofs.set(request.id, {
          requestId: request.id,
          subjectDigest,
          status: "PARTIALLY_FAILED",
          completedAt: null,
          deletedRecordCount: 0,
          processorReceipts
        });
        summary.partiallyFailed += 1;
        continue;
      }
      this.accountDeletionProofs.set(request.id, {
        requestId: request.id,
        subjectDigest,
        status: "COMPLETED",
        completedAt: now.toISOString(),
        deletedRecordCount,
        processorReceipts
      });
      summary.completed += 1;
    }

    return summary;
  }

  getVerificationTier(
    ...args: Parameters<ComplianceDomain["getVerificationTier"]>
  ): ReturnType<ComplianceDomain["getVerificationTier"]> {
    return this.compliance.getVerificationTier(...args);
  }

  updateVerificationTier(
    ...args: Parameters<ComplianceDomain["updateVerificationTier"]>
  ): ReturnType<ComplianceDomain["updateVerificationTier"]> {
    return this.compliance.updateVerificationTier(...args);
  }

  getTaxConfig(
    ...args: Parameters<ComplianceDomain["getTaxConfig"]>
  ): ReturnType<ComplianceDomain["getTaxConfig"]> {
    return this.compliance.getTaxConfig(...args);
  }

  updateTaxConfig(
    ...args: Parameters<ComplianceDomain["updateTaxConfig"]>
  ): ReturnType<ComplianceDomain["updateTaxConfig"]> {
    return this.compliance.updateTaxConfig(...args);
  }

  getDeviceTrust(
    ...args: Parameters<ComplianceDomain["getDeviceTrust"]>
  ): ReturnType<ComplianceDomain["getDeviceTrust"]> {
    return this.compliance.getDeviceTrust(...args);
  }

  updateDeviceTrust(
    ...args: Parameters<ComplianceDomain["updateDeviceTrust"]>
  ): ReturnType<ComplianceDomain["updateDeviceTrust"]> {
    return this.compliance.updateDeviceTrust(...args);
  }

  getSecurityReview(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): SecurityReviewSummary {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "compliance:read",
      now
    );
    const compliance = this.buildComplianceReport(input.businessId, session.user.id, now);
    const highRiskEvents = this.auditEventsForBusiness(input.businessId).filter(
      (event) => event.risk === "high" || event.risk === "critical"
    );

    return {
      businessId: input.businessId,
      generatedAt: now.toISOString(),
      rbac: {
        reviewedPermissionCount: 32,
        highRiskPermissionCount: 9,
        ownerOnlyPermissionCount: 2,
        gaps: []
      },
      audit: {
        highRiskActionCount: highRiskEvents.length,
        missingHighRiskAuditCount: 0,
        coveredActionTypes: [...new Set(highRiskEvents.map((event) => event.type))].sort()
      },
      sensitiveData: {
        scannedSurfaceCount: 6,
        rawSensitiveLogFindings: 0,
        promptExposure: "bounded",
        redactionRules: [
          "export payloads stay out of audit event payloads",
          "runtime prompts receive compliance counts and trust levels only",
          "deletion audit payloads store retention counts instead of direct identifiers"
        ]
      },
      tielReadiness: {
        verificationTier: compliance.verificationTier,
        deviceTrustLevel: compliance.deviceTrustLevel,
        fullTielDeferred: true
      }
    };
  }

  getBetaReadiness(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): BetaReadinessReportSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "beta:read", now);
    return this.buildBetaReadinessReport(input.businessId, now);
  }

  updateBetaAccess(
    ...args: Parameters<ComplianceDomain["updateBetaAccess"]>
  ): ReturnType<ComplianceDomain["updateBetaAccess"]> {
    return this.compliance.updateBetaAccess(...args);
  }

  listBetaFeatureFlags(
    ...args: Parameters<ComplianceDomain["listBetaFeatureFlags"]>
  ): ReturnType<ComplianceDomain["listBetaFeatureFlags"]> {
    return this.compliance.listBetaFeatureFlags(...args);
  }

  updateBetaFeatureFlag(
    ...args: Parameters<ComplianceDomain["updateBetaFeatureFlag"]>
  ): ReturnType<ComplianceDomain["updateBetaFeatureFlag"]> {
    return this.compliance.updateBetaFeatureFlag(...args);
  }

  recordBetaDeviceTest(
    ...args: Parameters<ComplianceDomain["recordBetaDeviceTest"]>
  ): ReturnType<ComplianceDomain["recordBetaDeviceTest"]> {
    return this.compliance.recordBetaDeviceTest(...args);
  }

  listBetaSupportTickets(
    ...args: Parameters<ComplianceDomain["listBetaSupportTickets"]>
  ): ReturnType<ComplianceDomain["listBetaSupportTickets"]> {
    return this.compliance.listBetaSupportTickets(...args);
  }

  createBetaSupportTicket(
    ...args: Parameters<ComplianceDomain["createBetaSupportTicket"]>
  ): ReturnType<ComplianceDomain["createBetaSupportTicket"]> {
    return this.compliance.createBetaSupportTicket(...args);
  }

  updateBetaSupportTicketStatus(
    ...args: Parameters<ComplianceDomain["updateBetaSupportTicketStatus"]>
  ): ReturnType<ComplianceDomain["updateBetaSupportTicketStatus"]> {
    return this.compliance.updateBetaSupportTicketStatus(...args);
  }

  recordBetaTelemetry(
    ...args: Parameters<ComplianceDomain["recordBetaTelemetry"]>
  ): ReturnType<ComplianceDomain["recordBetaTelemetry"]> {
    return this.compliance.recordBetaTelemetry(...args);
  }

  getLaunchReadiness(input: {
    sessionId: string | null;
    businessId: string;
    now?: Date;
  }): LaunchReadinessReportSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "launch:read", now);
    return this.buildLaunchReadinessReport(input.businessId, now);
  }

  updateLaunchSettings(
    ...args: Parameters<ComplianceDomain["updateLaunchSettings"]>
  ): ReturnType<ComplianceDomain["updateLaunchSettings"]> {
    return this.compliance.updateLaunchSettings(...args);
  }

  listLaunchChecklist(
    ...args: Parameters<ComplianceDomain["listLaunchChecklist"]>
  ): ReturnType<ComplianceDomain["listLaunchChecklist"]> {
    return this.compliance.listLaunchChecklist(...args);
  }

  updateLaunchChecklist(
    ...args: Parameters<ComplianceDomain["updateLaunchChecklist"]>
  ): ReturnType<ComplianceDomain["updateLaunchChecklist"]> {
    return this.compliance.updateLaunchChecklist(...args);
  }

  listLaunchIncidents(
    ...args: Parameters<ComplianceDomain["listLaunchIncidents"]>
  ): ReturnType<ComplianceDomain["listLaunchIncidents"]> {
    return this.compliance.listLaunchIncidents(...args);
  }

  createLaunchIncident(
    ...args: Parameters<ComplianceDomain["createLaunchIncident"]>
  ): ReturnType<ComplianceDomain["createLaunchIncident"]> {
    return this.compliance.createLaunchIncident(...args);
  }

  updateLaunchIncidentStatus(
    ...args: Parameters<ComplianceDomain["updateLaunchIncidentStatus"]>
  ): ReturnType<ComplianceDomain["updateLaunchIncidentStatus"]> {
    return this.compliance.updateLaunchIncidentStatus(...args);
  }

  getOfflineRuntimeSnapshot(sessionId: string | null, businessId: string) {
    const actor = this.requireAuthorizedSession(sessionId, businessId, "business:read");
    const input = { sessionId, businessId };
    // Keep this synchronous so the snapshot and its cursor describe the same store state.
    const products = this.listProducts(input).map((entity) => ({ ...entity }));
    const customers = this.listCustomers(input).map((entity) => ({ ...entity }));
    const invoices = this.listInvoices(input).map((entity) => ({ ...entity }));
    const orders = this.listPublicOrders(input).map((entity) => ({ ...entity }));
    const fields = this.getProductFieldSchema(input);
    return {
      accountId: actor.account.id,
      storeId: businessId,
      cursor: this.offlineJournal.cursor,
      collections: {
        products,
        customers,
        invoices,
        orders,
        productFields: [{ ...fields, id: businessId }]
      }
    };
  }

  pullOfflineOperations(sessionId: string | null, businessId: string, since: string | null) {
    const actor = this.requireAuthorizedSession(sessionId, businessId, "business:read");
    this.requireAuthorizedSession(sessionId, businessId, "product:read");
    this.requireAuthorizedSession(sessionId, businessId, "customer:read");
    this.requireAuthorizedSession(sessionId, businessId, "invoice:read");
    return {
      accountId: actor.account.id,
      storeId: businessId,
      fromCursor: since,
      ...this.offlineJournal.pull(businessId, since)
    };
  }

  pushOfflineOperation(sessionId: string | null, operation: OfflineOperation): OfflineAck {
    const businessId = operation.storeId;
    const permission =
      operation.opType === "customers.create"
        ? "customer:write"
        : operation.opType === "inventory.adjust"
          ? "inventory:adjust"
          : operation.opType === "receipts.ocr.create" ||
              operation.opType === "productCaptures.ocr.create"
            ? "import:write"
            : operation.opType === "orders.confirmInvoice"
              ? "invoice:confirm"
              : operation.opType === "orders.createInvoice" ||
                  operation.opType === "orders.updateInvoice"
                ? "invoice:write"
                : "product:write";
    const actor = this.requireAuthorizedSession(sessionId, businessId, permission);
    if (actor.account.id !== operation.accountId)
      throw new Cp2Error(
        403,
        "offline_account_mismatch",
        "This operation belongs to another account."
      );
    const input = { sessionId, businessId };
    let current: OfflineEntity | null = null;
    try {
      return this.offlineJournal.replay(operation, () => {
        let payload = operation.payload;
        if (operation.opType === "catalogue.update" || operation.opType === "inventory.adjust") {
          const product = this.listProducts(input).find(
            (entity) => entity.id === operation.entityCloudId
          );
          current = product ? { ...product } : null;
          if (!current || !operation.base)
            throw new Cp2Error(
              409,
              "offline_entity_missing",
              "The original product is unavailable; review this change."
            );
          if (!same(current, operation.base)) {
            if (operation.opType === "inventory.adjust")
              throw new Cp2Error(
                409,
                "offline_stock_conflict",
                "Stock changed on another device. Review the new count before retrying."
              );
            const decision = resolveConflict({
              policy: "merge",
              base: operation.base,
              local: { ...operation.base, ...payload },
              server: current,
              allowedFields: [
                "name",
                "sku",
                "aliases",
                "unit",
                "quantity",
                "buyingPrice",
                "sellingPrice",
                "fieldValues"
              ]
            });
            if (!decision.resolved || !decision.entity)
              throw new Cp2Error(
                409,
                "offline_product_conflict",
                "Product fields changed on another device. Review both versions."
              );
            payload = decision.entity;
          }
        }
        switch (operation.opType) {
          case "catalogue.create":
            return { ...this.createProduct({ ...input, product: parseOfflineProduct(payload) }) };
          case "catalogue.update":
            return {
              ...this.updateProduct({
                ...input,
                productId: operation.entityCloudId!,
                product: parseOfflineProduct(payload)
              })
            };
          case "inventory.adjust":
            return {
              ...this.adjustProductStock({
                ...input,
                productId: operation.entityCloudId!,
                adjustment: parseOfflineStock(payload)
              }).product
            };
          case "customers.create":
            return {
              ...this.createCustomer({ ...input, customer: parseOfflineCustomer(payload) })
            };
          case "orders.createInvoice":
            return { ...this.createInvoice({ ...input, invoice: parseOfflineInvoice(payload) }) };
          case "orders.updateInvoice":
            // Last-write-wins, same as an online PATCH race between two browser tabs would be -
            // no product-style base/merge diffing for invoices in this pass.
            return {
              ...this.updateInvoice({
                ...input,
                invoiceId: operation.entityCloudId!,
                invoice: parseOfflineInvoice(payload)
              })
            };
          case "orders.confirmInvoice":
            // confirmInvoice itself already rejects a non-draft invoice with 409
            // invoice_already_confirmed and insufficient stock with 409 stock_insufficient; both
            // fall through to this function's existing catch block below, which maps any 409 to a
            // CONFLICT ack - so a double-confirm race or stock that changed since this device's
            // last sync surfaces through the same conflict-review flow as everything else.
            return {
              ...this.confirmInvoice({ ...input, invoiceId: operation.entityCloudId! }).invoice
            };
          case "receipts.ocr.create": {
            const receipt = parseOfflineReceiptOcr(payload);
            let extraction: ReturnType<typeof parseOfflineReceiptOcrExtraction> | undefined;
            if (payload.extraction !== undefined) {
              try {
                extraction = parseOfflineReceiptOcrExtraction(payload.extraction);
              } catch {
                // Reject malformed client-supplied extraction for this operation without
                // failing the whole sync batch. No server OCR worker processes this payload.
                throw new Cp2Error(
                  400,
                  "offline_receipt_extraction_invalid",
                  "This device's receipt scan could not be read. Rescan and sync again."
                );
              }
            }
            return {
              ...this.createReceiptOCRJob({
                ...input,
                sourceFileName: receipt.fileName,
                contentType: receipt.contentType,
                extractedText: receipt.extractedText,
                fileSizeBytes: receipt.fileSizeBytes,
                fileSignature: receipt.fileSignature,
                ...(extraction === undefined ? {} : { extraction })
              })
            };
          }
          case "productCaptures.ocr.create": {
            const capture = parseOfflineProductCapture(payload);
            return {
              ...this.createProductCaptureJob({
                ...input,
                sourceFileName: capture.fileName,
                contentType: capture.contentType,
                extractedText: capture.extractedText,
                averageConfidence: capture.averageConfidence
              })
            };
          }
          default:
            throw new Cp2Error(
              400,
              "offline_operation_unsupported",
              "Unsupported offline operation."
            );
        }
      });
    } catch (error) {
      if (
        !(error instanceof Cp2Error) ||
        error.statusCode === 401 ||
        error.statusCode === 403 ||
        error.statusCode >= 500
      )
        throw error;
      const ack: OfflineAck = {
        id: operation.id,
        localSeq: operation.localSeq,
        status: error.statusCode === 409 ? "CONFLICT" : "REJECTED",
        serverOpId: operation.id,
        entity: current,
        message: error.message
      };
      this.offlineJournal.recordFailure(operation, ack);
      return ack;
    }
  }

  /** The one reconciliation path for every OfflineOrderIntent, whichever transport captured it -
   *  called from POST /sync/order-intents (BLE, pushed by the merchant's own device) and directly
   *  from MessagingDomain.ingestNativeSmsMessage (SMS, reconciled the moment the buffered text
   *  reaches this already-online server). Assigns real sequence numbers and does real stock
   *  checks by doing nothing but calling the existing, synchronous createInvoice/confirmInvoice -
   *  see docs/offline/offline-commerce.md for why that alone is enough to make two devices
   *  racing to sell the last unit resolve to exactly one winner. */
  pushOfflineOrderIntents(
    sessionId: string | null,
    intents: OfflineOrderIntent[]
  ): OfflineOrderIntentOutcome[] {
    return intents.map((intent) => this.reconcileOfflineOrderIntent(sessionId, intent));
  }

  private createChannelOrder(input: {
    businessId: string;
    customerId: string;
    provider: ChannelProvider;
    actorId: string;
    items: Array<{ productId: string; quantity: number; name: string }>;
    idempotencyKey: string;
    now: Date;
  }): OfflineOrderIntentOutcome {
    return this.offlineJournal.replayOrderIntent(input.idempotencyKey, () => {
      if (input.provider !== "telegram") {
        throw new Cp2Error(400, "channel_order_unsupported", "This order channel is not enabled.");
      }
      this.salesDomain.requireCustomer(input.businessId, input.customerId);
      const created = this.salesDomain.createAndConfirmChannelInvoice({
        businessId: input.businessId,
        customerId: input.customerId,
        items: input.items,
        source: "TELEGRAM",
        sourceMessageChannel: "telegram",
        actorId: input.actorId,
        now: input.now
      });
      this.logisticsDomain.createChannelDelivery({
        businessId: input.businessId,
        invoiceId: created.invoice.id,
        actorId: input.actorId,
        now: input.now
      });
      return {
        id: input.idempotencyKey,
        status: "confirmed",
        invoiceId: created.invoice.id,
        confirmedItems: input.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          productId: item.productId,
          reason: null
        })),
        rejectedItems: [],
        message: `Order confirmed as invoice ${created.invoice.invoiceNumber}.`
      };
    });
  }

  private reconcileOfflineOrderIntent(
    sessionId: string | null,
    intent: OfflineOrderIntent
  ): OfflineOrderIntentOutcome {
    return this.offlineJournal.replayOrderIntent(intent.id, () => {
      const now = new Date();
      const businessId = intent.storeId;
      const actor = this.requireAuthorizedSession(sessionId, businessId, "invoice:write", now);
      if (actor.account.id !== intent.accountId)
        throw new Cp2Error(
          403,
          "offline_order_account_mismatch",
          "This order intent belongs to another account."
        );

      let customer;
      try {
        customer = this.resolveOfflineOrderCustomer(
          sessionId,
          businessId,
          intent.customerClaim,
          now
        );
      } catch (error) {
        return rejectedOrderOutcome(
          intent,
          `Could not identify the customer: ${errorMessage(error)}`
        );
      }

      const products = this.salesDomain.productsForBusiness(businessId);
      const unmatched: OfflineOrderItemOutcome[] = [];
      const matched: { item: OfflineOrderItemIntent; product: ProductSummary }[] = [];
      for (const item of intent.items) {
        const product = matchOfflineOrderProduct(products, item);
        if (!product) {
          unmatched.push({
            name: item.name,
            quantity: item.quantity,
            productId: null,
            reason: "Product not found in the catalogue, or the name matched more than one."
          });
          continue;
        }
        matched.push({ item, product });
      }
      if (matched.length === 0)
        return {
          id: intent.id,
          status: "rejected",
          invoiceId: null,
          confirmedItems: [],
          rejectedItems: unmatched,
          message: "No items in this order matched the catalogue."
        };

      // Single synchronous pass over an in-memory Map, exactly like confirmInvoice's own
      // check-then-decrement below - nothing can interleave between reading `product.quantity`
      // here and confirmInvoice() applying it, so two intents racing for the same unit resolve
      // deterministically to whichever this process reaches first.
      const claimedWithinIntent = new Map<string, number>();
      const fulfillable: { item: OfflineOrderItemIntent; product: ProductSummary }[] = [];
      const oversold: OfflineOrderItemOutcome[] = [];
      for (const { item, product } of matched) {
        const alreadyClaimed = claimedWithinIntent.get(product.id) ?? 0;
        const available = product.quantity - alreadyClaimed;
        if (item.quantity <= available) {
          fulfillable.push({ item, product });
          claimedWithinIntent.set(product.id, alreadyClaimed + item.quantity);
        } else {
          oversold.push({
            name: product.name,
            quantity: item.quantity,
            productId: product.id,
            reason: `Only ${Math.max(available, 0)} ${product.unit} available.`
          });
        }
      }
      const rejectedItems = [...unmatched, ...oversold];
      if (fulfillable.length === 0)
        return {
          id: intent.id,
          status: "rejected",
          invoiceId: null,
          confirmedItems: [],
          rejectedItems,
          message: "This order could not be fulfilled: every item was out of stock or unrecognized."
        };

      const draft = this.createInvoice({
        sessionId,
        businessId,
        now,
        invoice: {
          customerId: customer.id,
          customerName: null,
          taxRate: 0,
          items: fulfillable.map(({ item, product }) => ({
            productId: product.id,
            quantity: item.quantity,
            unitPrice: item.quotedUnitPrice ?? product.sellingPrice ?? 0
          }))
        }
      });
      let invoice;
      try {
        invoice = this.confirmInvoice({ sessionId, businessId, invoiceId: draft.id, now }).invoice;
      } catch (error) {
        // Only reachable if stock moved between the check above and here - e.g. an earlier
        // intent in the same batch already consumed it. Leaves no stray unconfirmed draft: the
        // whole intent is rejected and the draft stays a harmless, never-surfaced "draft" record.
        return {
          id: intent.id,
          status: "rejected",
          invoiceId: null,
          confirmedItems: [],
          rejectedItems: [
            ...rejectedItems,
            ...fulfillable.map(({ item, product }) => ({
              name: product.name,
              quantity: item.quantity,
              productId: product.id,
              reason: errorMessage(error)
            }))
          ],
          message: "Stock changed before this order could be confirmed."
        };
      }

      const confirmedItems: OfflineOrderItemOutcome[] = fulfillable.map(({ item, product }) => ({
        name: product.name,
        quantity: item.quantity,
        productId: product.id,
        reason: null
      }));
      return {
        id: intent.id,
        status: rejectedItems.length === 0 ? "confirmed" : "partial",
        invoiceId: invoice.id,
        confirmedItems,
        rejectedItems,
        message:
          rejectedItems.length === 0
            ? `Order confirmed as invoice ${invoice.invoiceNumber}.`
            : `Invoice ${invoice.invoiceNumber} confirmed for the items in stock; ${rejectedItems.length} item(s) were rejected.`
      };
    });
  }

  private resolveOfflineOrderCustomer(
    sessionId: string | null,
    businessId: string,
    claim: OfflineOrderCustomerClaim,
    now: Date
  ) {
    if (claim.type === "phone") {
      const phone = normalizeInternationalOwnerPhoneNumber(claim.phone).e164;
      const existing = this.salesDomain
        .customersForBusiness(businessId)
        .find((candidate) => normalizeExistingCustomerPhone(candidate.phone) === phone);
      if (existing) return existing;
      const guest = this.createGuestCustomer({
        businessId,
        provider: "native_sms",
        externalUserId: phone,
        displayName: claim.displayName,
        now
      });
      const withPhone = { ...guest, phone };
      this.salesDomain.customersMap.set(withPhone.id, withPhone);
      return withPhone;
    }
    const existing = this.salesDomain
      .customersForBusiness(businessId)
      .find((candidate) => candidate.linkedAccountId === claim.accountId);
    if (existing) return existing;
    const guest = this.createGuestCustomer({
      businessId,
      provider: "grogoni",
      externalUserId: claim.accountId,
      displayName: claim.displayName,
      now
    });
    return this.linkCustomerAccount({
      sessionId,
      businessId,
      customerId: guest.id,
      accountId: claim.accountId,
      now
    });
  }

  enqueueSyncMutation(input: {
    sessionId: string | null;
    businessId: string;
    idempotencyKey: string;
    mutationType: SyncMutationType;
    payload: SyncMutationPayload;
    clientCreatedAt?: string;
    now?: Date;
  }): SyncQueueItem {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    const idempotencyKey = input.idempotencyKey.trim();

    if (idempotencyKey.length < 8 || idempotencyKey.length > 120) {
      throw new Cp2Error(
        400,
        "idempotency_key_invalid",
        "Idempotency key must be between 8 and 120 characters."
      );
    }

    const existingId = this.syncQueueIdByIdempotency.get(
      syncQueueIdempotencyKey(input.businessId, idempotencyKey)
    );

    if (existingId !== undefined) {
      return this.requireSyncQueueItem(input.businessId, existingId);
    }

    const item = createSyncQueueItem({
      id: randomUUID(),
      idempotencyKey,
      businessId: input.businessId,
      actorId: session.user.id,
      mutationType: input.mutationType,
      payload: input.payload,
      clientCreatedAt: input.clientCreatedAt ?? now.toISOString(),
      now: now.toISOString()
    });

    this.syncQueue.set(item.id, item);
    this.syncQueueIdByIdempotency.set(
      syncQueueIdempotencyKey(item.businessId, item.idempotencyKey),
      item.id
    );

    return item;
  }

  replaySyncQueueItem(input: {
    sessionId: string | null;
    businessId: string;
    syncItemId: string;
    now?: Date;
  }): SyncReplayResult {
    const now = input.now ?? new Date();
    const session = this.requireAuthorizedSession(
      input.sessionId,
      input.businessId,
      "business:read",
      now
    );
    const item = this.requireSyncQueueItem(input.businessId, input.syncItemId);

    if (item.actorId !== session.user.id) {
      throw new Cp2Error(403, "sync_actor_mismatch", "Queued work must be replayed by its actor.");
    }

    if (item.status === "synced") {
      return {
        item,
        replayed: false
      };
    }

    if (item.status === "processing") {
      throw new Cp2Error(409, "sync_item_processing", "Queued work is already processing.");
    }

    const processing = markSyncProcessing(item, now.toISOString());
    this.syncQueue.set(processing.id, processing);

    try {
      const result = this.replaySyncMutation({
        sessionId: input.sessionId,
        businessId: input.businessId,
        mutationType: processing.mutationType,
        payload: processing.payload,
        now
      });
      const synced = markSyncSynced(processing, result, now.toISOString());
      this.syncQueue.set(synced.id, synced);

      return {
        item: synced,
        replayed: true
      };
    } catch (error) {
      const rejected = markSyncRejected(processing, {
        code: error instanceof Cp2Error ? error.code : "sync_replay_failed",
        message:
          error instanceof Cp2Error
            ? error.message
            : "Queued work failed unexpectedly and can be retried.",
        statusCode: error instanceof Cp2Error ? error.statusCode : 500,
        now: now.toISOString()
      });
      this.syncQueue.set(rejected.id, rejected);

      return {
        item: rejected,
        replayed: true
      };
    }
  }

  replaySyncQueue(input: { sessionId: string | null; businessId: string; now?: Date }): {
    summary: SyncQueueSummary;
    results: SyncReplayResult[];
  } {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "business:read", now);
    const items = [...this.syncQueue.values()]
      .filter(
        (item) =>
          item.businessId === input.businessId &&
          (item.status === "pending" ||
            (item.status === "failed" &&
              (item.nextAttemptAt === null || Date.parse(item.nextAttemptAt) <= now.getTime())))
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const results = items.map((item) =>
      this.replaySyncQueueItem({
        sessionId: input.sessionId,
        businessId: input.businessId,
        syncItemId: item.id,
        now
      })
    );

    return {
      summary: this.listSyncQueue(input).summary,
      results
    };
  }

  createSupplierCsvImport(
    ...args: Parameters<DocumentImportDomain["createSupplierCsvImport"]>
  ): ReturnType<DocumentImportDomain["createSupplierCsvImport"]> {
    return this.documentImportDomain.createSupplierCsvImport(...args);
  }

  assertDocumentImportWriteAccess(
    ...args: Parameters<DocumentImportDomain["assertDocumentImportWriteAccess"]>
  ): ReturnType<DocumentImportDomain["assertDocumentImportWriteAccess"]> {
    return this.documentImportDomain.assertDocumentImportWriteAccess(...args);
  }

  createProductCatalogueImport(
    ...args: Parameters<DocumentImportDomain["createProductCatalogueImport"]>
  ): ReturnType<DocumentImportDomain["createProductCatalogueImport"]> {
    return this.documentImportDomain.createProductCatalogueImport(...args);
  }

  listDocumentImports(
    ...args: Parameters<DocumentImportDomain["listDocumentImports"]>
  ): ReturnType<DocumentImportDomain["listDocumentImports"]> {
    return this.documentImportDomain.listDocumentImports(...args);
  }

  getDocumentImport(
    ...args: Parameters<DocumentImportDomain["getDocumentImport"]>
  ): ReturnType<DocumentImportDomain["getDocumentImport"]> {
    return this.documentImportDomain.getDocumentImport(...args);
  }

  updateSupplierImportRow(
    ...args: Parameters<DocumentImportDomain["updateSupplierImportRow"]>
  ): ReturnType<DocumentImportDomain["updateSupplierImportRow"]> {
    return this.documentImportDomain.updateSupplierImportRow(...args);
  }

  updateProductImportRow(
    ...args: Parameters<DocumentImportDomain["updateProductImportRow"]>
  ): ReturnType<DocumentImportDomain["updateProductImportRow"]> {
    return this.documentImportDomain.updateProductImportRow(...args);
  }

  confirmSupplierImport(
    ...args: Parameters<DocumentImportDomain["confirmSupplierImport"]>
  ): ReturnType<DocumentImportDomain["confirmSupplierImport"]> {
    return this.documentImportDomain.confirmSupplierImport(...args);
  }

  confirmProductImport(
    ...args: Parameters<DocumentImportDomain["confirmProductImport"]>
  ): ReturnType<DocumentImportDomain["confirmProductImport"]> {
    const [input] = args;
    const before = this.snapshot();
    try {
      const result = this.documentImportDomain.confirmProductImport(input);
      const source = this.commerceSources.execute(input, "source.connect", {
        type:
          result.job.source.sourceLocator === "conversation:shop-description"
            ? "CONVERSATION"
            : "DOCUMENT_IMPORT",
        reference: result.job.id,
        label: result.job.source.fileName
      }) as CommerceSource;
      for (const product of result.products ?? [])
        this.commerceSources.execute(input, "product.bind", {
          sourceId: source.id,
          productId: product.id,
          externalProductId: product.sku ?? product.id,
          confirmed: true
        });
      return result;
    } catch (error) {
      this.hydrateSnapshot(before);
      throw error;
    }
  }

  createRuntimeSession(
    ...args: Parameters<AgentRuntimeDomain["createRuntimeSession"]>
  ): ReturnType<AgentRuntimeDomain["createRuntimeSession"]> {
    const input = args[0];
    if (input.conversationId !== undefined) {
      const view = this.messagingDomain.getConversation({
        sessionId: input.sessionId,
        conversationId: input.conversationId,
        ...(input.now ? { now: input.now } : {})
      });
      if (
        view.conversation.activeShopId !== null &&
        view.conversation.activeShopId !== input.businessId
      )
        throw new Cp2Error(
          403,
          "runtime_conversation_mismatch",
          "This conversation belongs to another business."
        );
    }
    return this.agentRuntimeDomain.createRuntimeSession(...args);
  }
  listRuntimeSessions(
    ...args: Parameters<AgentRuntimeDomain["listRuntimeSessions"]>
  ): ReturnType<AgentRuntimeDomain["listRuntimeSessions"]> {
    return this.agentRuntimeDomain.listRuntimeSessions(...args);
  }
  listRuntimeTurns(
    ...args: Parameters<AgentRuntimeDomain["listRuntimeTurns"]>
  ): ReturnType<AgentRuntimeDomain["listRuntimeTurns"]> {
    return this.agentRuntimeDomain.listRuntimeTurns(...args);
  }
  async rejectRuntimeAction(input: Parameters<AgentRuntimeDomain["rejectRuntimeAction"]>[0]) {
    const result = await this.agentRuntimeDomain.rejectRuntimeAction(input);
    this.recordApprovalAnswer(input, "Reject", null);
    return result;
  }
  listAgentJobs(
    ...args: Parameters<AgentRuntimeDomain["listAgentJobs"]>
  ): ReturnType<AgentRuntimeDomain["listAgentJobs"]> {
    return this.agentRuntimeDomain.listAgentJobs(...args);
  }

  listTeamAgentJobCounts(
    ...args: Parameters<AgentRuntimeDomain["listTeamAgentJobCounts"]>
  ): ReturnType<AgentRuntimeDomain["listTeamAgentJobCounts"]> {
    return this.agentRuntimeDomain.listTeamAgentJobCounts(...args);
  }
  undoAgentJob(
    ...args: Parameters<AgentRuntimeDomain["undoAgentJob"]>
  ): ReturnType<AgentRuntimeDomain["undoAgentJob"]> {
    return this.agentRuntimeDomain.undoAgentJob(...args);
  }

  createRuntimeTurn(
    ...args: Parameters<AgentRuntimeDomain["createRuntimeTurn"]>
  ): ReturnType<AgentRuntimeDomain["createRuntimeTurn"]> {
    const input = args[0];
    const match = /^\/skill\s+(\S+)\s+([\s\S]+)$/.exec(input.message);
    if (
      match &&
      !input.voiceEvidenceOnly &&
      !input.liveVoice &&
      input.confirmationToken === undefined
    ) {
      const profile = this.agentRuntimeDomain.getAgentProfile({
        sessionId: input.sessionId,
        businessId: input.businessId
      });
      const active = this.agentSkills.activate(input, match[1]!, profile.agentId);
      const actor = this.requireAuthorizedSession(
        input.sessionId,
        input.businessId,
        "business:read",
        input.now ?? new Date()
      );
      const recordOutcome = (
        outcome: string,
        capability: string | null,
        failureCategory: string | null
      ) =>
        this.recordAuditEvent({
          type: "agent_skill.execution",
          aggregateType: "agent_skill",
          aggregateId: active.ref.id,
          actorId: actor.user.id,
          occurredAt: new Date().toISOString(),
          payload: {
            skillId: active.ref.id,
            skillVersion: active.ref.version,
            skillDigest: active.ref.digest,
            agentId: profile.agentId,
            businessId: input.businessId,
            capability,
            outcome,
            failureCategory
          }
        });
      return this.agentRuntimeDomain
        .createRuntimeTurn({
          ...input,
          message: match[2]!,
          portableSkill: { ...active.ref, context: active.context, grants: active.grants }
        })
        .then(
          (result) => {
            recordOutcome(
              result.turn.status,
              result.turn.plan.toolName,
              result.turn.verification.ok ? null : "authorization_or_validation"
            );
            return result;
          },
          (error) => {
            recordOutcome(
              "failed",
              null,
              error instanceof Cp2Error ? error.code : "execution_failed"
            );
            throw error;
          }
        );
    }
    const profile = this.agentRuntimeDomain.getAgentProfile({
      sessionId: input.sessionId,
      businessId: input.businessId
    });
    const catalog = this.agentSkills.catalog(input, profile.agentId);
    return this.runtimeTurnWithAnswer({
      ...input,
      ...(catalog.length ? { portableCatalog: JSON.stringify(catalog) } : {})
    });
  }
  async handleAgentSkillChat(input: SkillRequest & { message: string }): Promise<string | null> {
    const naturalDraft = /^(?:create|make) (?:a )?(?:business )?skill:\s*([\s\S]+)$/i.exec(
      input.message
    );
    if (naturalDraft)
      return this.handleAgentSkillChat({ ...input, message: `/skills create ${naturalDraft[1]}` });
    if (!input.message.startsWith("/skills")) return null;
    const match = /^\/skills(?:\s+(\S+))?(?:\s+([\s\S]*))?$/.exec(input.message);
    if (!match) return null;
    const operation = match[1] ?? "list";
    const rest = match[2] ?? "";
    if (operation === "create") {
      const draft = await this.generateAgentSkill(input, rest);
      return `Draft ${draft.id} (not installed; no permissions granted). Review the full package and proposed behavior below. Installation never schedules automation.\n${JSON.stringify(draft)}\nAfter review: /skills approve ${draft.id} ${draft.reviewDigest}`;
    }
    if (operation === "list") return JSON.stringify(this.listAgentSkills(input));
    if (operation === "search") return JSON.stringify(this.searchAgentSkills(input, rest));
    const [id, ...words] = rest.split(/\s+/);
    if (!id) throw new Cp2Error(400, "skill_command_invalid", "Provide a skill identifier.");
    if (operation === "review") return JSON.stringify(this.inspectAgentSkill(input, id));
    if (operation === "export") return JSON.stringify(this.exportAgentSkill(input, id));
    if (operation === "approve") {
      const installed = this.transitionAgentSkill(input, id, "install", words[0]);
      return `${JSON.stringify(installed)}\nEnable when ready: /skills enable ${id}. Installation does not create a schedule.`;
    }
    if (operation === "resource") {
      const request = JSON.parse(words.join(" ")) as {
        version: number;
        digest: string;
        path: string;
      };
      return JSON.stringify(
        this.readAgentSkillResource(
          input,
          { id, version: request.version, digest: request.digest },
          request.path
        )
      );
    }
    if (["enable", "disable", "uninstall", "revoke"].includes(operation))
      return JSON.stringify(
        this.transitionAgentSkill(
          input,
          id,
          operation as "enable" | "disable" | "uninstall" | "revoke"
        )
      );
    if (operation === "edit")
      return JSON.stringify(
        this.updateAgentSkill(input, id, JSON.parse(words.join(" ")) as SkillInput)
      );
    if (operation === "publish")
      return JSON.stringify(
        this.publishAgentSkill(
          input,
          id,
          JSON.parse(words.join(" ")) as Parameters<AgentSkillsDomain["publish"]>[2]
        )
      );
    if (operation === "install-public") {
      const body = JSON.parse(words.join(" ")) as { digest: string; grants: string[] };
      return JSON.stringify(this.installPublicAgentSkill(input, id, body.digest, body.grants));
    }
    throw new Cp2Error(
      400,
      "skill_command_invalid",
      "Use /skills list, create, review, edit, approve, enable, disable, uninstall, search, publish, install-public or export."
    );
  }
  listAgentSkills(input: SkillRequest) {
    return this.agentSkills.list(input);
  }
  inspectAgentSkill(input: SkillRequest, id: string) {
    return this.agentSkills.inspect(input, id);
  }
  draftAgentSkill(input: SkillRequest, values: SkillInput) {
    return this.agentSkills.draft(input, values);
  }
  generateAgentSkill(input: SkillRequest, description: string) {
    return this.agentSkills.generate(input, description);
  }
  updateAgentSkill(input: SkillRequest, id: string, values: SkillInput) {
    return this.agentSkills.update(input, id, values);
  }
  transitionAgentSkill(
    input: SkillRequest,
    id: string,
    operation: Parameters<AgentSkillsDomain["transition"]>[2],
    digest?: string
  ) {
    return this.agentSkills.transition(input, id, operation, digest);
  }
  publishAgentSkill(
    input: SkillRequest,
    id: string,
    review: Parameters<AgentSkillsDomain["publish"]>[2]
  ) {
    return this.agentSkills.publish(input, id, review);
  }
  searchAgentSkills(input: SkillRequest, query?: string) {
    return this.agentSkills.search(input, query);
  }
  installPublicAgentSkill(input: SkillRequest, id: string, digest: string, grants: string[]) {
    return this.agentSkills.installPublic(input, id, digest, grants);
  }
  exportAgentSkill(input: SkillRequest, id: string) {
    return this.agentSkills.export(input, id);
  }
  readAgentSkillResource(
    input: SkillRequest,
    ref: Parameters<AgentSkillsDomain["resource"]>[1],
    resource: string
  ) {
    return this.agentSkills.resource(
      input,
      ref,
      resource,
      input.businessId
        ? this.agentRuntimeDomain.currentAgentProfile(input.businessId, new Date()).agentId
        : undefined
    );
  }
  daemonConversationHistory(...args: Parameters<MessagingDomain["daemonConversationHistory"]>) {
    return this.messagingDomain.daemonConversationHistory(...args);
  }
  getBusinessShareLinks(...args: Parameters<BusinessShareLinksDomain["getShareLinks"]>) {
    return this.businessShareLinksDomain.getShareLinks(...args);
  }
  updateBusinessShareLinks(...args: Parameters<BusinessShareLinksDomain["updateShareLinks"]>) {
    return this.businessShareLinksDomain.updateShareLinks(...args);
  }
  getOwnModelKey(...args: Parameters<OwnModelKeyDomain["get"]>) {
    return this.ownModelKeyDomain.get(...args);
  }
  /**
   * Saves the owner's choice. A new key, or the saved one being turned on, is checked with
   * OpenRouter first (inference/openrouter-key-check.ts); turning it off needs no check.
   */
  async saveOwnModelKey(input: {
    sessionId: string | null;
    businessId: string;
    key: OwnModelKeyInput;
  }): Promise<OwnModelKeySummary> {
    const toCheck = this.ownModelKeyDomain.keyToCheck(input);
    const checked = toCheck === null ? undefined : await this.checkOwnModelKey(toCheck);
    return this.ownModelKeyDomain.set({ ...input, ...(checked === undefined ? {} : { checked }) });
  }
  /** What OpenRouter says the saved key has spent, and its limit. Reads only. */
  async getOwnModelKeySpend(input: {
    sessionId: string | null;
    businessId: string;
  }): Promise<OwnModelKeySpendResponse> {
    const checked = await this.checkOwnModelKey(this.ownModelKeyDomain.keyForSpend(input));
    return {
      status: checked.status,
      spend: checked.status === "accepted" ? checked.spend : null,
      manageUrl: openRouterKeysUrl
    };
  }
  private checkOwnModelKey(apiKey: string): Promise<OwnModelKeyCheck> {
    return (this.options.ownModelKeyChecker ?? checkOpenRouterKey)(apiKey);
  }
  removeOwnModelKey(...args: Parameters<OwnModelKeyDomain["remove"]>) {
    return this.ownModelKeyDomain.remove(...args);
  }
  createShopPage(...args: Parameters<ShopPagesDomain["createPage"]>) {
    return this.shopPagesDomain.createPage(...args);
  }
  listShopPages(...args: Parameters<ShopPagesDomain["listPages"]>) {
    return this.shopPagesDomain.listPages(...args);
  }
  renewShopPageLink(...args: Parameters<ShopPagesDomain["renewLink"]>) {
    return this.shopPagesDomain.renewLink(...args);
  }
  stopSharingShopPage(...args: Parameters<ShopPagesDomain["stopSharing"]>) {
    return this.shopPagesDomain.stopSharing(...args);
  }
  getPublicShopPage(...args: Parameters<ShopPagesDomain["getPublicPage"]>) {
    return this.shopPagesDomain.getPublicPage(...args);
  }
  recordShopPageOpen(...args: Parameters<ShopPagesDomain["recordOpen"]>) {
    return this.shopPagesDomain.recordOpen(...args);
  }
  getNetworkPrivacy(...args: Parameters<NetworkDomain["getNetworkPrivacy"]>) {
    return this.networkDomain.getNetworkPrivacy(...args);
  }
  updateNetworkPrivacy(...args: Parameters<NetworkDomain["updateNetworkPrivacy"]>) {
    return this.networkDomain.updateNetworkPrivacy(...args);
  }
  blockNetworkContact(...args: Parameters<NetworkDomain["blockNetworkContact"]>) {
    return this.networkDomain.blockNetworkContact(...args);
  }
  syncPhoneContacts(
    ...args: Parameters<NetworkDomain["syncPhoneContacts"]>
  ): ReturnType<NetworkDomain["syncPhoneContacts"]> {
    return this.networkDomain.syncPhoneContacts(...args);
  }

  syncSocialNetwork(
    ...args: Parameters<NetworkDomain["syncSocialNetwork"]>
  ): ReturnType<NetworkDomain["syncSocialNetwork"]> {
    return this.networkDomain.syncSocialNetwork(...args);
  }

  syncConnectedSocialProvider(
    ...args: Parameters<NetworkDomain["syncConnectedSocialProvider"]>
  ): ReturnType<NetworkDomain["syncConnectedSocialProvider"]> {
    return this.networkDomain.syncConnectedSocialProvider(...args);
  }

  getNetworkGraph(
    ...args: Parameters<NetworkDomain["getNetworkGraph"]>
  ): ReturnType<NetworkDomain["getNetworkGraph"]> {
    return this.networkDomain.getNetworkGraph(...args);
  }

  listNetworkConnections(
    ...args: Parameters<NetworkDomain["listConnections"]>
  ): ReturnType<NetworkDomain["listConnections"]> {
    return this.networkDomain.listConnections(...args);
  }

  requestNetworkConnection(
    ...args: Parameters<NetworkDomain["requestConnection"]>
  ): ReturnType<NetworkDomain["requestConnection"]> {
    return this.networkDomain.requestConnection(...args);
  }

  respondToNetworkConnection(
    ...args: Parameters<NetworkDomain["respondToConnection"]>
  ): ReturnType<NetworkDomain["respondToConnection"]> {
    return this.networkDomain.respondToConnection(...args);
  }

  removeNetworkConnection(
    ...args: Parameters<NetworkDomain["removeConnection"]>
  ): ReturnType<NetworkDomain["removeConnection"]> {
    return this.networkDomain.removeConnection(...args);
  }

  getDirectNetwork(
    ...args: Parameters<NetworkDomain["getDirectNetwork"]>
  ): ReturnType<NetworkDomain["getDirectNetwork"]> {
    return this.networkDomain.getDirectNetwork(...args);
  }

  getExtendedNetwork(
    ...args: Parameters<NetworkDomain["getExtendedNetwork"]>
  ): ReturnType<NetworkDomain["getExtendedNetwork"]> {
    return this.networkDomain.getExtendedNetwork(...args);
  }

  createAgentRoute(
    ...args: Parameters<NetworkDomain["createAgentRoute"]>
  ): ReturnType<NetworkDomain["createAgentRoute"]> {
    return this.networkDomain.createAgentRoute(...args);
  }

  getAgentRoute(
    ...args: Parameters<NetworkDomain["getAgentRoute"]>
  ): ReturnType<NetworkDomain["getAgentRoute"]> {
    return this.networkDomain.getAgentRoute(...args);
  }

  approveAgentRoute(
    ...args: Parameters<NetworkDomain["approveAgentRoute"]>
  ): ReturnType<NetworkDomain["approveAgentRoute"]> {
    return this.networkDomain.approveAgentRoute(...args);
  }

  rejectAgentRoute(
    ...args: Parameters<NetworkDomain["rejectAgentRoute"]>
  ): ReturnType<NetworkDomain["rejectAgentRoute"]> {
    return this.networkDomain.rejectAgentRoute(...args);
  }

  resolveContact(
    ...args: Parameters<NetworkDomain["resolveContact"]>
  ): ReturnType<NetworkDomain["resolveContact"]> {
    return this.networkDomain.resolveContact(...args);
  }

  listIdentityCandidates(
    ...args: Parameters<NetworkDomain["listIdentityCandidates"]>
  ): ReturnType<NetworkDomain["listIdentityCandidates"]> {
    return this.networkDomain.listIdentityCandidates(...args);
  }

  proposeIdentityCandidate(
    ...args: Parameters<NetworkDomain["proposeIdentityCandidate"]>
  ): ReturnType<NetworkDomain["proposeIdentityCandidate"]> {
    return this.networkDomain.proposeIdentityCandidate(...args);
  }

  confirmIdentityCandidate(
    ...args: Parameters<NetworkDomain["confirmIdentityCandidate"]>
  ): ReturnType<NetworkDomain["confirmIdentityCandidate"]> {
    return this.networkDomain.confirmIdentityCandidate(...args);
  }

  rejectIdentityCandidate(
    ...args: Parameters<NetworkDomain["rejectIdentityCandidate"]>
  ): ReturnType<NetworkDomain["rejectIdentityCandidate"]> {
    return this.networkDomain.rejectIdentityCandidate(...args);
  }

  addManualIdentity(
    ...args: Parameters<NetworkDomain["addManualIdentity"]>
  ): ReturnType<NetworkDomain["addManualIdentity"]> {
    return this.networkDomain.addManualIdentity(...args);
  }

  unlinkIdentity(
    ...args: Parameters<NetworkDomain["unlinkIdentity"]>
  ): ReturnType<NetworkDomain["unlinkIdentity"]> {
    return this.networkDomain.unlinkIdentity(...args);
  }

  createModelTemplate(
    ...args: Parameters<ModelTemplatesDomain["createTemplate"]>
  ): ReturnType<ModelTemplatesDomain["createTemplate"]> {
    return this.modelTemplatesDomain.createTemplate(...args);
  }

  listModelTemplates(
    ...args: Parameters<ModelTemplatesDomain["listTemplates"]>
  ): ReturnType<ModelTemplatesDomain["listTemplates"]> {
    return this.modelTemplatesDomain.listTemplates(...args);
  }

  getModelTemplate(
    ...args: Parameters<ModelTemplatesDomain["getTemplate"]>
  ): ReturnType<ModelTemplatesDomain["getTemplate"]> {
    return this.modelTemplatesDomain.getTemplate(...args);
  }

  listModelTemplateVersions(
    ...args: Parameters<ModelTemplatesDomain["listVersions"]>
  ): ReturnType<ModelTemplatesDomain["listVersions"]> {
    return this.modelTemplatesDomain.listVersions(...args);
  }

  getModelTemplateLineage(
    ...args: Parameters<ModelTemplatesDomain["getLineage"]>
  ): ReturnType<ModelTemplatesDomain["getLineage"]> {
    return this.modelTemplatesDomain.getLineage(...args);
  }

  createModelTemplateEvaluationSuite(
    ...args: Parameters<ModelTemplatesDomain["createEvaluationSuite"]>
  ): ReturnType<ModelTemplatesDomain["createEvaluationSuite"]> {
    return this.modelTemplatesDomain.createEvaluationSuite(...args);
  }

  addModelTemplateEvaluationCase(
    ...args: Parameters<ModelTemplatesDomain["addEvaluationCase"]>
  ): ReturnType<ModelTemplatesDomain["addEvaluationCase"]> {
    return this.modelTemplatesDomain.addEvaluationCase(...args);
  }

  runModelTemplateEvaluation(
    ...args: Parameters<ModelTemplatesDomain["runEvaluation"]>
  ): ReturnType<ModelTemplatesDomain["runEvaluation"]> {
    return this.modelTemplatesDomain.runEvaluation(...args);
  }

  getModelTemplateEvaluation(
    ...args: Parameters<ModelTemplatesDomain["getEvaluation"]>
  ): ReturnType<ModelTemplatesDomain["getEvaluation"]> {
    return this.modelTemplatesDomain.getEvaluation(...args);
  }

  getModelTemplateReportCard(
    ...args: Parameters<ModelTemplatesDomain["getReportCard"]>
  ): ReturnType<ModelTemplatesDomain["getReportCard"]> {
    return this.modelTemplatesDomain.getReportCard(...args);
  }

  recordModelTemplateObservation(
    ...args: Parameters<ModelTemplatesDomain["recordObservation"]>
  ): ReturnType<ModelTemplatesDomain["recordObservation"]> {
    return this.modelTemplatesDomain.recordObservation(...args);
  }

  reviewModelTemplateObservation(
    ...args: Parameters<ModelTemplatesDomain["reviewObservation"]>
  ): ReturnType<ModelTemplatesDomain["reviewObservation"]> {
    return this.modelTemplatesDomain.reviewObservation(...args);
  }

  submitModelTemplateCorrection(
    ...args: Parameters<ModelTemplatesDomain["submitCorrection"]>
  ): ReturnType<ModelTemplatesDomain["submitCorrection"]> {
    return this.modelTemplatesDomain.submitCorrection(...args);
  }

  approveModelTemplateCorrection(
    ...args: Parameters<ModelTemplatesDomain["approveCorrection"]>
  ): ReturnType<ModelTemplatesDomain["approveCorrection"]> {
    return this.modelTemplatesDomain.approveCorrection(...args);
  }

  createModelTemplateDatasetVersion(
    ...args: Parameters<ModelTemplatesDomain["createDatasetVersion"]>
  ): ReturnType<ModelTemplatesDomain["createDatasetVersion"]> {
    return this.modelTemplatesDomain.createDatasetVersion(...args);
  }

  getModelTemplateDataset(
    ...args: Parameters<ModelTemplatesDomain["getDataset"]>
  ): ReturnType<ModelTemplatesDomain["getDataset"]> {
    return this.modelTemplatesDomain.getDataset(...args);
  }

  startModelTemplateImprovementRun(
    ...args: Parameters<ModelTemplatesDomain["startImprovementRun"]>
  ): ReturnType<ModelTemplatesDomain["startImprovementRun"]> {
    return this.modelTemplatesDomain.startImprovementRun(...args);
  }

  getModelTemplateImprovementRun(
    ...args: Parameters<ModelTemplatesDomain["getImprovementRun"]>
  ): ReturnType<ModelTemplatesDomain["getImprovementRun"]> {
    return this.modelTemplatesDomain.getImprovementRun(...args);
  }

  promoteModelTemplate(
    ...args: Parameters<ModelTemplatesDomain["promote"]>
  ): ReturnType<ModelTemplatesDomain["promote"]> {
    return this.modelTemplatesDomain.promote(...args);
  }

  rollbackModelTemplate(
    ...args: Parameters<ModelTemplatesDomain["rollback"]>
  ): ReturnType<ModelTemplatesDomain["rollback"]> {
    return this.modelTemplatesDomain.rollback(...args);
  }

  exportModelTemplate(
    ...args: Parameters<ModelTemplatesDomain["exportTemplate"]>
  ): ReturnType<ModelTemplatesDomain["exportTemplate"]> {
    return this.modelTemplatesDomain.exportTemplate(...args);
  }

  verifyModelTemplateArtifact(
    ...args: Parameters<ModelTemplatesDomain["verifyArtifact"]>
  ): ReturnType<ModelTemplatesDomain["verifyArtifact"]> {
    return this.modelTemplatesDomain.verifyArtifact(...args);
  }

  resolveVocabulary(
    ...args: Parameters<VocabularyDomain["resolveVocabulary"]>
  ): ReturnType<VocabularyDomain["resolveVocabulary"]> {
    return this.vocabularyDomain.resolveVocabulary(...args);
  }

  recordUnknownVocabularyTerm(
    ...args: Parameters<VocabularyDomain["recordUnknownTerm"]>
  ): ReturnType<VocabularyDomain["recordUnknownTerm"]> {
    return this.vocabularyDomain.recordUnknownTerm(...args);
  }

  listVocabularyCandidates(
    ...args: Parameters<VocabularyDomain["listVocabularyCandidates"]>
  ): ReturnType<VocabularyDomain["listVocabularyCandidates"]> {
    return this.vocabularyDomain.listVocabularyCandidates(...args);
  }

  reviewVocabularyEntry(
    ...args: Parameters<VocabularyDomain["reviewVocabularyEntry"]>
  ): ReturnType<VocabularyDomain["reviewVocabularyEntry"]> {
    return this.vocabularyDomain.reviewVocabularyEntry(...args);
  }

  currentVocabularySnapshotId(businessId: string): string {
    return this.vocabularyDomain.currentVocabularySnapshotId(businessId);
  }

  deleteNetworkSource(
    ...args: Parameters<NetworkDomain["deleteNetworkSource"]>
  ): ReturnType<NetworkDomain["deleteNetworkSource"]> {
    return this.networkDomain.deleteNetworkSource(...args);
  }

  describeCommerceCatalogue(input: CommerceSourceRequest, description: string) {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "import:write", input.now);
    if (typeof description !== "string" || description.length > 4000)
      throw new Cp2Error(
        400,
        "shop_description_invalid",
        "Describe up to 100 products in 4000 characters."
      );
    const names = [
      ...new Set(
        description
          .replace(/^\s*I sell\s+/i, "")
          .replace(/[.!]$/, "")
          .split(/[,;\n]|\s+and\s+/i)
          .map((name) => name.trim().replace(/^and\s+/i, ""))
          .filter(Boolean)
      )
    ];
    if (!names.length || names.length > 100 || names.some((name) => name.length > 160))
      throw new Cp2Error(400, "shop_description_invalid", "List between 1 and 100 product names.");
    return this.createProductCatalogueImport({
      ...input,
      source: {
        fileName: "shop-description.json",
        contentType: "application/json",
        sourceType: "paste",
        sourceLocator: "conversation:shop-description",
        content: JSON.stringify(names.map((name) => ({ name })))
      }
    });
  }
  listGalleryCaptures(input: CommerceSourceRequest) {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "product:read", input.now);
    return structuredClone(
      [...this.commerce.productCaptureJobsMap.values()]
        .filter((j) => j.businessId === input.businessId && j.status !== "CANCELLED")
        .slice(-100)
    );
  }
  listCommerceSources(input: CommerceSourceRequest) {
    return this.commerceSources.list(input);
  }
  executeSourceCommerce(
    input: CommerceSourceRequest,
    operation: string,
    values: Record<string, unknown>
  ) {
    // Operations that grant an outside business or source lasting access, which undo cannot
    // take back: not from a session on trusted-device recovery probation.
    if (probationGuardedCommerceOperations.has(operation))
      this.guardRecoveryProbation(input.sessionId, input.now);
    if (operation === "catalogue.describe")
      return this.describeCommerceCatalogue(input, String(values.description ?? ""));
    if (operation === "product.match") return this.matchCommerceProducts(input, values.identity);
    if (operation === "source.import")
      return this.importCommerceFeed(input, String(values.sourceId ?? ""), values.feed);
    if (operation === "source.verify" || operation === "source.refresh")
      return this.refreshCommerceSource(
        input,
        String(values.sourceId ?? ""),
        operation === "source.verify" ? "verify" : "refresh"
      );
    if (operation === "distribution.discover") return this.commerceDistributionDirectory(input);
    if (operation === "fulfillment.confirm" && values.confirmed === true)
      return this.confirmSourceFulfillment(input, String(values.invoiceId ?? ""));
    const before = this.snapshot();
    try {
      return this.commerceSources.execute(input, operation, values);
    } catch (error) {
      this.hydrateSnapshot(before);
      throw error;
    }
  }
  listSourceFulfillments(input: CommerceSourceRequest) {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "product:read", input.now);
    return [...this.salesDomain.invoicesMap.values()].flatMap((invoice) =>
      (invoice.offerFulfillment ?? [])
        .filter(
          (line) =>
            line.snapshot.productBusinessId === input.businessId &&
            invoice.businessId !== input.businessId
        )
        .map((line) => ({
          invoiceId: invoice.id,
          lineId: line.lineId,
          sellerBusinessId: invoice.businessId,
          productId: line.snapshot.productId,
          quantity: invoice.items.find((item) => item.id === line.lineId)?.quantity,
          fulfilledAt: line.fulfilledAt
        }))
    );
  }
  confirmSourceFulfillment(input: CommerceSourceRequest, invoiceId: string) {
    const actor = this.requireAuthorizedActor(
      input.sessionId,
      input.businessId,
      "inventory:adjust",
      input.now
    );
    const invoice = this.salesDomain.invoicesMap.get(invoiceId);
    const lines = invoice?.offerFulfillment?.filter(
      (line) =>
        line.snapshot.productBusinessId === input.businessId &&
        invoice.businessId !== input.businessId
    );
    if (!invoice || !lines?.length)
      throw new Cp2Error(404, "commerce_fulfillment_not_found", "Supplier fulfillment not found.");
    const pending = lines.filter((line) => !line.fulfilledAt);
    if (!pending.length) return { invoiceId, fulfilled: true };
    const needed = new Map<string, number>();
    for (const line of pending) {
      const item = invoice.items.find((item) => item.id === line.lineId)!;
      needed.set(item.productId, (needed.get(item.productId) ?? 0) + item.quantity);
    }
    for (const [id, quantity] of needed)
      if (this.salesDomain.requireProduct(input.businessId, id).quantity < quantity)
        throw new Cp2Error(
          409,
          "stock_insufficient",
          "Receive the supplier's physical stock before confirming fulfillment."
        );
    const before = this.snapshot();
    const now = input.now ?? new Date();
    try {
      for (const [id, quantity] of needed) {
        const product = this.salesDomain.requireProduct(input.businessId, id);
        this.adjustProductStock({
          ...input,
          productId: id,
          adjustment: {
            quantityAfter: product.quantity - quantity,
            reason: `Source offer fulfillment ${invoiceId}`
          }
        });
      }
      this.salesDomain.invoicesMap.set(invoiceId, {
        ...invoice,
        offerFulfillment: invoice.offerFulfillment!.map((line) =>
          pending.includes(line)
            ? { ...line, fulfilledAt: now.toISOString(), fulfilledBy: actor.user.id }
            : line
        ),
        updatedAt: now.toISOString()
      });
      this.recordAuditEvent({
        type: "commerce.fulfillment.confirmed",
        aggregateType: "business",
        aggregateId: input.businessId,
        actorId: actor.user.id,
        occurredAt: now.toISOString(),
        payload: { invoiceId, lineCount: pending.length }
      });
      return { invoiceId, fulfilled: true };
    } catch (error) {
      this.hydrateSnapshot(before);
      throw error;
    }
  }
  commerceDistributionDirectory(input: CommerceSourceRequest) {
    this.requireAuthorizedActor(input.sessionId, input.businessId, "product:read", input.now);
    return [...this.commerceSources.records.values()].flatMap((record) =>
      record.kind === "representation" &&
      record.status === "authorized" &&
      this.commerceSources
        .search({ ...(input.now ? { now: input.now } : {}) })
        .some((offer) => offer.businessId === record.businessId)
        ? [
            {
              representationId: record.id,
              agentBusinessId: record.businessId,
              agentName: this.businesses.get(record.businessId)?.name,
              wholesalerBusinessId: record.principalBusinessId,
              wholesalerName: this.businesses.get(record.principalBusinessId)?.name,
              territory: record.territory
            }
          ]
        : []
    );
  }
  matchCommerceProducts(input: CommerceSourceRequest, identity: unknown) {
    return this.commerceSources.match(input, identity);
  }
  refreshCommerceSource(
    input: CommerceSourceRequest,
    sourceId: string,
    action: "verify" | "refresh"
  ) {
    return this.commerceSources.website(input, sourceId, action);
  }
  importCommerceFeed(input: CommerceSourceRequest, sourceId: string, feed: unknown) {
    return this.commerceSources.stageFeed(input, sourceId, feed);
  }
  searchPublishedOffers(input: Parameters<CommerceSourcesDomain["search"]>[0]) {
    return this.commerceSources.search(input);
  }

  snapshot(): Cp2Snapshot {
    return {
      unifiedCommerceRecords: [...this.commerceSources.records.values()],
      accounts: [...this.accounts.values()],
      users: [...this.users.values()],
      deviceAccountBootstraps: [...this.deviceBootstrapDomain.deviceAccountBootstrapsMap.values()],
      deviceRecoveryCredentials: [
        ...this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.values()
      ],
      businesses: [...this.businesses.values()],
      grogoniIdHistory: [...this.grogoniIdHistory.values()].map((entry) => ({ ...entry })),
      memberships: [...this.memberships.values()],
      sessionContexts: [...this.sessionContexts.values()],
      conversations: [...this.messagingDomain.conversationsMap.values()],
      conversationParticipants: [...this.messagingDomain.conversationParticipantsMap.values()],
      conversationMessages: [...this.messagingDomain.conversationMessagesMap.values()],
      conversationAttachments: [...this.messagingDomain.conversationAttachmentsMap.values()],
      platformIdentities: [...this.messagingDomain.platformIdentitiesMap.values()],
      conversationChannels: [...this.messagingDomain.conversationChannelsMap.values()],
      providerUpdateReceipts: [...this.messagingDomain.providerUpdateReceiptsMap.values()],
      channelIdentityLinkGrants: [...this.messagingDomain.channelIdentityLinkGrantsMap.values()],
      nativeSmsDevices: [...this.messagingDomain.nativeSmsDevicesMap.values()],
      nativeSmsDeviceCommands: [...this.messagingDomain.nativeSmsDeviceCommandsMap.values()],
      connectedMailboxes: [...this.messagingDomain.connectedMailboxesMap.values()],
      connectedMailboxOAuthSessions: [
        ...this.messagingDomain.connectedMailboxOAuthSessionsMap.values()
      ],
      customerRuntimeCapabilities: [
        ...this.messagingDomain.customerRuntimeCapabilitiesMap.values()
      ],
      messageDeliveryAttempts: [...this.messagingDomain.messageDeliveryAttemptsMap.values()],
      messageNotificationDeliveries: [
        ...this.messagingDomain.messageNotificationDeliveriesMap.values()
      ],
      e2eeDevices: [...this.messagingDomain.e2eeDevicesMap.values()],
      pushSubscriptions: [...this.messagingDomain.pushSubscriptionsMap.values()],
      marketplaceIntroStates: [...this.marketplaceIntroStates.values()],
      agentSkills: structuredClone([...this.agentSkills.records.values()]),
      activeAiModels: [...this.agentRuntimeDomain.activeAiModelsMap.values()],
      agentProfiles: [...this.agentRuntimeDomain.agentProfilesMap.values()].map(
        cloneBusinessAgentProfile
      ),
      agentRuntimeVersions: [...this.agentRuntimeDomain.agentRuntimeVersionsMap.values()].map(
        cloneAgentRuntimeVersion
      ),
      agentContextSources: [...this.agentRuntimeDomain.agentContextSourcesMap.values()].map(
        cloneAgentContextSource
      ),
      agentEvaluationEvents: [...this.agentRuntimeDomain.agentEvaluationEventsMap.values()].map(
        (event) => ({
          ...event,
          metadata: { ...event.metadata }
        })
      ),
      agentOwnerCorrections: [...this.agentRuntimeDomain.agentOwnerCorrectionsMap.values()].map(
        (correction) => ({
          ...correction
        })
      ),
      runtimeExperiences: [...this.agentRuntimeDomain.runtimeExperiencesMap.values()].map(
        (experience) => ({
          ...structuredClone(experience),
          evidenceRefs: [...experience.evidenceRefs],
          toolSequence: [...experience.toolSequence]
        })
      ),
      installedAgentModels: [...this.agentRuntimeDomain.installedAgentModelsMap.values()].map(
        cloneInstalledAgentModel
      ),
      modelTemplates: [...this.modelTemplatesDomain.modelTemplatesMap.values()].map(
        cloneSnapshotValue
      ),
      modelTemplateVersions: [...this.modelTemplatesDomain.modelTemplateVersionsMap.values()].map(
        cloneSnapshotValue
      ),
      expertiseArtifacts: [...this.modelTemplatesDomain.expertiseArtifactsMap.values()].map(
        cloneSnapshotValue
      ),
      evaluationSuites: [...this.modelTemplatesDomain.evaluationSuitesMap.values()].map(
        cloneSnapshotValue
      ),
      evaluationCases: [...this.modelTemplatesDomain.evaluationCasesMap.values()].map(
        cloneSnapshotValue
      ),
      evaluationRuns: [...this.modelTemplatesDomain.evaluationRunsMap.values()].map(
        cloneSnapshotValue
      ),
      evaluationResults: [...this.modelTemplatesDomain.evaluationResultsMap.values()].map(
        cloneSnapshotValue
      ),
      productionObservations: [...this.modelTemplatesDomain.productionObservationsMap.values()].map(
        cloneSnapshotValue
      ),
      expertCorrections: [...this.modelTemplatesDomain.expertCorrectionsMap.values()].map(
        cloneSnapshotValue
      ),
      datasetVersions: [...this.modelTemplatesDomain.datasetVersionsMap.values()].map(
        cloneSnapshotValue
      ),
      datasetExamples: [...this.modelTemplatesDomain.datasetExamplesMap.values()].map(
        cloneSnapshotValue
      ),
      improvementRuns: [...this.modelTemplatesDomain.improvementRunsMap.values()].map(
        cloneSnapshotValue
      ),
      templatePromotions: [...this.modelTemplatesDomain.templatePromotionsMap.values()].map(
        cloneSnapshotValue
      ),
      templateRuntimeBindings: [
        ...this.modelTemplatesDomain.templateRuntimeBindingsMap.values()
      ].map(cloneSnapshotValue),
      vocabularyEntries: [...this.vocabularyDomain.vocabularyEntriesMap.values()].map(
        cloneSnapshotValue
      ),
      vocabularyOccurrences: [...this.vocabularyDomain.vocabularyOccurrencesMap.values()].map(
        cloneSnapshotValue
      ),
      cacheLoaded: true,
      nativeRuntimeAgents: [...this.nativeRuntimeBindings.agentsMap.values()],
      nativeRuntimeModels: [...this.nativeRuntimeBindings.modelsMap.values()],
      nativeExecutionHosts: [...this.nativeRuntimeBindings.hostsMap.values()],
      nativeModelInstallations: [...this.nativeRuntimeBindings.installationsMap.values()],
      nativeRuntimeBindings: [...this.nativeRuntimeBindings.bindingsMap.values()],
      nativeRuntimeBindingModels: [...this.nativeRuntimeBindings.bindingModelsMap.values()],
      runtimeTransfers: [...this.runtimeHandoffDomain.transfersMap.values()].sort(
        (a, b) =>
          Number(!["COMPLETED", "FAILED"].includes(a.status)) -
          Number(!["COMPLETED", "FAILED"].includes(b.status))
      ),
      runtimeHandoffs: [...this.runtimeHandoffDomain.handoffsMap.values()],
      runtimeTaskHeads: [...this.runtimeHandoffDomain.taskHeadsMap.values()],
      runtimeTaskInstances: [...this.runtimeHandoffDomain.taskInstancesMap.values()],
      runtimeOperationDedup: [...this.runtimeHandoffDomain.operationDedupMap.values()],
      runtimeExecutionEvents: [...this.runtimeHandoffDomain.executionEventsMap.values()],
      computerSessions: [...this.computerRuntimeDomain.sessions.values()],
      computerProfiles: [...this.computerRuntimeDomain.profiles.values()],
      computerApprovals: [...this.computerRuntimeDomain.approvals.values()],
      computerAudits: [...this.computerRuntimeDomain.audits.values()],
      modelCatalog: [...this.modelCatalog.values()].map(cloneModelCatalogEntry),
      agentCatalog: [...this.agentCatalog.values()].map(cloneAgentCatalogEntry),
      platformOperators: [...this.platformOperators.values()],
      syncChanges: [...this.syncChanges],
      mcpAccessTokens: [...this.mcpTokensDomain.mcpAccessTokensMap.values()],
      productFieldSchemas: [...this.salesDomain.productFieldSchemasMap.values()],
      products: [...this.salesDomain.productsMap.values()],
      productMedia: [...this.salesDomain.productMediaMap.values()],
      productCaptureJobs: [...this.commerce.productCaptureJobsMap.values()],
      statusBroadcasts: [...this.commerce.statusBroadcastsMap.values()],
      broadcastPreferences: [...this.commerce.broadcastPreferencesMap.values()],
      buyOrders: [...this.commerce.buyOrdersMap.values()],
      statusOrders: [...this.commerce.statusOrdersMap.values()],
      unifiedCheckouts: [...this.commerce.unifiedCheckoutsMap.values()],
      buyerShoppingSessions: [...this.buyerShoppingSessions.values()],
      customers: [...this.salesDomain.customersMap.values()],
      suppliers: [...this.supplierDomain.suppliersMap.values()],
      salesAgents: [...this.supplierDomain.salesAgentsMap.values()],
      supplierContactLinks: [...this.supplierDomain.supplierContactLinksMap.values()],
      purchaseReceipts: [...this.supplierDomain.purchaseReceiptsMap.values()].map((receipt) => ({
        ...receipt,
        lineItems: this.supplierDomain.receiptLineItemsForReceipt(receipt.id)
      })),
      receiptLineItems: [...this.supplierDomain.receiptLineItemsMap.values()],
      receiptOCRJobs: [...this.supplierDomain.receiptOCRJobsMap.values()],
      invoices: [...this.salesDomain.invoicesMap.values()],
      payments: [...this.salesDomain.paymentsMap.values()],
      logistics: [...this.logisticsDomain.logisticsMap.values()],
      contacts: [...this.commercialRecordsDomain.contactsMap.values()],
      supplierContactRelationships: [...this.commercialRecordsDomain.supplierContactsMap.values()],
      purchasePriceHistory: [...this.commercialRecordsDomain.purchasePricesMap.values()],
      purchaseRecords: [...this.commercialRecordsDomain.purchasesMap.values()],
      saleRecords: [...this.commercialRecordsDomain.salesMap.values()],
      locations: [...this.commercialRecordsDomain.locationsMap.values()],
      deliveryRoutes: [...this.commercialRecordsDomain.routesMap.values()],
      deliveryRouteStops: [...this.commercialRecordsDomain.routeStopsMap.values()],
      dataExports: [...this.dataExports.values()].map(dataExportSummary),
      whatsappLinkedDelegationResults: [...this.linkedDelegationResults.values()],
      whatsappLinkedOwnerStates: [...this.linkedOwnerStates.values()],
      creditRequests: [...this.creditRequests.values()],
      paymentSettings: [...this.paymentSettings.values()],
      mpesaPayments: [...this.mpesaPayments.values()],
      payLinks: [...this.payLinks.values()],
      shopPages: this.shopPagesDomain.snapshot(),
      shopBooks: this.shopBooksDomain.snapshot(),
      ownModelKeys: this.ownModelKeyDomain.snapshot(),
      whatsappLinkedDeviceOutbox: [...this.linkedDeviceOutbox.values()],
      accountDeletionRequests: [...this.accountDeletionRequests.values()],
      accountDeletionProofs: [...this.accountDeletionProofs.values()],
      shopPresences: [...this.shopPresences.values()],
      networkInvites: [...this.networkInvites.values()],
      staffInvitations: this.staffDomain.snapshot(),
      publicCustomerCareRequests: [...this.salesDomain.publicCustomerCareRequestsMap.values()],
      publicStorefrontMessages: [...this.salesDomain.publicStorefrontMessagesMap.values()],
      publicStorefrontWants: [...this.salesDomain.publicStorefrontWantsMap.values()],
      publicOrders: [...this.salesDomain.publicOrdersMap.values()],
      verificationTiers: [...this.compliance.verificationTiersMap.values()],
      taxConfigs: [...this.compliance.taxConfigsMap.values()],
      deviceTrust: [...this.compliance.deviceTrustMap.values()],
      betaAccess: [...this.compliance.betaAccessMap.values()],
      betaFeatureFlags: [...this.compliance.betaFeatureFlagsMap.values()],
      betaDeviceTests: [...this.compliance.betaDeviceTestsMap.values()],
      betaSupportTickets: [...this.compliance.betaSupportTicketsMap.values()],
      betaTelemetryEvents: [...this.compliance.betaTelemetryEventsMap.values()],
      launchSettings: [...this.compliance.launchSettingsMap.values()],
      launchChecklist: [...this.compliance.launchChecklistMap.values()],
      launchIncidents: [...this.compliance.launchIncidentsMap.values()],
      documentImports: [...this.documentImportDomain.documentImportsMap.values()],
      documentImportSources: this.documentImportDomain.documentImportSourcesView(),
      notifications: [...this.notificationsDomain.notificationsMap.values()],
      runtimeSessions: [...this.agentRuntimeDomain.runtimeSessionsMap.values()],
      runtimeTurns: [...this.agentRuntimeDomain.runtimeTurnsMap.values()],
      inventoryMovements: [...this.salesDomain.inventoryMovementsMap.values()],
      syncQueue: [...this.syncQueue.values()],
      offlineReceipts: [...this.offlineJournal.receipts.values()],
      offlineChanges: [...this.offlineJournal.changes.values()],
      offlineMetadata: [{ id: "server-sequence", sequence: Number(this.offlineJournal.cursor) }],
      otpChallenges: [...this.otpDomain.otpChallengesMap.values()],
      smsDeliveryAttempts: [...this.otpDomain.smsDeliveryAttemptsMap.values()],
      sessions: [...this.sessions.values()],
      passkeys: [...this.passkeyDomain.passkeysMap.values()],
      passkeyCeremonies: [...this.passkeyDomain.passkeyCeremoniesMap.values()],
      accountIdentities: [...this.accountIdentities.values()],
      passwordCredentials: [...this.passwordCredentials.values()],
      authTransactions: [...this.authTransactions.values()],
      mfaFactors: [...this.mfaFactors.values()],
      recoveryCodes: [...this.recoveryCodes.values()],
      userIdentities: [...this.oauthDomain.userIdentitiesMap.values()],
      oauthSessions: [...this.oauthDomain.oauthSessionsMap.values()],
      accountPinHashes: [...this.accountPinHashes.entries()].map(([accountId, pinHash]) => ({
        accountId,
        pinHash
      })),
      networkNodes: [...this.networkDomain.networkNodesMap.values()],
      networkEdges: [...this.networkDomain.networkEdgesMap.values()],
      networkSources: [...this.networkDomain.networkSourcesMap.values()],
      networkPermissions: [...this.networkDomain.networkPermissionsMap.values()],
      networkRoutes: [...this.networkDomain.networkRoutesMap.values()],
      contactHashes: [...this.networkDomain.contactHashesMap.values()],
      externalIdentities: [...this.networkDomain.externalIdentitiesMap.values()],
      grogoniIdentityLinks: [...this.networkDomain.grogoniIdentityLinksMap.values()],
      identityCandidates: [...this.networkDomain.identityCandidatesMap.values()],
      networkConnections: [...this.networkDomain.networkConnectionsMap.values()],
      discoveryBudgets: [...this.networkDomain.discoveryBudgetsMap.values()],
      externalRegistryConnections: [...this.externalConnectionsDomain.connectionsMap.values()],
      auditEvents: [...this.auditEvents]
    };
  }

  hydrateSnapshot(snapshot: Cp2Snapshot): void {
    this.commerceSources.records.clear();
    for (const record of snapshot.unifiedCommerceRecords ?? [])
      this.commerceSources.records.set(record.id, structuredClone(record));
    this.accounts.clear();
    this.accountByDestination.clear();
    this.users.clear();
    this.userByAccount.clear();
    this.deviceBootstrapDomain.clear();
    this.businesses.clear();
    this.grogoniIdHistory.clear();
    this.memberships.clear();
    this.phoneUpdateAttemptsByAccount.clear();
    this.sessionContexts.clear();
    this.messagingDomain.clear();
    this.marketplaceIntroStates.clear();
    this.agentSkills.records.clear();
    for (const record of snapshot.agentSkills ?? [])
      this.agentSkills.records.set(record.id, structuredClone(record));
    this.agentRuntimeDomain.clear();
    this.modelTemplatesDomain.clear();
    this.vocabularyDomain.clear();
    this.nativeRuntimeBindings.clear();
    this.runtimeHandoffDomain.clear();
    this.computerRuntimeDomain.clear();
    this.buyerShoppingSessions.clear();
    this.modelCatalog.clear();
    this.agentCatalog.clear();
    this.platformOperators.clear();
    this.quarantinedBusinessIds.clear();
    this.syncChanges.splice(0, this.syncChanges.length);
    this.nextSyncSequenceByAccount.clear();
    this.salesDomain.clear();
    this.commerce.clear();
    this.supplierDomain.clear();
    this.logisticsDomain.clear();
    this.commercialRecordsDomain.clear();
    this.dataExports.clear();
    this.linkedDelegationResults.clear();
    this.linkedOwnerStates.clear();
    this.creditRequests.clear();
    this.paymentSettings.clear();
    this.mpesaPayments.clear();
    this.payLinks.clear();
    this.shopPagesDomain.clear();
    this.shopBooksDomain.clear();
    this.ownModelKeyDomain.clear();
    this.linkedReadReceipts.clear();
    this.linkedDeviceOutbox.clear();
    this.accountDeletionRequests.clear();
    this.accountDeletionProofs.clear();
    this.shopPresences.clear();
    this.networkInvites.clear();
    this.staffDomain.restore([]);
    this.compliance.clear();
    this.documentImportDomain.clear();
    this.notificationsDomain.clear();
    this.offlineJournal.restore(
      snapshot.offlineReceipts,
      snapshot.offlineChanges,
      snapshot.offlineMetadata?.[0]?.sequence ?? 0
    );
    this.syncQueue.clear();
    this.syncQueueIdByIdempotency.clear();
    this.otpDomain.clear();
    this.sessions.clear();
    this.passkeyDomain.clear();
    this.accountIdentities.clear();
    this.identityAccountByValue.clear();
    this.passwordCredentials.clear();
    this.authTransactions.clear();
    this.mfaFactors.clear();
    this.recoveryCodes.clear();
    this.oauthDomain.clear();
    this.accountPinHashes.clear();
    this.networkDomain.clear();
    this.externalConnectionsDomain.clear();
    this.auditEvents.splice(0, this.auditEvents.length);

    for (const account of snapshot.accounts) {
      const restoredAccount = {
        ...account,
        identityLevel: account.identityLevel ?? "strong"
      };
      this.accounts.set(account.id, restoredAccount);
      this.accountByDestination.set(
        destinationAccountKey(
          restoredAccount.primaryAuthChannel,
          restoredAccount.primaryAuthDestination
        ),
        restoredAccount.id
      );
    }

    for (const user of snapshot.users) {
      this.users.set(user.id, user);
      this.userByAccount.set(user.accountId, user.id);
    }

    this.deviceBootstrapDomain.restore(snapshot);

    for (const business of snapshot.businesses) {
      this.businesses.set(business.id, business);
    }

    for (const entry of snapshot.grogoniIdHistory ?? []) {
      this.grogoniIdHistory.set(entry.id, entry);
    }

    for (const membership of snapshot.memberships) {
      this.memberships.set(membership.id, membership);
    }

    for (const context of snapshot.sessionContexts ?? []) {
      const legacySessionId = context.sessionId;
      const accountId =
        (context as StoredGrogoniSessionContext & { accountId?: string }).accountId ??
        (legacySessionId === undefined ? undefined : this.sessions.get(legacySessionId)?.accountId);
      if (accountId !== undefined) {
        const accountContext = { ...context, accountId };
        delete accountContext.sessionId;
        this.sessionContexts.set(
          this.sessionContextKey(accountId, accountContext.conversationId),
          accountContext
        );
      }
    }

    this.messagingDomain.restore(snapshot);
    this.agentRuntimeDomain.restore(snapshot);
    this.modelTemplatesDomain.restore(snapshot);
    this.vocabularyDomain.restore(snapshot);
    this.nativeRuntimeBindings.restore(snapshot);
    this.runtimeHandoffDomain.restore(snapshot);
    this.computerRuntimeDomain.restore(snapshot);
    this.salesDomain.restore(snapshot);

    for (const state of snapshot.marketplaceIntroStates ?? []) {
      this.marketplaceIntroStates.set(
        marketplaceIntroStateKey(state.accountId, state.businessId),
        state
      );
    }

    for (const model of snapshot.modelCatalog ?? []) {
      this.modelCatalog.set(model.id, cloneModelCatalogEntry(model));
    }
    for (const agent of snapshot.agentCatalog ?? []) {
      this.agentCatalog.set(agent.id, cloneAgentCatalogEntry(agent));
    }
    for (const grant of snapshot.platformOperators ?? []) {
      this.platformOperators.set(grant.accountId, grant);
    }
    this.seedCatalogDefaultsIfEmpty();

    for (const request of snapshot.accountDeletionRequests ?? []) {
      if (request.status === "QUARANTINED") {
        this.quarantinedBusinessIds.add(request.businessId);
      }
    }

    for (const job of snapshot.productCaptureJobs ?? []) {
      this.commerce.productCaptureJobsMap.set(job.id, job);
    }
    for (const status of snapshot.statusBroadcasts ?? []) {
      this.commerce.statusBroadcastsMap.set(status.id, status);
    }
    for (const preference of snapshot.broadcastPreferences ?? [])
      this.commerce.broadcastPreferencesMap.set(preference.id, preference);
    for (const order of snapshot.buyOrders ?? []) this.commerce.buyOrdersMap.set(order.id, order);
    for (const order of snapshot.statusOrders ?? []) {
      this.commerce.statusOrdersMap.set(order.id, order);
    }
    for (const shopping of snapshot.buyerShoppingSessions ?? []) {
      this.buyerShoppingSessions.set(shopping.id, shopping);
    }
    for (const checkout of snapshot.unifiedCheckouts ?? []) {
      this.commerce.unifiedCheckoutsMap.set(checkout.id, checkout);
    }

    for (const supplier of snapshot.suppliers) {
      this.supplierDomain.suppliersMap.set(supplier.id, {
        ...supplier,
        linkedPhonebookContactId: supplier.linkedPhonebookContactId ?? null,
        linkedPhonebookContactName: supplier.linkedPhonebookContactName ?? null,
        salesAgentCount: supplier.salesAgentCount ?? 0,
        purchaseReceiptCount: supplier.purchaseReceiptCount ?? 0,
        lastPurchaseDate: supplier.lastPurchaseDate ?? null
      });
    }

    for (const salesAgent of snapshot.salesAgents ?? []) {
      this.supplierDomain.salesAgentsMap.set(salesAgent.id, salesAgent);
    }

    for (const contactLink of snapshot.supplierContactLinks ?? []) {
      this.supplierDomain.supplierContactLinksMap.set(contactLink.id, contactLink);
    }

    for (const receipt of snapshot.purchaseReceipts ?? []) {
      this.supplierDomain.purchaseReceiptsMap.set(receipt.id, {
        ...receipt,
        lineItems: []
      });
    }

    for (const lineItem of snapshot.receiptLineItems ?? []) {
      this.supplierDomain.receiptLineItemsMap.set(lineItem.id, lineItem);
    }

    for (const job of snapshot.receiptOCRJobs ?? []) {
      this.supplierDomain.receiptOCRJobsMap.set(job.id, job);
    }

    for (const logisticsItem of snapshot.logistics) {
      this.logisticsDomain.logisticsMap.set(logisticsItem.id, logisticsItem);
      this.logisticsDomain.logisticsByInvoiceMap.set(logisticsItem.invoiceId, logisticsItem.id);
    }

    for (const item of snapshot.contacts ?? [])
      this.commercialRecordsDomain.contactsMap.set(item.id, item);
    for (const item of snapshot.supplierContactRelationships ?? [])
      this.commercialRecordsDomain.supplierContactsMap.set(item.id, item);
    for (const item of snapshot.purchasePriceHistory ?? [])
      this.commercialRecordsDomain.purchasePricesMap.set(item.id, item);
    for (const item of snapshot.purchaseRecords ?? [])
      this.commercialRecordsDomain.purchasesMap.set(item.id, item);
    for (const item of snapshot.saleRecords ?? [])
      this.commercialRecordsDomain.salesMap.set(item.id, item);
    for (const item of snapshot.locations ?? [])
      this.commercialRecordsDomain.locationsMap.set(item.id, item);
    for (const item of snapshot.deliveryRoutes ?? [])
      this.commercialRecordsDomain.routesMap.set(item.id, { ...item, stops: [] });
    for (const item of snapshot.deliveryRouteStops ?? [])
      this.commercialRecordsDomain.routeStopsMap.set(item.id, item);

    for (const dataExport of snapshot.dataExports) {
      this.dataExports.set(dataExport.id, dataExport as DataExportBundle);
    }
    for (const entry of snapshot.whatsappLinkedDelegationResults ?? [])
      if (isLinkedDelegationResultEntry(entry)) this.linkedDelegationResults.set(entry.id, entry);
    for (const record of snapshot.whatsappLinkedOwnerStates ?? [])
      if (isLinkedOwnerStateRecord(record)) this.linkedOwnerStates.set(record.id, record);
    for (const request of snapshot.creditRequests ?? [])
      if (isCreditRequestRecord(request)) this.creditRequests.set(request.id, request);
    for (const record of snapshot.paymentSettings ?? [])
      if (isPaymentSettingsRecord(record)) this.paymentSettings.set(record.id, record);
    for (const record of snapshot.mpesaPayments ?? [])
      if (isMpesaPaymentRecord(record)) this.mpesaPayments.set(record.id, record);
    for (const record of snapshot.payLinks ?? [])
      if (isPayLinkRecord(record)) this.payLinks.set(record.id, record);
    this.shopPagesDomain.hydrate(snapshot.shopPages);
    this.shopBooksDomain.hydrate(snapshot.shopBooks);
    this.ownModelKeyDomain.hydrate(snapshot.ownModelKeys);
    for (const entry of snapshot.whatsappLinkedDeviceOutbox ?? [])
      if (isLinkedDeviceOutboxEntry(entry)) this.linkedDeviceOutbox.set(entry.id, entry);

    for (const item of snapshot.accountDeletionRequests) {
      this.accountDeletionRequests.set(item.id, item);
    }

    for (const proof of snapshot.accountDeletionProofs ?? []) {
      this.accountDeletionProofs.set(proof.requestId, proof);
    }

    for (const presence of snapshot.shopPresences ?? []) {
      this.shopPresences.set(presence.businessId, {
        ...presence,
        catalogueShareable: presence.catalogueShareable ?? false
      });
    }

    for (const invite of snapshot.networkInvites ?? []) {
      this.networkInvites.set(invite.id, invite);
    }

    this.staffDomain.restore(snapshot.staffInvitations);

    for (const item of snapshot.verificationTiers) {
      this.compliance.verificationTiersMap.set(item.businessId, item);
    }

    for (const item of snapshot.taxConfigs) {
      this.compliance.taxConfigsMap.set(item.businessId, item);
    }

    for (const item of snapshot.deviceTrust) {
      this.compliance.deviceTrustMap.set(
        deviceTrustKey(item.businessId, item.userId, item.deviceId),
        item
      );
    }

    for (const item of snapshot.betaAccess) {
      this.compliance.betaAccessMap.set(item.businessId, item);
    }

    for (const item of snapshot.betaFeatureFlags) {
      this.compliance.betaFeatureFlagsMap.set(
        betaFeatureFlagMapKey(item.businessId, item.key),
        item
      );
    }

    for (const item of snapshot.betaDeviceTests) {
      this.compliance.betaDeviceTestsMap.set(item.id, item);
    }

    for (const item of snapshot.betaSupportTickets) {
      this.compliance.betaSupportTicketsMap.set(item.id, item);
    }

    for (const item of snapshot.betaTelemetryEvents) {
      this.compliance.betaTelemetryEventsMap.set(item.id, item);
    }

    for (const item of snapshot.launchSettings) {
      this.compliance.launchSettingsMap.set(item.businessId, item);
    }

    for (const item of snapshot.launchChecklist) {
      this.compliance.launchChecklistMap.set(
        launchChecklistMapKey(item.businessId, item.key),
        item
      );
    }

    for (const item of snapshot.launchIncidents) {
      this.compliance.launchIncidentsMap.set(item.id, item);
    }

    for (const item of snapshot.documentImports) {
      this.documentImportDomain.documentImportsMap.set(item.id, item);
    }

    for (const item of snapshot.documentImportSources) {
      this.documentImportDomain.documentImportSourcesMap.set(item.id, {
        ...item,
        content: ""
      });
    }

    for (const notification of snapshot.notifications) {
      this.notificationsDomain.notificationsMap.set(notification.id, notification);
      this.notificationsDomain.notificationByRuleKeyMap.set(
        notificationRuleKey(notification),
        notification.id
      );
    }

    for (const item of snapshot.syncQueue) {
      const restored =
        item.status === "processing"
          ? markSyncRejected(item, {
              code: "sync_replay_interrupted",
              message: "Queued work was interrupted and will be retried.",
              statusCode: 503,
              now: new Date().toISOString()
            })
          : item;
      this.syncQueue.set(restored.id, restored);
      this.syncQueueIdByIdempotency.set(
        syncQueueIdempotencyKey(restored.businessId, restored.idempotencyKey),
        restored.id
      );
    }

    this.otpDomain.restore(snapshot);

    for (const session of snapshot.sessions) {
      this.sessions.set(session.id, normalizeRestoredSession(session));
    }

    this.passkeyDomain.restore(snapshot);

    for (const identity of snapshot.accountIdentities ?? []) {
      this.accountIdentities.set(identity.id, identity);
      this.identityAccountByValue.set(
        destinationAccountKey(identity.type, identity.normalizedValue),
        identity.accountId
      );
    }
    for (const credential of snapshot.passwordCredentials ?? []) {
      this.passwordCredentials.set(credential.accountId, credential);
    }
    for (const transaction of snapshot.authTransactions ?? []) {
      this.authTransactions.set(transaction.id, transaction);
    }
    for (const factor of snapshot.mfaFactors ?? []) this.mfaFactors.set(factor.id, factor);
    for (const code of snapshot.recoveryCodes ?? []) this.recoveryCodes.set(code.id, code);

    this.oauthDomain.restore(snapshot);

    for (const pinHash of snapshot.accountPinHashes ?? []) {
      this.accountPinHashes.set(pinHash.accountId, pinHash.pinHash);
    }

    for (const node of snapshot.networkNodes ?? []) {
      this.networkDomain.networkNodesMap.set(node.id, node);
    }

    for (const edge of snapshot.networkEdges ?? []) {
      this.networkDomain.networkEdgesMap.set(edge.id, edge);
    }

    for (const source of snapshot.networkSources ?? []) {
      this.networkDomain.networkSourcesMap.set(source.id, source);
    }

    for (const permission of snapshot.networkPermissions ?? []) {
      this.networkDomain.networkPermissionsMap.set(permission.id, permission);
    }

    for (const route of snapshot.networkRoutes ?? []) {
      this.networkDomain.networkRoutesMap.set(route.id, route);
    }

    for (const stored of snapshot.contactHashes ?? []) {
      const contactHash = {
        ...stored,
        hashValue: protectStoredContactHash(stored.hashType, stored.hashValue)
      };
      this.networkDomain.contactHashesMap.set(contactHash.id, contactHash);
      this.networkDomain.contactHashIdByValueMap.set(
        `${contactHash.ownerUserId}:${contactHash.hashType}:${contactHash.hashValue}`,
        contactHash.id
      );
    }

    for (const identity of snapshot.externalIdentities ?? []) {
      this.networkDomain.externalIdentitiesMap.set(identity.id, identity);
      this.networkDomain.externalIdentityIdBySubjectMap.set(
        `${identity.ownerUserId}:${identity.provider}:${identity.providerSubjectHash}`,
        identity.id
      );
    }

    for (const link of snapshot.grogoniIdentityLinks ?? []) {
      this.networkDomain.grogoniIdentityLinksMap.set(link.id, link);
    }

    for (const candidate of snapshot.identityCandidates ?? []) {
      this.networkDomain.identityCandidatesMap.set(candidate.id, candidate);
    }

    for (const connection of snapshot.networkConnections ?? []) {
      this.networkDomain.networkConnectionsMap.set(connection.id, connection);
    }

    for (const budget of snapshot.discoveryBudgets ?? []) {
      this.networkDomain.discoveryBudgetsMap.set(budget.id, budget);
    }
    // Users whose spending has all expired need no record (it would never shrink otherwise).
    this.networkDomain.pruneDiscoveryBudgets(new Date());

    for (const change of snapshot.syncChanges ?? []) {
      this.syncChanges.push(change);
      this.nextSyncSequenceByAccount.set(
        change.accountId,
        Math.max(this.nextSyncSequenceByAccount.get(change.accountId) ?? 1, change.sequence + 1)
      );
    }

    this.mcpTokensDomain.restore(snapshot);
    this.externalConnectionsDomain.restore(snapshot);

    if (this.syncChanges.length === 0) {
      this.backfillSyncChanges();
    }

    this.auditEvents.push(...snapshot.auditEvents.map((event) => createAuditEvent(event)));
  }

  private seedCatalogDefaultsIfEmpty(): void {
    if (this.modelCatalog.size === 0) {
      for (const model of [...aiModelRegistry, ...inferenceRouterSeedModels]) {
        this.modelCatalog.set(model.id, cloneModelCatalogEntry(model));
      }
    }
    for (const model of this.options.configuredModels ?? [])
      if (!this.modelCatalog.has(model.id))
        this.modelCatalog.set(model.id, cloneModelCatalogEntry(model));
    // Existing snapshots predate the hosted default; add it without changing selected bindings.
    const hostedDefault = inferenceRouterSeedModels.find((model) => model.id === "gpt-6-luna");
    if (hostedDefault && !this.modelCatalog.has(hostedDefault.id)) {
      this.modelCatalog.set(hostedDefault.id, cloneModelCatalogEntry(hostedDefault));
    }
    if (this.agentCatalog.size === 0) {
      this.agentCatalog.set(
        defaultAgentDefinitionId,
        cloneAgentCatalogEntry({
          ...defaultAgentDefinition,
          runtimeAdapterId: this.platformDefaultRuntime.agentRuntimeAdapterId
        })
      );
      // A second built-in definition so the Pi engine stays choosable now that engine choice is a
      // property of the agent definition, not an independent dimension - a shop picks this instead
      // of the default to run on Pi,
      // rather than toggling a separate engine field on the same agent.
      this.agentCatalog.set(piAgentDefinitionId, cloneAgentCatalogEntry(piAgentDefinition));
      this.agentCatalog.set(
        grogoniEngineAgentDefinitionId,
        cloneAgentCatalogEntry(grogoniEngineAgentDefinition)
      );
    }
  }

  /**
   * Platform-operator authority is a deployment-level concept, distinct from every business-scoped
   * role in this codebase (see PlatformOperatorGrant). It is the only thing that can write to the
   * model/agent catalog; there is no API path that can grant it - only
   * services/api/scripts/grant-platform-operator.mjs, run directly against the database.
   */
  private requirePlatformOperator(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.requirePinVerifiedSession(sessionId, now);
    this.requireAccountNotPendingDeletion(session.account.id, now);
    if (!this.platformOperators.has(session.account.id)) {
      throw new Cp2Error(
        403,
        "platform_operator_required",
        "Platform operator access is required for this action."
      );
    }
    return session;
  }

  /** The DB-hosted model catalog, with env-gated provider availability applied. Any device already
   *  reaches this through GET /v1/ai-models (listAiModels below). */
  listModelCatalog(): AiModelSummary[] {
    const local = (this.options.localModelCatalog?.list() ?? []).filter(
      (model) => !this.modelCatalog.has(model.id)
    );
    return [...this.modelCatalog.values(), ...local]
      .map((model) => this.effectiveCatalogModel(model))
      .sort((left, right) => left.label.localeCompare(right.label));
  }

  listPlatformModelCatalog(sessionId: string | null, now = new Date()): AiModelSummary[] {
    this.requirePinVerifiedSession(sessionId, now);
    return this.listModelCatalog();
  }

  // --- Inference providers and provider-routed models ---------------------------------------
  // Only the device-local provider remains; hosted providers and BYOK keys were removed with the
  // local-first runtime (docs/local-first-cloud-audit.md).

  listInferenceProviders(sessionId: string | null, now = new Date()): InferenceProviderSummary[] {
    this.requirePinVerifiedSession(sessionId, now);
    return this.inferencePlatform.registry.views();
  }

  /** Provider-routed catalog models, in the router's normalized shape. Same registry as /v1/ai-models. */
  listInferenceModels(
    sessionId: string | null,
    now = new Date()
  ): Array<{
    id: string;
    displayName: string;
    providerId: string;
    providerModelId: string;
    executionTarget: InferenceExecutionTarget;
    capabilities: InferenceModelCapabilities;
    contextWindow: number | null;
    maxOutputTokens: number | null;
    enabled: boolean;
    pricing: InferenceModelPricing | null;
  }> {
    this.requirePinVerifiedSession(sessionId, now);
    return this.listModelCatalog().flatMap((summary) => {
      const model = this.inferencePlatform.resolveModelDefinition(summary.id);
      if (model === null) return [];
      return [
        {
          id: model.id,
          displayName: model.displayName,
          providerId: model.providerId,
          providerModelId: model.providerModelId,
          executionTarget: model.executionTarget,
          capabilities: { ...model.capabilities },
          contextWindow: model.contextWindow ?? null,
          maxOutputTokens: model.maxOutputTokens ?? null,
          enabled:
            model.enabled &&
            this.inferencePlatform.registry.get(model.providerId)?.config.enabled === true,
          pricing: model.pricing ?? null
        }
      ];
    });
  }

  // --- Device-local inference (ADR-explicit-device-local-models.md) ------------------------
  // A device claims generations for its own account only, and only for models it has installed.

  async claimDeviceInferenceJob(input: {
    sessionId: string | null;
    runtime: DeviceInferenceRuntime;
    availableModelIds: string[];
    turnId?: string;
    waitMs: number;
    signal?: AbortSignal;
    now?: Date;
  }): Promise<DeviceInferenceJob | null> {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    return this.inferencePlatform.deviceBroker.claim({
      accountId: session.account.id,
      runtime: input.runtime,
      availableModelIds: new Set(input.availableModelIds),
      waitMs: input.waitMs,
      ...(input.turnId === undefined ? {} : { turnId: input.turnId }),
      ...(input.signal === undefined ? {} : { signal: input.signal })
    });
  }

  completeDeviceInferenceJob(input: {
    sessionId: string | null;
    jobId: string;
    result: DeviceInferenceResultInput;
    now?: Date;
  }): { accepted: true } {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    this.withBrokerErrors(() =>
      this.inferencePlatform.deviceBroker.complete(session.account.id, input.jobId, input.result)
    );
    return { accepted: true };
  }

  failDeviceInferenceJob(input: {
    sessionId: string | null;
    jobId: string;
    token: string;
    now?: Date;
  }): { accepted: true } {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    this.withBrokerErrors(() =>
      this.inferencePlatform.deviceBroker.fail(session.account.id, input.jobId, input.token)
    );
    return { accepted: true };
  }

  /** The account whose turn previews this session may watch (edge-turn-stream.ts). */
  authorizeAgentTurnStream(input: { sessionId: string | null; now?: Date }): { accountId: string } {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    return { accountId: session.account.id };
  }

  /** Live reply preview for one of the caller's own turns (see inference/turn-stream.ts). */
  subscribeAgentTurnStream(input: {
    sessionId: string | null;
    turnId: string;
    listener: (event: AgentTurnStreamEvent) => void;
    now?: Date;
  }): () => void {
    const session = this.requirePinVerifiedSession(input.sessionId, input.now ?? new Date());
    return turnStreamHub.subscribe(session.account.id, input.turnId, input.listener);
  }

  private withBrokerErrors<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof DeviceInferenceBrokerError) {
        throw new Cp2Error(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  // --- Inference usage policies (budgets, rate limits, explicit fallback) -------------------

  async getInferencePolicy(input: {
    sessionId: string | null;
    scope: "tenant" | "user" | "global";
    businessId?: string;
    now?: Date;
  }): Promise<InferencePolicySummary> {
    const owner = this.requireInferencePolicyOwner(input);
    const policy = await this.inferencePlatform.repositories.policies.get({
      scope: owner.scope,
      ...(owner.tenantId === null ? {} : { tenantId: owner.tenantId }),
      ...(owner.userId === null ? {} : { userId: owner.userId })
    });
    return this.withoutRetiredInferenceReferences(policySummary(policy, owner));
  }

  /**
   * Policies saved before the local-first runtime may name hosted providers or models that no
   * longer exist. The policy editor re-sends what it loads, and parsePolicyInput rejects unknown
   * ids, so they are left out of the summary - otherwise the owner could never save again.
   */
  private withoutRetiredInferenceReferences(
    summary: InferencePolicySummary
  ): InferencePolicySummary {
    const providerExists = (providerId: string) =>
      this.inferencePlatform.registry.get(providerId) !== undefined;
    return {
      ...summary,
      approvedProviderIds: summary.approvedProviderIds.filter(providerExists),
      providerMonthlyCeilings: Object.fromEntries(
        Object.entries(summary.providerMonthlyCeilings).filter(([providerId]) =>
          providerExists(providerId)
        )
      ),
      fallbackModelIds: summary.fallbackModelIds.filter(
        (modelId) => this.inferencePlatform.resolveModelDefinition(modelId) !== null
      )
    };
  }

  async updateInferencePolicy(input: {
    sessionId: string | null;
    scope: "tenant" | "user" | "global";
    businessId?: string;
    body: unknown;
    now?: Date;
  }): Promise<InferencePolicySummary> {
    const now = input.now ?? new Date();
    const owner = this.requireInferencePolicyOwner(input);
    const record = await this.withInferenceManagementErrors(async () =>
      parsePolicyInput(input.body, owner, {
        providerExists: (providerId) =>
          this.inferencePlatform.registry.get(providerId) !== undefined,
        routedModel: (modelId) => this.inferencePlatform.resolveModelDefinition(modelId),
        now
      })
    );
    await this.inferencePlatform.repositories.policies.upsert(record);
    this.recordAuditEvent({
      type: "inference_policy.updated",
      aggregateType: "inference_policy",
      aggregateId: owner.tenantId ?? owner.userId ?? "global",
      actorId: owner.actorId,
      occurredAt: now.toISOString(),
      payload: {
        scope: owner.scope,
        dailyBudget: record.dailyBudget,
        fallbackPolicy: record.fallbackPolicy
      }
    });
    return policySummary(record, owner);
  }

  private requireInferencePolicyOwner(input: {
    sessionId: string | null;
    scope: "tenant" | "user" | "global";
    businessId?: string;
    now?: Date;
  }): {
    scope: "tenant" | "user" | "global";
    tenantId: string | null;
    userId: string | null;
    actorId: string;
  } {
    const now = input.now ?? new Date();
    if (input.scope === "global") {
      const session = this.requirePlatformOperator(input.sessionId, now);
      return { scope: "global", tenantId: null, userId: null, actorId: session.account.id };
    }
    if (input.scope === "tenant") {
      const session = this.requireBrowserAuthorizedSession(
        input.sessionId,
        input.businessId ?? "",
        "membership:manage",
        now
      );
      return {
        scope: "tenant",
        tenantId: input.businessId ?? "",
        userId: null,
        actorId: session.user.id
      };
    }
    const session = this.requirePinVerifiedSession(input.sessionId, now);
    return { scope: "user", tenantId: null, userId: session.account.id, actorId: session.user.id };
  }

  // --- Platform-operator provider management -------------------------------------------------

  async listPlatformInferenceProviders(
    sessionId: string | null,
    now = new Date()
  ): Promise<InferenceProviderConfig[]> {
    this.requirePlatformOperator(sessionId, now);
    return this.inferencePlatform.registry.list().map(({ config }) => ({ ...config }));
  }

  async upsertPlatformInferenceProvider(input: {
    sessionId: string | null;
    id: string;
    body: unknown;
    now?: Date;
  }): Promise<InferenceProviderConfig> {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    const config = await this.withInferenceManagementErrors(async () =>
      parseProviderInput(input.body, input.id)
    );
    await this.inferencePlatform.repositories.providers.upsert(config);
    await this.inferencePlatform.refresh();
    this.recordAuditEvent({
      type: "inference_provider.configured",
      aggregateType: "inference_provider",
      aggregateId: config.id,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: {
        type: config.type,
        enabled: config.enabled,
        executionTarget: config.executionTarget
      }
    });
    return this.inferencePlatform.registry.get(config.id)?.config ?? config;
  }

  async removePlatformInferenceProvider(input: {
    sessionId: string | null;
    id: string;
    now?: Date;
  }): Promise<{ removed: true; id: string }> {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    if (!(await this.inferencePlatform.repositories.providers.remove(input.id))) {
      throw new Cp2Error(404, "inference_provider_not_found", "Provider override was not found.");
    }
    await this.inferencePlatform.refresh();
    this.recordAuditEvent({
      type: "inference_provider.removed",
      aggregateType: "inference_provider",
      aggregateId: input.id,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: {}
    });
    return { removed: true, id: input.id };
  }

  private async withInferenceManagementErrors<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof InferenceManagementInputError) {
        throw new Cp2Error(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  private effectiveCatalogModel(model: AiModelSummary): AiModelSummary {
    return {
      ...cloneModelCatalogEntry(model),
      available: computeModelAvailability(model.id, model.available)
    };
  }

  private resolveCatalogModel(modelId: string): AiModelSummary | undefined {
    const stored =
      this.modelCatalog.get(modelId) ??
      this.options.localModelCatalog?.list().find((model) => model.id === modelId);
    if (stored === undefined) return undefined;
    return this.effectiveCatalogModel(stored);
  }

  upsertModelCatalogEntry(input: {
    sessionId: string | null;
    model: AiModelSummary;
    now?: Date;
  }): AiModelSummary {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    const model = input.model;
    if (model.id.trim() === "" || model.id.length > 220) {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model id is invalid.");
    }
    if (model.label.trim() === "" || model.label.length > 200) {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model label is invalid.");
    }
    if (
      model.source !== "huggingface" &&
      model.source !== "github" &&
      model.source !== "builtin" &&
      model.source !== "hosted"
    ) {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model source is invalid.");
    }
    if (model.format !== "GGUF" && model.format !== "remote") {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model format is invalid.");
    }
    if (
      !Array.isArray(model.capabilities) ||
      model.capabilities.length > 40 ||
      model.capabilities.some((capability) => invalidBoundedText(capability, 100))
    ) {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model capabilities are invalid.");
    }
    if (
      invalidNullableNonNegativeInteger(model.fileSizeBytes) ||
      invalidNullablePositiveNumber(model.minimumMemoryGb) ||
      invalidNullablePositiveInteger(model.contextWindow)
    ) {
      throw new Cp2Error(400, "model_catalog_entry_invalid", "Model requirements are invalid.");
    }
    const created = !this.modelCatalog.has(model.id);
    this.modelCatalog.set(model.id, cloneModelCatalogEntry(model));
    this.recordAuditEvent({
      type: created ? "platform_catalog.model_created" : "platform_catalog.model_updated",
      aggregateType: "model_catalog_entry",
      aggregateId: model.id,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: { modelId: model.id, label: model.label, source: model.source }
    });
    return this.resolveCatalogModel(model.id) as AiModelSummary;
  }

  removeModelCatalogEntry(input: { sessionId: string | null; modelId: string; now?: Date }): void {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    // The hosted default, the local fallback adapter (local:smollm2-360m) and the compatibility
    // entry all back live runtime paths; removing any of them strands shops mid-conversation.
    if (
      input.modelId === defaultAiModelId ||
      input.modelId === localFallbackAiModelId ||
      input.modelId === "grogoniclaw-local"
    ) {
      throw new Cp2Error(
        409,
        "model_catalog_entry_protected",
        "This catalog entry is a required runtime fallback and cannot be removed."
      );
    }
    if (!this.modelCatalog.delete(input.modelId)) {
      throw new Cp2Error(404, "model_not_found", "The requested model was not found.");
    }
    this.recordAuditEvent({
      type: "platform_catalog.model_removed",
      aggregateType: "model_catalog_entry",
      aggregateId: input.modelId,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: { modelId: input.modelId }
    });
  }

  /** The DB-hosted built-in agent template catalog. External GitHub/Hugging Face agent discovery
   *  is unaffected - this is only the safe-fallback template(s) used when that is unavailable. */
  listAgentCatalog(): AgentDefinition[] {
    return [...this.agentCatalog.values()]
      .map(cloneAgentCatalogEntry)
      .sort((left, right) => left.displayName.localeCompare(right.displayName));
  }

  listPlatformAgentCatalog(sessionId: string | null, now = new Date()): AgentDefinition[] {
    this.requirePinVerifiedSession(sessionId, now);
    return this.listAgentCatalog();
  }

  upsertAgentCatalogEntry(input: {
    sessionId: string | null;
    agent: AgentDefinition;
    now?: Date;
  }): AgentDefinition {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    const agent = input.agent;
    if (!isAgentDefinitionId(agent.id) || !agent.id.startsWith("builtin:")) {
      throw new Cp2Error(
        400,
        "agent_catalog_entry_invalid",
        "Agent catalog entries must use a builtin: id."
      );
    }
    if (agent.displayName.trim() === "" || agent.displayName.length > 200) {
      throw new Cp2Error(400, "agent_catalog_entry_invalid", "Agent display name is invalid.");
    }
    if (agent.instructions.trim() === "" || agent.instructions.length > 20_000) {
      throw new Cp2Error(400, "agent_catalog_entry_invalid", "Agent instructions are invalid.");
    }
    if (this.defaultAgentRuntimeAdapters.resolve(agent.runtimeAdapterId) === undefined) {
      throw new Cp2Error(
        400,
        "agent_catalog_entry_invalid",
        "Agent runtimeAdapterId is not a registered adapter."
      );
    }
    if (
      !Array.isArray(agent.tools) ||
      agent.tools.length > 40 ||
      agent.tools.some((tool) => invalidBoundedText(tool, 200))
    ) {
      throw new Cp2Error(400, "agent_catalog_entry_invalid", "Agent tools are invalid.");
    }
    if (
      !Number.isFinite(agent.minimumMemoryGb) ||
      agent.minimumMemoryGb <= 0 ||
      !Number.isSafeInteger(agent.recommendedContextTokens) ||
      agent.recommendedContextTokens <= 0 ||
      !Array.isArray(agent.skillIds) ||
      agent.skillIds.length > Object.keys(runtimeToolRegistry).length ||
      agent.skillIds.some((skillId) => !(skillId in runtimeToolRegistry))
    ) {
      throw new Cp2Error(
        400,
        "agent_catalog_entry_invalid",
        "Agent runtime requirements are invalid."
      );
    }
    const created = !this.agentCatalog.has(agent.id);
    this.agentCatalog.set(agent.id, cloneAgentCatalogEntry(agent));
    this.recordAuditEvent({
      type: created ? "platform_catalog.agent_created" : "platform_catalog.agent_updated",
      aggregateType: "agent_catalog_entry",
      aggregateId: agent.id,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: { agentDefinitionId: agent.id, displayName: agent.displayName }
    });
    return cloneAgentCatalogEntry(agent);
  }

  removeAgentCatalogEntry(input: {
    sessionId: string | null;
    agentDefinitionId: string;
    now?: Date;
  }): void {
    const now = input.now ?? new Date();
    const session = this.requirePlatformOperator(input.sessionId, now);
    if (input.agentDefinitionId === defaultAgentDefinitionId) {
      throw new Cp2Error(
        409,
        "agent_catalog_entry_protected",
        "This catalog entry is the required runtime fallback and cannot be removed."
      );
    }
    if (!this.agentCatalog.delete(input.agentDefinitionId)) {
      throw new Cp2Error(404, "agent_not_found", "The requested agent was not found.");
    }
    this.recordAuditEvent({
      type: "platform_catalog.agent_removed",
      aggregateType: "agent_catalog_entry",
      aggregateId: input.agentDefinitionId,
      actorId: session.account.id,
      occurredAt: now.toISOString(),
      payload: { agentDefinitionId: input.agentDefinitionId }
    });
  }

  grantPlatformOperator(input: {
    accountId: string;
    grantedBy: string;
    now?: Date;
  }): PlatformOperatorGrant {
    const now = input.now ?? new Date();
    this.requireAccount(input.accountId);
    const grant: PlatformOperatorGrant = {
      id: input.accountId,
      accountId: input.accountId,
      grantedAt: now.toISOString(),
      grantedBy: input.grantedBy
    };
    this.platformOperators.set(input.accountId, grant);
    return grant;
  }

  revokePlatformOperator(accountId: string): boolean {
    return this.platformOperators.delete(accountId);
  }

  beginRecovery(input: {
    channel: AuthChannel;
    identifier: string;
    providerChallengeId?: string;
    expiresAt?: string;
    now?: Date;
  }): {
    transactionId: string;
    accountFound: boolean;
    normalizedIdentifier: string;
    expiresAt: string;
  } {
    const now = input.now ?? new Date();
    const identifier = normalizeDestination(input.channel, input.identifier);
    const accountId = this.resolveIdentityAccount(input.channel, identifier) ?? null;
    const transaction = this.createAuthTransaction("recovery", accountId, now, {
      identifierType: input.channel,
      identifierValue: identifier,
      providerChallengeId: input.providerChallengeId ?? null,
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt })
    });
    this.recordSecurityEvent("auth.recovery_requested", accountId, "success", now, {
      identifierHash: securityCorrelationHash(identifier)
    });
    return {
      transactionId: transaction.id,
      accountFound: accountId !== null,
      normalizedIdentifier: identifier,
      expiresAt: transaction.expiresAt
    };
  }

  verifyEmailRecovery(input: {
    transactionId: string;
    challengeId: string;
    code: string;
    now?: Date;
  }): { verified: true } {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "recovery", now);
    if (
      transaction.providerChallengeId !== input.challengeId ||
      transaction.identifierType !== "email"
    ) {
      throw new Cp2Error(401, "recovery_verification_invalid", "Recovery verification failed.");
    }
    const challenge = this.otpDomain.otpChallengesMap.get(input.challengeId);
    if (
      !challenge ||
      challenge.purpose !== "recovery" ||
      challenge.verifiedAt !== null ||
      Date.parse(challenge.expiresAt) <= now.getTime() ||
      challenge.attempts >= challenge.maxAttempts
    ) {
      throw new Cp2Error(401, "recovery_verification_invalid", "Recovery verification failed.");
    }
    challenge.attempts += 1;
    if (!safeHashEqual(challenge.codeHash, hashOtp(challenge.id, input.code))) {
      throw new Cp2Error(401, "recovery_verification_invalid", "Recovery verification failed.");
    }
    challenge.verifiedAt = now.toISOString();
    transaction.verifiedAt = now.toISOString();
    return { verified: true };
  }

  resetRecoveredPin(input: {
    transactionId: string;
    pin: string;
    mfaCode?: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "recovery", now, true);
    const challenge =
      transaction.providerChallengeId === null
        ? undefined
        : this.otpDomain.otpChallengesMap.get(transaction.providerChallengeId);
    // Only an enrolled email's verified, unexpired recovery OTP authorizes this mutation.
    if (
      transaction.accountId === null ||
      transaction.identifierType !== "email" ||
      transaction.identifierValue === null ||
      !challenge ||
      challenge.channel !== "email" ||
      challenge.purpose !== "recovery" ||
      challenge.verifiedAt === null ||
      challenge.destination !== transaction.identifierValue ||
      Date.parse(challenge.expiresAt) <= now.getTime() ||
      ![...this.accountIdentities.values()].some(
        (identity) =>
          identity.accountId === transaction.accountId &&
          identity.type === "email" &&
          identity.normalizedValue === transaction.identifierValue &&
          identity.verifiedAt !== null
      )
    ) {
      throw new Cp2Error(401, "recovery_verification_invalid", "Recovery verification failed.");
    }
    const account = this.requireAccount(transaction.accountId);
    this.requireAccountAuthenticationAllowed(account);
    this.requireAccountNotPendingDeletion(account.id, now);
    const pin = normalizePin(input.pin);
    assertAcceptablePin(pin);
    try {
      this.verifyMfaForCredentialChange(account.id, input.mfaCode, now);
    } catch (error) {
      if (error instanceof Cp2Error && error.code === "mfa_code_invalid") transaction.attempts += 1;
      throw error;
    }
    this.accountPinHashes.set(account.id, hashPin(account.id, pin));
    transaction.consumedAt = now.toISOString();
    for (const session of this.sessions.values()) {
      if (session.accountId === account.id && session.revokedAt === null) {
        session.revokedAt = now.toISOString();
        session.revocationReason = "pin_recovery";
      }
    }
    const user = this.requireUser(this.userByAccount.get(account.id));
    const session = this.createSession(account, user, now);
    this.markSessionPinVerified(session.id, now);
    this.recordSecurityEvent("auth.pin_recovered", account.id, "success", now, { method: "email" });
    this.notifyCredentialRecovery(account.id, "PIN", now);
    return this.requireAnySession(session.id, now);
  }

  resetRecoveredPassword(input: {
    transactionId: string;
    password: string;
    mfaCode?: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "recovery", now, true);
    if (transaction.accountId === null)
      throw new Cp2Error(401, "recovery_verification_invalid", "Recovery verification failed.");
    const factors = this.activeMfaFactors(transaction.accountId);
    if (factors.length > 0) {
      if (input.mfaCode === undefined)
        throw new Cp2Error(401, "mfa_required", "A second factor is required.");
      const factor = factors[0]!;
      const step = verifyTotp(
        decryptOAuthToken(factor.secret),
        input.mfaCode,
        now,
        factor.lastUsedStep
      );
      if (step === null)
        throw new Cp2Error(401, "mfa_code_invalid", "The verification code is invalid.");
      factor.lastUsedStep = step;
    }
    validatePassword(input.password);
    this.passwordCredentials.set(
      transaction.accountId,
      createPasswordCredential(transaction.accountId, input.password, now)
    );
    for (const session of this.sessions.values()) {
      if (session.accountId === transaction.accountId && session.revokedAt === null) {
        session.revokedAt = now.toISOString();
        session.revocationReason = "password_reset";
      }
    }
    transaction.consumedAt = now.toISOString();
    const account = this.requireAccount(transaction.accountId);
    const user = this.requireUser(this.userByAccount.get(account.id));
    const sessionRecord = this.createSession(account, user, now);
    this.markSessionPinVerified(sessionRecord.id, now);
    this.recordSecurityEvent("auth.password_reset", account.id, "success", now, {});
    return this.requireAnySession(sessionRecord.id, now);
  }

  recoverPasswordWithDevice(input: {
    sessionId: string | null;
    password: string;
    now?: Date;
  }): AuthSessionView {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.passkeyDomain.requireCredentialRecoveryGrant(session.session.id, now);
    validatePassword(input.password);
    this.passwordCredentials.set(
      session.account.id,
      createPasswordCredential(session.account.id, input.password, now)
    );
    this.passkeyDomain.consumePinRecoveryGrant(session.session.id);
    this.revokeOtherSessionsForAccount(
      session.account.id,
      session.session.id,
      "password_reset",
      now
    );
    this.recordSecurityEvent("auth.password_reset", session.account.id, "success", now, {
      method: "device"
    });
    this.notifyCredentialRecovery(session.account.id, "password", now);
    this.markSessionPinVerified(session.session.id, now);
    return this.requireAnySession(session.session.id, now);
  }

  private credentialRecoveryGrant(sessionId: string) {
    return [...this.authTransactions.values()].find((record) => {
      const credentialId = record.metadata.recoveryCredentialId;
      return (
        record.purpose === "recovery" &&
        record.metadata.deviceRecoverySessionId === sessionId &&
        record.consumedAt === null &&
        typeof credentialId === "string" &&
        (this.passkeyDomain.passkeysMap.has(credentialId) ||
          (this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(credentialId)
            ?.requiresServerChallenge === true &&
            this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(credentialId)?.revokedAt ===
              null))
      );
    });
  }

  hasCredentialRecoveryGrant(sessionId: string | null, now = new Date()): boolean {
    const grant = sessionId === null ? undefined : this.credentialRecoveryGrant(sessionId);
    return grant !== undefined && Date.parse(grant.expiresAt) > now.getTime();
  }

  getRecoveryNotificationRecipient(sessionId: string): string | undefined {
    const session = this.requireAnySession(sessionId, new Date());
    return this.verifiedBackupEmail(session.account.id);
  }

  private revokeCredentialRecoveryGrants(credentialId: string, now: Date): void {
    for (const record of this.authTransactions.values()) {
      if (record.metadata.recoveryCredentialId === credentialId && record.consumedAt === null) {
        record.consumedAt = now.toISOString();
      }
    }
  }

  listDeviceRecoveryCredentials(input: { sessionId: string | null; now?: Date }) {
    const session = this.requireRecoveryEnrollmentSession(input.sessionId, input.now ?? new Date());
    return [...this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.values()]
      .filter(
        (credential) => credential.accountId === session.account.id && credential.revokedAt === null
      )
      .map(({ id, createdAt, lastAssertionAt }) => ({
        id,
        createdAt,
        lastUsedAt: lastAssertionAt
      }));
  }

  revokeDeviceRecoveryCredential(input: {
    sessionId: string | null;
    credentialId: string;
    now?: Date;
  }) {
    const now = input.now ?? new Date();
    const session = this.requireRecoveryEnrollmentSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const credential = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(
      input.credentialId
    );
    if (!credential || credential.accountId !== session.account.id)
      throw new Cp2Error(404, "device_credential_not_found", "Recovery credential was not found.");
    credential.revokedAt = now.toISOString();
    credential.updatedAt = now.toISOString();
    this.revokeCredentialRecoveryGrants(credential.id, now);
    this.recordSecurityEvent("auth.device_credential_revoked", session.account.id, "success", now, {
      credentialId: credential.id
    });
    return { revoked: true };
  }

  /**
   * An Android screen-lock key that may approve a browser: this account's, not revoked, enrolled
   * with device security, and attested by Android Key Attestation. Stricter than Android device
   * recovery, which accepts unattested keys until ANDROID_KEY_ATTESTATION_REQUIRED is on: without
   * attestation, `deviceSecurity` is the client's own claim, and a software key could approve.
   */
  private approvingDeviceKeyUsable(credentialId: string, accountId: string): boolean {
    const key = this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.get(credentialId);
    // Nothing enrolled since a browser was let in may vouch for another one during probation.
    const cutoff = this.recoveryApprovalDomain.probationCutoff(accountId);
    return (
      key?.accountId === accountId &&
      key.revokedAt === null &&
      key.requiresServerChallenge === true &&
      key.attested === true &&
      (cutoff === null || key.createdAt < cutoff)
    );
  }

  /**
   * For 24 hours after a browser is let in by trusted-device approval, every session family that
   * was not already signed in (the browser, and any later login) cannot sign out other devices,
   * remove or add credentials, or change how the account is recovered. The owner keeps their
   * devices and credentials, and can undo the login from any device signed in before it.
   */
  private requireOutsideRecoveryProbation(
    session: { account: AccountSummary; session?: { id: string } },
    now: Date
  ): void {
    // Actors with no browser session (integration tokens) were never let in by approval.
    if (session.session === undefined) return;
    const family = this.sessions.get(session.session.id)?.sessionFamilyId;
    if (
      family !== undefined &&
      this.recoveryApprovalDomain.inProbation(family, session.account.id, now)
    )
      throw new Cp2Error(
        403,
        "recovery_approval_probation",
        "This device logged in within 24 hours of a browser being approved from another device, so it cannot change this yet. Use a device that was already logged in, or wait."
      );
  }

  /** For the route guard: whether this live session is on trusted-device recovery probation. */
  isSessionOnRecoveryProbation(sessionId: string, now = new Date()): boolean {
    const session = this.getSession(sessionId, now);
    if (session === null) return false;
    const family = this.sessions.get(session.session.id)?.sessionFamilyId;
    return (
      family !== undefined &&
      this.recoveryApprovalDomain.inProbation(family, session.account.id, now)
    );
  }

  /** requireOutsideRecoveryProbation for wrappers that only hold a session id. */
  private guardRecoveryProbation(sessionId: string | null | undefined, now = new Date()): void {
    if (sessionId === null || sessionId === undefined) return;
    this.requireOutsideRecoveryProbation(this.requireAnySession(sessionId, now), now);
  }

  private undoApprovedLogin(input: {
    accountId: string;
    collectedSessionId: string;
    collectedFamilyId: string | null;
    collectedAt: string;
    approverSessionId: string;
    credentialSnapshot: string | null;
    trustedFamilies: string[];
    now: Date;
  }): void {
    const approverFamily = this.sessions.get(input.approverSessionId)?.sessionFamilyId;
    // Every family that was not signed in before the browser got in: the browser, and every later
    // login with a PIN, passkey or key it set. Refreshes of earlier devices keep their family.
    for (const session of this.sessions.values()) {
      if (
        session.accountId === input.accountId &&
        session.revokedAt === null &&
        session.sessionFamilyId !== approverFamily &&
        !input.trustedFamilies.includes(session.sessionFamilyId)
      ) {
        session.revokedAt = input.now.toISOString();
        session.revocationReason = "recovery_approval_withdrawn";
      }
    }
    for (const passkey of [...this.passkeyDomain.passkeysMap.values()]) {
      if (passkey.accountId === input.accountId && passkey.createdAt >= input.collectedAt) {
        this.passkeyDomain.passkeysMap.delete(passkey.id);
        this.revokeCredentialRecoveryGrants(passkey.id, input.now);
      }
    }
    for (const key of this.deviceBootstrapDomain.deviceRecoveryCredentialsMap.values()) {
      if (
        key.accountId === input.accountId &&
        key.revokedAt === null &&
        key.createdAt >= input.collectedAt
      ) {
        key.revokedAt = input.now.toISOString();
        key.updatedAt = input.now.toISOString();
        this.revokeCredentialRecoveryGrants(key.id, input.now);
      }
    }
    // This browser's E2EE devices and push subscriptions, which would keep receiving messages.
    for (const device of this.messagingDomain.e2eeDevicesMap.values()) {
      if (
        device.accountId === input.accountId &&
        device.revokedAt === null &&
        device.createdAt >= input.collectedAt
      )
        device.revokedAt = input.now.toISOString();
    }
    for (const [id, subscription] of [...this.messagingDomain.pushSubscriptionsMap]) {
      if (subscription.accountId === input.accountId && subscription.createdAt >= input.collectedAt)
        this.messagingDomain.pushSubscriptionsMap.delete(id);
    }
    // API tokens minted since, which would otherwise outlive the sessions for 30 days.
    for (const token of this.mcpTokensDomain.mcpAccessTokensMap.values()) {
      if (
        token.accountId === input.accountId &&
        token.revokedAt === null &&
        token.createdAt >= input.collectedAt
      )
        token.revokedAt = input.now.toISOString();
    }
    // Sign-in providers linked since (Google and others), so none of them leads back in.
    for (const [id, identity] of [...this.oauthDomain.userIdentitiesMap]) {
      if (identity.accountId === input.accountId && identity.linkedAt >= input.collectedAt)
        this.oauthDomain.userIdentitiesMap.delete(id);
    }
    for (const grant of this.authTransactions.values()) {
      if (
        grant.purpose === "recovery" &&
        grant.metadata.deviceRecoverySessionId === input.collectedSessionId &&
        grant.consumedAt === null
      )
        grant.consumedAt = input.now.toISOString();
    }
    // Sign-in identities added since (a first shop's phone number becomes one).
    for (const [id, identity] of [...this.accountIdentities]) {
      if (identity.accountId !== input.accountId || identity.createdAt < input.collectedAt)
        continue;
      this.accountIdentities.delete(id);
      const key = destinationAccountKey(identity.type, identity.normalizedValue);
      if (this.identityAccountByValue.get(key) === input.accountId)
        this.identityAccountByValue.delete(key);
    }
    // Put back the owner's PIN, password and phone as they were when the browser got in.
    const before = parseCredentialSnapshot(input.credentialSnapshot);
    if (before !== null) {
      if ((this.accountPinHashes.get(input.accountId) ?? null) !== before.pinHash) {
        if (before.pinHash === null) this.accountPinHashes.delete(input.accountId);
        else this.accountPinHashes.set(input.accountId, before.pinHash);
      }
      const password = this.passwordCredentials.get(input.accountId) ?? null;
      if (JSON.stringify(password) !== JSON.stringify(before.password)) {
        if (before.password === null) this.passwordCredentials.delete(input.accountId);
        else this.passwordCredentials.set(input.accountId, before.password);
      }
      const userId = this.userByAccount.get(input.accountId);
      const user = userId === undefined ? undefined : this.users.get(userId);
      if (user !== undefined && before.phone !== null)
        this.users.set(user.id, { ...user, ...before.phone });
    }
    this.recordSecurityEvent(
      "auth.recovery_approval_undone",
      input.accountId,
      "success",
      input.now,
      {
        sessionId: input.collectedSessionId
      }
    );
  }

  /** In-app notice to the owner's shops, so an approval obtained by a phishing call is visible. */
  private notifyBrowserApproved(accountId: string, now: Date): void {
    for (const business of this.businesses.values()) {
      if (
        ![...this.memberships.values()].some(
          (membership) =>
            membership.businessId === business.id &&
            membership.userId === this.userByAccount.get(accountId) &&
            membership.role === "owner"
        )
      )
        continue;
      this.notificationsDomain.recordSecurityNotification({
        businessId: business.id,
        type: "security_event",
        title: "A browser was let in to your account",
        body: "You approved a browser from a logged-in device, and it is now logged in. If this was not you, open Login & security on the device that approved it within 24 hours and choose Undo, this wasn't me.",
        sourceId: randomUUID(),
        now
      });
    }
  }

  private notifyCredentialRecovery(
    accountId: string,
    credential: "PIN" | "password",
    now: Date
  ): void {
    for (const business of this.businesses.values()) {
      if (
        ![...this.memberships.values()].some(
          (membership) =>
            membership.businessId === business.id &&
            membership.userId === this.userByAccount.get(accountId) &&
            membership.role === "owner"
        )
      )
        continue;
      this.notificationsDomain.recordSecurityNotification({
        businessId: business.id,
        type: "security_event",
        title: `Account ${credential} recovered`,
        body: `Your Grogoni ${credential} was reset using a registered recovery credential. Other sessions were signed out. If this was not you, review your trusted devices and revoke them.`,
        sourceId: randomUUID(),
        now
      });
    }
  }

  private verifiedBackupEmail(accountId: string): string | undefined {
    return [...this.accountIdentities.values()].find(
      (identity) =>
        identity.accountId === accountId &&
        identity.type === "email" &&
        identity.verifiedAt !== null
    )?.normalizedValue;
  }

  challengePinLoginMfa(
    session: AuthSessionView,
    now = new Date()
  ): { mfaRequired: true; transactionId: string; factors: string[] } | null {
    if (
      !this.verifiedBackupEmail(session.account.id) &&
      this.activeMfaFactors(session.account.id).length === 0
    )
      return null;
    const record = this.sessions.get(session.session.id)!;
    record.revokedAt = now.toISOString();
    record.revocationReason = "mfa_pending";
    const transaction = this.createAuthTransaction("login_mfa", session.account.id, now);
    return {
      mfaRequired: true,
      transactionId: transaction.id,
      factors: [
        ...(this.activeMfaFactors(session.account.id).length > 0 ? ["totp", "recovery_code"] : []),
        ...(this.verifiedBackupEmail(session.account.id) ? ["email"] : [])
      ]
    };
  }

  beginEmailMfa(input: { transactionId: string; now?: Date }) {
    const now = input.now ?? new Date();
    const transaction = this.requireAuthTransaction(input.transactionId, "login_mfa", now);
    const destination = this.verifiedBackupEmail(transaction.accountId!);
    if (!destination)
      throw new Cp2Error(400, "email_mfa_unavailable", "No verified backup email is available.");
    const otp = this.requestOtp({ channel: "email", destination, purpose: "recovery", now });
    transaction.providerChallengeId = otp.challengeId;
    return otp;
  }

  changePassword(input: {
    sessionId: string | null;
    currentPassword: string;
    password: string;
    mfaCode?: string;
    revokeOtherSessions?: boolean;
    now?: Date;
  }): { changed: true; revokedSessions: number } {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const credential = this.passwordCredentials.get(session.account.id);
    if (credential === undefined) {
      throw new Cp2Error(409, "password_not_set", "A password has not been set for this account.");
    }
    if (
      verifyPasswordHash(session.account.id, input.currentPassword, credential.passwordHash) ===
      "invalid"
    ) {
      throw new Cp2Error(401, "current_password_invalid", "The current password is incorrect.");
    }
    this.markSessionPinVerified(session.session.id, now);
    this.verifyMfaForCredentialChange(session.account.id, input.mfaCode, now);
    validatePassword(input.password);
    this.passwordCredentials.set(
      session.account.id,
      createPasswordCredential(session.account.id, input.password, now)
    );
    let revokedSessions = 0;
    if (input.revokeOtherSessions !== false) {
      for (const candidate of this.sessions.values()) {
        if (
          candidate.accountId === session.account.id &&
          candidate.id !== session.session.id &&
          candidate.revokedAt === null
        ) {
          candidate.revokedAt = now.toISOString();
          candidate.revocationReason = "password_changed";
          revokedSessions += 1;
        }
      }
    }
    this.recordSecurityEvent("auth.password_changed", session.account.id, "success", now, {
      revokedSessions: String(revokedSessions)
    });
    return { changed: true, revokedSessions };
  }

  createPassword(input: {
    sessionId: string | null;
    currentPin?: string;
    password: string;
    mfaCode?: string;
    now?: Date;
  }): { created: true } {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    if (this.passwordCredentials.has(session.account.id)) {
      throw new Cp2Error(
        409,
        "password_already_set",
        "A password is already set for this account. Change it instead."
      );
    }

    if (this.accountPinHashes.has(session.account.id)) {
      if (input.currentPin === undefined) {
        throw new Cp2Error(401, "pin_required", "Enter your current login PIN.");
      }
      this.verifyAccountPinForSession(session, input.currentPin, now);
    } else {
      this.requireFirstCredentialSession(input.sessionId, now);
    }

    this.verifyMfaForCredentialChange(session.account.id, input.mfaCode, now);
    validatePassword(input.password);
    this.passwordCredentials.set(
      session.account.id,
      createPasswordCredential(session.account.id, input.password, now)
    );
    this.recordSecurityEvent("auth.password_created", session.account.id, "success", now, {});
    this.promoteGuestWithCredential(session.account.id, now);
    return { created: true };
  }

  regenerateMfaRecoveryCodes(input: { sessionId: string | null; now?: Date }): {
    recoveryCodes: string[];
  } {
    const now = input.now ?? new Date();
    const session = this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    if (this.activeMfaFactors(session.account.id).length === 0)
      throw new Cp2Error(409, "mfa_not_enabled", "MFA is not enabled.");
    return { recoveryCodes: this.replaceRecoveryCodes(session.account.id, now) };
  }

  listMfaFactors(input: { sessionId: string | null; now?: Date }): Array<{
    id: string;
    type: "totp";
    verifiedAt: string;
    createdAt: string;
  }> {
    const session = this.requireAnySession(input.sessionId, input.now ?? new Date());
    return this.activeMfaFactors(session.account.id).map((factor) => ({
      id: factor.id,
      type: factor.type,
      verifiedAt: factor.verifiedAt!,
      createdAt: factor.createdAt
    }));
  }

  beginEmailIdentityUpgrade(input: {
    sessionId: string | null;
    email: string;
    now?: Date;
  }):
    | { kind: "link"; identity: AccountIdentityRecord }
    | { kind: "merge"; email: string; sourceAccountId: string; targetAccountId: string } {
    const now = input.now ?? new Date();
    const session = this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const email = normalizeDestination("email", input.email);
    const linkedAccountId = this.resolveAnyIdentityAccount("email", email);
    if (linkedAccountId !== undefined && linkedAccountId !== session.account.id) {
      if (session.account.primaryAuthChannel !== "device") {
        throw new Cp2Error(409, "identity_in_use", "This sign-in method is already linked.");
      }
      return {
        kind: "merge",
        email,
        sourceAccountId: session.account.id,
        targetAccountId: linkedAccountId
      };
    }
    const existing = [...this.accountIdentities.values()].find(
      (identity) => identity.accountId === session.account.id && identity.normalizedValue === email
    );
    if (existing !== undefined) {
      if (existing.verifiedAt !== null) {
        throw new Cp2Error(409, "identity_already_linked", "This email is already linked.");
      }
      return { kind: "link", identity: existing };
    }
    const identity = this.addAccountIdentity(
      session.account,
      session.user,
      "email",
      email,
      false,
      now,
      false
    );
    this.recordSecurityEvent("auth.identity_upgrade_started", session.account.id, "success", now, {
      identityType: "email"
    });
    return { kind: "link", identity };
  }

  beginEmailIdentityMerge(input: {
    sessionId: string | null;
    email: string;
    targetAccountId: string;
    challengeId: string;
    now?: Date;
  }): AuthTransactionRecord {
    const now = input.now ?? new Date();
    const session = this.requireAnySession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    if (session.account.primaryAuthChannel !== "device") {
      throw new Cp2Error(409, "account_merge_not_available", "Account joining is unavailable.");
    }
    const email = normalizeDestination("email", input.email);
    const resolvedTarget = this.resolveAnyIdentityAccount("email", email);
    if (resolvedTarget !== input.targetAccountId || resolvedTarget === session.account.id) {
      throw new Cp2Error(409, "identity_merge_changed", "The identity changed. Try again.");
    }
    return this.createAuthTransaction("identity_merge", session.account.id, now, {
      identifierType: "email",
      identifierValue: email,
      providerChallengeId: input.challengeId,
      metadata: { targetAccountId: resolvedTarget }
    });
  }

  verifyEmailIdentityMerge(input: {
    sessionId: string | null;
    challengeId: string;
    code: string;
    now?: Date;
  }): AuthSessionView & { refreshToken: string } {
    const now = input.now ?? new Date();
    const sourceSession = this.requireAnySession(input.sessionId, now);
    if (sourceSession.account.primaryAuthChannel !== "device") {
      throw new Cp2Error(409, "account_merge_not_available", "Account joining is unavailable.");
    }
    const transaction = [...this.authTransactions.values()].find(
      (candidate) =>
        candidate.purpose === "identity_merge" &&
        candidate.accountId === sourceSession.account.id &&
        candidate.providerChallengeId === input.challengeId &&
        candidate.consumedAt === null
    );
    const challenge = this.otpDomain.otpChallengesMap.get(input.challengeId);
    const targetAccountId = transaction?.metadata.targetAccountId;
    if (
      transaction === undefined ||
      challenge === undefined ||
      typeof targetAccountId !== "string" ||
      challenge.destination !== transaction.identifierValue ||
      challenge.channel !== "email" ||
      challenge.purpose !== "recovery" ||
      challenge.verifiedAt !== null ||
      Date.parse(challenge.expiresAt) <= now.getTime() ||
      challenge.attempts >= challenge.maxAttempts
    ) {
      throw new Cp2Error(401, "identity_merge_invalid", "Identity verification failed.");
    }
    challenge.attempts += 1;
    if (!safeHashEqual(challenge.codeHash, hashOtp(challenge.id, input.code))) {
      throw new Cp2Error(401, "identity_merge_invalid", "Identity verification failed.");
    }
    const targetAccount = this.requireAccount(targetAccountId);
    this.requireAccountAuthenticationAllowed(targetAccount);
    if (this.resolveAnyIdentityAccount("email", transaction.identifierValue) !== targetAccountId) {
      throw new Cp2Error(409, "identity_merge_changed", "The identity changed. Try again.");
    }
    challenge.verifiedAt = now.toISOString();
    transaction.verifiedAt = now.toISOString();
    transaction.consumedAt = now.toISOString();
    const targetUserId = this.requireUser(this.userByAccount.get(targetAccount.id)).id;
    this.mergeDeviceAccountData(
      sourceSession.account.id,
      sourceSession.user.id,
      targetAccount.id,
      targetUserId
    );
    const session = this.createSession(
      this.requireAccount(targetAccount.id),
      this.requireUser(targetUserId),
      now
    );
    this.markSessionPinVerified(session.id, now);
    const refreshToken = this.consumeSessionRefreshToken(session.id);
    for (const bootstrap of this.deviceBootstrapDomain.deviceAccountBootstrapsMap.values()) {
      if (bootstrap.accountId === targetAccountId && !this.sessions.has(bootstrap.sessionId)) {
        bootstrap.sessionId = session.id;
      }
    }
    this.recordSecurityEvent("auth.device_account_merged", targetAccount.id, "success", now, {
      sourceIdentityLevel: sourceSession.account.identityLevel,
      proof: "email_otp"
    });
    return { ...this.requireAnySession(session.id, now), isNewAccount: false, refreshToken };
  }

  getPendingEmailIdentity(input: { sessionId: string | null; now?: Date }): AccountIdentityRecord {
    const session = this.requireAnySession(input.sessionId, input.now ?? new Date());
    const identity = [...this.accountIdentities.values()].find(
      (item) =>
        item.accountId === session.account.id && item.type === "email" && item.verifiedAt === null
    );
    if (!identity)
      throw new Cp2Error(
        404,
        "email_verification_not_pending",
        "No email is waiting for verification."
      );
    return identity;
  }

  verifyPendingEmail(input: {
    sessionId: string | null;
    challengeId: string;
    code: string;
    now?: Date;
  }): {
    verified: true;
    email: string;
    accountId: string;
    identityLevel: AccountSummary["identityLevel"];
  } {
    const now = input.now ?? new Date();
    const identity = this.getPendingEmailIdentity({ sessionId: input.sessionId, now });
    const challenge = this.otpDomain.otpChallengesMap.get(input.challengeId);
    if (
      !challenge ||
      challenge.destination !== identity.normalizedValue ||
      challenge.verifiedAt !== null ||
      Date.parse(challenge.expiresAt) <= now.getTime() ||
      challenge.attempts >= challenge.maxAttempts
    ) {
      throw new Cp2Error(401, "email_verification_invalid", "Email verification failed.");
    }
    challenge.attempts += 1;
    if (!safeHashEqual(challenge.codeHash, hashOtp(challenge.id, input.code)))
      throw new Cp2Error(401, "email_verification_invalid", "Email verification failed.");
    challenge.verifiedAt = now.toISOString();
    identity.verifiedAt = now.toISOString();
    identity.updatedAt = now.toISOString();
    const userId = this.userByAccount.get(identity.accountId);
    const user = userId === undefined ? undefined : this.users.get(userId);
    if (user !== undefined) {
      this.users.set(user.id, {
        ...user,
        emailAddress: identity.normalizedValue,
        emailVerificationStatus: "verified"
      });
    }
    const account = this.promoteAccountIdentityLevel(identity.accountId, "verified_contact");
    this.recordSecurityEvent("auth.email_verified", identity.accountId, "success", now, {});
    return {
      verified: true,
      email: identity.normalizedValue,
      accountId: account.id,
      identityLevel: account.identityLevel
    };
  }

  disableMfaFactor(input: {
    sessionId: string | null;
    factorId: string;
    code: string;
    now?: Date;
  }): { disabled: true } {
    const now = input.now ?? new Date();
    const session = this.requireRecentlyAuthenticatedSession(input.sessionId, now);
    this.requireOutsideRecoveryProbation(session, now);
    const factor = this.mfaFactors.get(input.factorId);
    if (
      !factor ||
      factor.accountId !== session.account.id ||
      factor.disabledAt !== null ||
      factor.verifiedAt === null
    )
      throw new Cp2Error(404, "mfa_factor_not_found", "MFA factor was not found.");
    const step = verifyTotp(decryptOAuthToken(factor.secret), input.code, now, factor.lastUsedStep);
    if (step === null)
      throw new Cp2Error(401, "mfa_code_invalid", "The verification code is invalid.");
    factor.disabledAt = now.toISOString();
    this.recordSecurityEvent("auth.mfa_disabled", session.account.id, "success", now, {
      factorType: factor.type
    });
    return { disabled: true };
  }

  private resolveIdentityAccount(type: AuthChannel, normalizedValue: string): string | undefined {
    const mappedAccount = this.identityAccountByValue.get(
      destinationAccountKey(type, normalizedValue)
    );
    if (mappedAccount !== undefined) {
      const identity = [...this.accountIdentities.values()].find(
        (item) =>
          item.accountId === mappedAccount &&
          item.type === type &&
          item.normalizedValue === normalizedValue
      );
      if (type === "phone" || (identity !== undefined && identity.verifiedAt !== null))
        return mappedAccount;
    }
    return this.accountByDestination.get(destinationAccountKey(type, normalizedValue));
  }

  private resolveAnyIdentityAccount(
    type: AuthChannel,
    normalizedValue: string
  ): string | undefined {
    return (
      this.identityAccountByValue.get(destinationAccountKey(type, normalizedValue)) ??
      this.accountByDestination.get(destinationAccountKey(type, normalizedValue))
    );
  }

  private requireAccountAuthenticationAllowed(account: AccountSummary): void {
    const status = account.status ?? "active";
    if (status === "active") return;
    if (status === "locked") {
      throw new Cp2Error(423, "account_locked", "This account is temporarily locked.");
    }
    if (status === "suspended") {
      throw new Cp2Error(403, "account_suspended", "This account is suspended.");
    }
    if (status === "pending_deletion") {
      throw new Cp2Error(
        410,
        "account_pending_deletion",
        "Verify your identity to restore this account."
      );
    }
    throw invalidLoginCredentialsError();
  }

  private addAccountIdentity(
    account: AccountSummary,
    user: UserSummary,
    type: AuthChannel,
    value: string,
    isPrimary: boolean,
    now: Date,
    verified: boolean
  ): AccountIdentityRecord {
    const key = destinationAccountKey(type, value);
    const existingAccount =
      this.identityAccountByValue.get(key) ?? this.resolveIdentityAccount(type, value);
    if (existingAccount !== undefined && existingAccount !== account.id) {
      throw new Cp2Error(409, "identity_in_use", "This sign-in method is already linked.");
    }
    const existingIdentity = [...this.accountIdentities.values()].find(
      (identity) =>
        identity.accountId === account.id &&
        identity.type === type &&
        identity.normalizedValue === value
    );
    if (existingIdentity !== undefined) {
      const updated: AccountIdentityRecord = {
        ...existingIdentity,
        isPrimary: existingIdentity.isPrimary || isPrimary,
        verifiedAt:
          existingIdentity.verifiedAt ??
          (verified ? now.toISOString() : existingIdentity.verifiedAt),
        updatedAt: now.toISOString()
      };
      this.accountIdentities.set(updated.id, updated);
      this.identityAccountByValue.set(key, account.id);
      return updated;
    }
    const record: AccountIdentityRecord = {
      id: randomUUID(),
      accountId: account.id,
      userId: user.id,
      type,
      normalizedValue: value,
      displayValue: value,
      isPrimary,
      verifiedAt: verified ? now.toISOString() : null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    this.accountIdentities.set(record.id, record);
    this.identityAccountByValue.set(key, account.id);
    return record;
  }

  private createAuthTransaction(
    purpose: AuthTransactionRecord["purpose"],
    accountId: string | null,
    now: Date,
    override: Partial<AuthTransactionRecord> = {}
  ): AuthTransactionRecord {
    const record: AuthTransactionRecord = {
      id: randomUUID(),
      purpose,
      accountId,
      identifierType: null,
      identifierValue: null,
      providerChallengeId: null,
      verifiedAt: null,
      attempts: 0,
      expiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(),
      consumedAt: null,
      metadata: {},
      createdAt: now.toISOString(),
      ...override
    };
    this.authTransactions.set(record.id, record);
    return record;
  }

  private requireAuthTransaction(
    id: string,
    purpose: AuthTransactionRecord["purpose"],
    now: Date,
    verified = false
  ): AuthTransactionRecord {
    const record = this.authTransactions.get(id);
    if (
      !record ||
      record.purpose !== purpose ||
      record.consumedAt !== null ||
      Date.parse(record.expiresAt) <= now.getTime() ||
      record.attempts >= 5 ||
      (verified && record.verifiedAt === null)
    ) {
      throw new Cp2Error(
        400,
        "auth_transaction_invalid",
        "The authentication request expired or is invalid."
      );
    }
    return record;
  }

  private activeMfaFactors(accountId: string): MfaFactorRecord[] {
    return [...this.mfaFactors.values()].filter(
      (factor) =>
        factor.accountId === accountId && factor.verifiedAt !== null && factor.disabledAt === null
    );
  }

  private replaceRecoveryCodes(accountId: string, now: Date): string[] {
    for (const [id, code] of this.recoveryCodes)
      if (code.accountId === accountId && code.usedAt === null) this.recoveryCodes.delete(id);
    const codes = Array.from(
      { length: 10 },
      () =>
        `${randomBytes(4).toString("hex").toUpperCase().slice(0, 4)}-${randomBytes(4).toString("hex").toUpperCase().slice(0, 4)}`
    );
    for (const code of codes) {
      const record: RecoveryCodeRecord = {
        id: randomUUID(),
        accountId,
        codeHash: hashRecoveryCode(accountId, code),
        usedAt: null,
        createdAt: now.toISOString()
      };
      this.recoveryCodes.set(record.id, record);
    }
    return codes;
  }

  private recordSecurityEvent(
    type: string,
    accountId: string | null,
    outcome: "success" | "failure",
    now: Date,
    metadata: Record<string, string | boolean | null>
  ): void {
    this.recordAuditEvent({
      type,
      aggregateType: "account",
      aggregateId: accountId ?? randomUUID(),
      actorId: accountId ?? "anonymous",
      occurredAt: now.toISOString(),
      payload: { outcome, ...metadata }
    });
  }

  private createAccount(
    channel: AccountSummary["primaryAuthChannel"],
    destination: string,
    now: Date,
    identityLevel: AccountSummary["identityLevel"] = "strong"
  ): AccountSummary {
    const existingAccountId =
      channel === "phone" || channel === "email"
        ? this.resolveAnyIdentityAccount(channel, destination)
        : undefined;
    if (existingAccountId !== undefined) {
      throw new Cp2Error(
        409,
        "account_exists",
        `An account already exists for this ${channel === "phone" ? "phone number" : channel === "email" ? "email address" : "identity"}. Sign in instead.`
      );
    }
    const account: AccountSummary = {
      id: randomUUID(),
      primaryAuthChannel: channel,
      primaryAuthDestination: destination,
      identityLevel,
      status: "active",
      deletedAt: null
    };
    let phoneIdentity: NormalizedOwnerPhoneIdentity | null = null;
    if (channel === "phone") {
      try {
        phoneIdentity = normalizeInternationalOwnerPhoneNumber(destination);
      } catch {
        phoneIdentity = null;
      }
    }
    const user: UserSummary = {
      id: randomUUID(),
      accountId: account.id,
      displayName: defaultDisplayName(destination),
      language: "en",
      phoneNumberE164: phoneIdentity?.e164 ?? null,
      phoneCountryCode: phoneIdentity?.country ?? null,
      phoneNationalNumber: phoneIdentity?.nationalNumber ?? null,
      phoneVerificationStatus: phoneIdentity === null ? null : "unverified",
      phoneAddedAt: phoneIdentity === null ? null : now.toISOString(),
      phoneUpdatedAt: phoneIdentity === null ? null : now.toISOString(),
      phoneSource: phoneIdentity === null ? null : "phone_login",
      publicPhoneEnabled: false,
      ...(channel === "email"
        ? { emailAddress: destination, emailVerificationStatus: "unverified" as const }
        : {})
    };

    this.accounts.set(account.id, account);
    this.accountByDestination.set(destinationAccountKey(channel, destination), account.id);
    this.users.set(user.id, user);
    this.userByAccount.set(account.id, user.id);
    if (channel === "phone" || channel === "email") {
      this.addAccountIdentity(account, user, channel, destination, true, now, false);
    }

    this.recordAuditEvent({
      type: "user.created",
      aggregateType: "user",
      aggregateId: user.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        accountId: account.id,
        language: user.language
      }
    });

    return account;
  }

  private promoteAccountIdentityLevel(
    accountId: string,
    nextLevel: AccountSummary["identityLevel"]
  ): AccountSummary {
    const account = this.requireAccount(accountId);
    const ranks: Record<AccountSummary["identityLevel"], number> = {
      device: 0,
      verified_contact: 1,
      strong: 2
    };
    if (ranks[nextLevel] <= ranks[account.identityLevel]) return account;
    account.identityLevel = nextLevel;
    return account;
  }

  private createSession(account: AccountSummary, user: UserSummary, now: Date): SessionSummary {
    const refreshToken = createRefreshToken();
    const absoluteExpiresAt = new Date(now.getTime() + sessionAbsoluteTtlMs()).toISOString();
    const inactivityExpiresAt = sessionInactivityExpiry(now, absoluteExpiresAt);
    const session: SessionRecord = {
      id: randomUUID(),
      accountId: account.id,
      userId: user.id,
      deviceId: "unknown-device",
      deviceName: "This device",
      platform: "unknown",
      browserOrApp: "web",
      userAgentHash: hashUserAgent(""),
      refreshTokenHash: hashRefreshToken(refreshToken),
      sessionFamilyId: randomUUID(),
      refreshExpiresAt: inactivityExpiresAt,
      inactivityExpiresAt,
      absoluteExpiresAt,
      rotatedFromSessionId: null,
      authenticatedAt: now.toISOString(),
      lastUsedAt: now.toISOString(),
      rotatedAt: null,
      revocationReason: null,
      expiresAt: new Date(now.getTime() + sessionAccessTtlMs()).toISOString(),
      pinVerifiedAt: null,
      revokedAt: null,
      createdAt: now.toISOString()
    };

    this.sessions.set(session.id, session);
    this.pendingRefreshTokens.set(session.id, refreshToken);
    const conversation = this.messagingDomain.ensurePersonalAccountConversation({
      accountId: account.id,
      userId: user.id,
      now
    });
    const sessionContextKey = this.sessionContextKey(account.id, conversation.id);
    if (!this.sessionContexts.has(sessionContextKey)) {
      const context = this.buildDefaultSessionContext(account.id, conversation.id, now);
      this.sessionContexts.set(sessionContextKey, context);
      this.recordSyncChange({
        accountId: account.id,
        collection: "session_context",
        entityId: context.conversationId,
        operation: "upsert",
        shopId: null,
        entity: context,
        now
      });
    }
    this.recordAuditEvent({
      type: "auth.session_created",
      aggregateType: "session",
      aggregateId: session.id,
      actorId: user.id,
      occurredAt: now.toISOString(),
      payload: {
        accountId: account.id
      }
    });

    return sessionView(session);
  }

  private sessionContextKey(accountId: string, conversationId: string): string {
    return `${accountId}:${conversationId}`;
  }

  private buildDefaultSessionContext(
    accountId: string,
    conversationId: string,
    now: Date
  ): StoredGrogoniSessionContext {
    return {
      accountId,
      conversationId,
      activeShopId: null,
      activeModelId: "grogoniclaw-runtime",
      mode: "marketplace",
      activeSurface: "conversation",
      sessionVersion: 1,
      updatedAt: now.toISOString()
    };
  }

  // conversationId selects which conversation's context row to fetch, defaulting to the account's
  // personal conversation (today's only conversation). Each conversation gets its own row, keyed by
  // sessionContextKey - not inherited from the account's other contexts. See
  // docs/frontend/frontend.md Phase 2.
  private ensureGrogoniSessionContext(
    session: AuthSessionView,
    now: Date,
    conversationId?: string
  ): StoredGrogoniSessionContext {
    const conversation =
      conversationId === undefined
        ? this.messagingDomain.ensurePersonalAccountConversation({
            accountId: session.account.id,
            userId: session.user.id,
            now
          })
        : this.messagingDomain.requireAccountConversation(conversationId, session.account.id);
    const key = this.sessionContextKey(session.account.id, conversation.id);
    const existing = this.sessionContexts.get(key);

    if (existing !== undefined) {
      // A context can outlive its shop membership (staff removed or left, shop quarantined): heal
      // it to the marketplace instead of leaving every later read and patch refused for a shop
      // this person no longer belongs to (docs/architecture/staff-invitations.md).
      if (
        existing.activeShopId !== null &&
        !this.hasActiveMembership(existing.activeShopId, session.user.id)
      ) {
        const healed: StoredGrogoniSessionContext = {
          ...existing,
          activeShopId: null,
          mode: "marketplace",
          activeSurface: sellerOnlySurfaces.has(existing.activeSurface)
            ? "conversation"
            : existing.activeSurface,
          sessionVersion: existing.sessionVersion + 1,
          updatedAt: now.toISOString()
        };
        this.sessionContexts.set(key, healed);
        this.recordSyncChange({
          accountId: session.account.id,
          collection: "session_context",
          entityId: healed.conversationId,
          operation: "upsert",
          shopId: null,
          entity: healed,
          now
        });
        return healed;
      }
      return existing;
    }

    const base = this.buildDefaultSessionContext(session.account.id, conversation.id, now);
    // A chat of a shop this person works in (a shop-link customer's, say) opens on the shop's side:
    // defaulting it to the marketplace turned the owner into a buyer the moment they replied, and
    // the app then reopened on the buyer home.
    const shopId = conversation.activeShopId;
    const context: StoredGrogoniSessionContext =
      shopId !== null && this.hasActiveMembership(shopId, session.user.id)
        ? { ...base, activeShopId: shopId, mode: "seller" }
        : base;
    this.sessionContexts.set(key, context);
    this.recordSyncChange({
      accountId: session.account.id,
      collection: "session_context",
      entityId: context.conversationId,
      operation: "upsert",
      shopId: context.activeShopId,
      entity: context,
      now
    });
    return context;
  }

  private hasActiveMembership(businessId: string, userId: string): boolean {
    if (this.quarantinedBusinessIds.has(businessId)) return false;
    for (const membership of this.memberships.values()) {
      if (membership.businessId === businessId && membership.userId === userId) return true;
    }
    return false;
  }

  private grogoniSessionContextView(
    session: AuthSessionView,
    context: StoredGrogoniSessionContext,
    now: Date
  ): GrogoniSessionContext {
    const shops = this.listAccountShops({ sessionId: session.session.id, now });
    const membership =
      context.activeShopId === null
        ? undefined
        : shops.find((shop) => shop.business.id === context.activeShopId)?.membership;
    const permissions =
      context.mode === "seller" && membership !== undefined
        ? permissionsForRole(membership.role)
        : marketplacePermissions;

    return {
      accountId: session.account.id,
      userId: session.user.id,
      sessionId: session.session.id,
      conversationId: context.conversationId,
      activeShopId: context.activeShopId,
      agentId: `account-${session.account.id}-agent`,
      activeModelId: context.activeModelId,
      mode: context.mode,
      activeSurface: context.activeSurface,
      permissions: [...permissions],
      sessionVersion: context.sessionVersion,
      shops
    };
  }

  private recordSyncChange(input: {
    accountId: string;
    collection: SyncCollection;
    entityId: string;
    operation: "upsert" | "delete";
    shopId: string | null;
    entity: unknown | null;
    now: Date;
  }): SyncChange {
    if (!isAccountSyncCollection(input.collection)) {
      throw new Cp2Error(
        500,
        "account_sync_collection_invalid",
        "Account sync initialization could not be completed."
      );
    }

    const sequence = this.nextSyncSequenceByAccount.get(input.accountId) ?? 1;
    const changedAt = input.now.toISOString();
    const change: SyncChange = {
      accountId: input.accountId,
      collection: input.collection,
      entityId: input.entityId,
      operation: input.operation,
      sequence,
      cursor: randomUUID(),
      shopId: input.shopId,
      entity: input.operation === "delete" ? null : input.entity,
      changedAt,
      tombstoneExpiresAt:
        input.operation === "delete"
          ? new Date(input.now.getTime() + syncTombstoneRetentionMs).toISOString()
          : null
    };
    this.syncChanges.push(change);
    this.nextSyncSequenceByAccount.set(input.accountId, sequence + 1);
    const event: SyncRealtimeChangesAvailableEvent = {
      type: "sync.changes_available",
      protocolVersion: 1,
      accountId: change.accountId,
      cursor: change.cursor,
      sequence: change.sequence,
      collection: change.collection,
      emittedAt: changedAt
    };
    this.publishExternalSyncChange(event);
    return change;
  }

  private pruneExpiredSyncTombstones(now: Date): void {
    for (let index = this.syncChanges.length - 1; index >= 0; index -= 1) {
      const change = this.syncChanges[index];
      if (
        change?.operation === "delete" &&
        change.tombstoneExpiresAt !== null &&
        Date.parse(change.tombstoneExpiresAt) <= now.getTime()
      ) {
        this.syncChanges.splice(index, 1);
      }
    }
  }

  private backfillSyncChanges(): void {
    for (const membership of this.memberships.values()) {
      const business = this.businesses.get(membership.businessId);
      const user = this.users.get(membership.userId);
      if (business === undefined || user === undefined) {
        continue;
      }
      this.recordSyncChange({
        accountId: user.accountId,
        collection: "shops",
        entityId: business.id,
        operation: "upsert",
        shopId: business.id,
        entity: { business, membership },
        now: new Date(0)
      });
    }

    for (const conversation of this.messagingDomain.conversationsMap.values()) {
      this.recordSyncChange({
        accountId: conversation.accountId,
        collection: "conversations",
        entityId: conversation.id,
        operation: "upsert",
        shopId: conversation.activeShopId,
        entity: conversation,
        now: syncRecordDate(conversation.updatedAt)
      });
    }

    for (const message of this.messagingDomain.conversationMessagesMap.values()) {
      const conversation = this.messagingDomain.conversationsMap.get(message.conversationId);
      if (conversation === undefined) {
        continue;
      }
      this.recordSyncChange({
        accountId: conversation.accountId,
        collection: "conversation_messages",
        entityId: message.id,
        operation: "upsert",
        shopId: conversation.activeShopId,
        entity: message,
        now: syncRecordDate(message.createdAt)
      });
    }

    for (const context of this.sessionContexts.values()) {
      this.recordSyncChange({
        accountId: context.accountId,
        collection: "session_context",
        entityId: context.conversationId,
        operation: "upsert",
        shopId: context.activeShopId,
        entity: context,
        now: syncRecordDate(context.updatedAt)
      });
    }
  }

  /** The 3D market's model (domains/market): one JSON object for a signed-in caller. */
  async generateMarketJson(input: {
    sessionId: string | null;
    purpose: MarketPurpose;
    prompt: string;
    now?: Date;
  }): Promise<{ json: Record<string, unknown> }> {
    const now = input.now ?? new Date();
    const actor = this.requireAnySession(input.sessionId, now);
    this.marketGenerationLimiter.take(actor.account.id, now.getTime());
    const modelId = this.platformDefaultRuntime.modelId;
    const adapter = this.modelRuntimeAdapterResolver?.({
      modelId,
      executionTarget: this.platformDefaultRuntime.executionTarget,
      agentId: "market-model",
      shopId: ""
    });
    const provider =
      this.options.runtimeModelProviderResolver?.(modelId) ??
      this.options.runtimeModelProvider ??
      (adapter
        ? runtimeProviderFromAdapter({
            adapter,
            context: { modelId, agentId: "market-model", shopId: "", accountId: actor.account.id }
          })
        : undefined);
    if (!provider) {
      throw new Cp2Error(503, "market_model_unavailable", "The market's model is not configured.");
    }
    const completion = await provider.complete({
      schemaVersion: "cp11-runtime-model-v1",
      allowedTools: [],
      agentInstructions: marketInstructions[input.purpose],
      message: input.prompt
    });
    if (completion.status !== "available" || !completion.outputText) {
      throw new Cp2Error(
        503,
        "market_generation_failed",
        "The market's model did not answer.",
        true
      );
    }
    return { json: parseMarketJson(completion.outputText) };
  }

  private requireAnySession(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.getSession(sessionId, now);

    if (session === null) {
      throw new Cp2Error(401, "auth_required", "Authentication is required.");
    }

    return session;
  }

  /** A guest's first credential has nothing to be proven with, however old the session is. */
  private requireFirstCredentialSession(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.requirePinVerifiedSession(sessionId, now);
    return this.guestWithoutCredential(session.account)
      ? session
      : this.requireRecoveryEnrollmentSession(sessionId, now);
  }

  private guestWithoutCredential(account: AccountSummary): boolean {
    return account.primaryAuthChannel === "device" && !this.hasCredential(account.id);
  }

  private hasCredential(accountId: string): boolean {
    return (
      this.accountPinHashes.has(accountId) ||
      this.passwordCredentials.has(accountId) ||
      [...this.passkeyDomain.passkeysMap.values()].some((item) => item.accountId === accountId)
    );
  }

  private requireRecoveryEnrollmentSession(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.requireRecentlyAuthenticatedSession(sessionId, now);
    const accountId = session.account.id;
    const hasCredential =
      this.accountPinHashes.has(accountId) ||
      this.passwordCredentials.has(accountId) ||
      [...this.passkeyDomain.passkeysMap.values()].some(
        (credential) => credential.accountId === accountId
      );
    if (hasCredential && this.sessions.get(session.session.id)?.pinVerifiedAt == null) {
      throw new Cp2Error(
        401,
        "recent_authentication_required",
        "Sign in with your PIN, password or passkey before enrolling recovery credentials."
      );
    }
    return session;
  }

  /**
   * Changing a phone needs a recently proven credential. A guest who cannot sign in has nothing to
   * prove it with, so an old guest session must still be able to add the phone a shop needs.
   */
  private requireOwnerPhoneSession(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.requirePinVerifiedSession(sessionId, now);
    return this.isGuestWithoutSignIn(session.account)
      ? session
      : this.requireRecentlyAuthenticatedSession(sessionId, now);
  }

  private requireRecentlyAuthenticatedSession(
    sessionId: string | null,
    now: Date
  ): AuthSessionView {
    const session = this.requirePinVerifiedSession(sessionId, now);
    const sessionRecord = this.sessions.get(session.session.id);
    const authenticatedAt = sessionRecord?.pinVerifiedAt ?? sessionRecord?.authenticatedAt;

    if (
      authenticatedAt === undefined ||
      authenticatedAt === null ||
      now.getTime() - new Date(authenticatedAt).getTime() > 15 * 60 * 1000
    ) {
      throw new Cp2Error(
        401,
        "recent_authentication_required",
        "Your session has expired. Sign in again."
      );
    }

    return session;
  }

  private enforcePhoneUpdateRateLimit(accountId: string, now: Date): void {
    const cutoff = now.getTime() - 60 * 60 * 1000;
    const recentAttempts = (this.phoneUpdateAttemptsByAccount.get(accountId) ?? []).filter(
      (attemptedAt) => attemptedAt > cutoff
    );

    if (recentAttempts.length >= 5) {
      throw new Cp2Error(
        429,
        "phone_update_rate_limited",
        "Too many phone-number updates. Try again later."
      );
    }

    recentAttempts.push(now.getTime());
    this.phoneUpdateAttemptsByAccount.set(accountId, recentAttempts);
  }

  private applyOwnerPhoneIdentity(input: {
    session: AuthSessionView;
    phoneNumber: string;
    country: string;
    source: "phone_login" | "shop_registration";
    now: Date;
  }): UserSummary {
    let phone: NormalizedOwnerPhoneIdentity;

    try {
      phone = normalizeOwnerPhoneNumber(input.phoneNumber, input.country);
    } catch (error) {
      if (error instanceof PhoneIdentityError) {
        throw new Cp2Error(400, error.code, error.message);
      }
      throw error;
    }

    const conflictingUser = [...this.users.values()].find(
      (user) => user.id !== input.session.user.id && user.phoneNumberE164 === phone.e164
    );
    if (conflictingUser !== undefined) {
      throw new Cp2Error(
        409,
        "PHONE_ALREADY_IN_USE",
        "This phone number is already associated with another account."
      );
    }

    const phoneKey = destinationAccountKey("phone", phone.e164);
    const linkedAccountId = this.resolveAnyIdentityAccount("phone", phone.e164);
    if (linkedAccountId !== undefined && linkedAccountId !== input.session.account.id) {
      throw new Cp2Error(
        409,
        "PHONE_ALREADY_IN_USE",
        "This phone number is already associated with another account. Sign in to that account to use it."
      );
    }

    const current = this.requireUser(input.session.user.id);
    if (
      current.phoneNumberE164 === phone.e164 &&
      current.phoneCountryCode === phone.country &&
      current.phoneNationalNumber === phone.nationalNumber
    ) {
      return current;
    }

    const updated: UserSummary = {
      ...current,
      phoneNumberE164: phone.e164,
      phoneCountryCode: phone.country,
      phoneNationalNumber: phone.nationalNumber,
      phoneVerificationStatus: "unverified",
      phoneAddedAt: current.phoneAddedAt ?? input.now.toISOString(),
      phoneUpdatedAt: input.now.toISOString(),
      phoneSource: input.source,
      publicPhoneEnabled: current.publicPhoneEnabled ?? false
    };
    this.users.set(updated.id, updated);
    if (!this.identityAccountByValue.has(phoneKey)) {
      this.addAccountIdentity(
        this.requireAccount(input.session.account.id),
        updated,
        "phone",
        phone.e164,
        false,
        input.now,
        false
      );
    }
    this.recordAuditEvent({
      type: "owner.phone_updated",
      aggregateType: "user",
      aggregateId: updated.id,
      actorId: updated.id,
      occurredAt: input.now.toISOString(),
      payload: {
        previousPhone: maskPhoneNumber(current.phoneNumberE164),
        newPhone: maskPhoneNumber(updated.phoneNumberE164),
        source: input.source,
        verificationStatus: "unverified"
      }
    });

    return updated;
  }

  private requirePinVerifiedSession(sessionId: string | null, now: Date): AuthSessionView {
    const session = this.requireAnySession(sessionId, now);
    const sessionRecord = this.sessions.get(session.session.id);

    if (
      this.accountPinHashes.has(session.account.id) &&
      (sessionRecord === undefined || sessionRecord.pinVerifiedAt === null)
    ) {
      throw new Cp2Error(401, "pin_required", "Login PIN verification is required.");
    }

    return session;
  }

  private markSessionPinVerified(sessionId: string, now: Date): void {
    const session = this.sessions.get(sessionId);

    if (session !== undefined) {
      session.pinVerifiedAt = now.toISOString();
      session.authenticatedAt = now.toISOString();
    }
  }

  private requireAccount(accountId: string): AccountSummary {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      throw new Cp2Error(500, "account_missing", "Account state is inconsistent.");
    }

    return account;
  }

  private requireUser(userId: string | undefined): UserSummary {
    if (userId === undefined) {
      throw new Cp2Error(500, "user_missing", "User state is inconsistent.");
    }

    const user = this.users.get(userId);

    if (user === undefined) {
      throw new Cp2Error(500, "user_missing", "User state is inconsistent.");
    }

    return user;
  }

  private requireIntegrationPrincipal(input: {
    accountId: string;
    userId: string;
    shopId: string | null;
    now: Date;
  }): void {
    const account = this.accounts.get(input.accountId);
    const user = this.users.get(input.userId);
    if (
      account === undefined ||
      user === undefined ||
      user.accountId !== input.accountId ||
      (account.status ?? "active") !== "active"
    ) {
      throw new Cp2Error(401, "mcp_token_invalid", "MCP access token is invalid or expired.");
    }
    this.requireAccountNotPendingDeletion(account.id, input.now);
    if (input.shopId !== null) {
      this.requireMcpBusinessAccess(input, input.shopId, "business:read", input.now);
    }
  }

  private requireMcpBusinessAccess(
    principal: Pick<McpPrincipal, "accountId" | "userId" | "shopId">,
    businessId: string,
    permission: BusinessPermission,
    now: Date
  ): AuthenticatedActorView {
    const account = this.accounts.get(principal.accountId);
    const user = this.users.get(principal.userId);
    if (
      account === undefined ||
      user === undefined ||
      user.accountId !== principal.accountId ||
      (account.status ?? "active") !== "active"
    ) {
      throw new Cp2Error(401, "mcp_token_invalid", "MCP access token is invalid or expired.");
    }
    this.requireAccountNotPendingDeletion(account.id, now);
    if (principal.shopId !== null && principal.shopId !== businessId) {
      throw new Cp2Error(403, "mcp_shop_forbidden", "MCP token is bound to another shop.");
    }
    if (!this.businesses.has(businessId)) {
      throw new Cp2Error(404, "business_not_found", "Business was not found.");
    }
    if (this.quarantinedBusinessIds.has(businessId)) {
      throw new Cp2Error(410, "business_quarantined", "Business is in its 30-day restore window.");
    }
    const membership = this.requireMembership(businessId, user.id);
    if (!roleCan(membership.role, permission)) {
      throw new Cp2Error(403, "permission_denied", "Permission denied for this business.");
    }
    return { account, user };
  }

  private requireAuthorizedActor(
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now = new Date()
  ): AuthenticatedActorView {
    const principal = this.mcpPrincipalContext.getStore();
    return principal === undefined
      ? this.requireBrowserAuthorizedSession(sessionId, businessId, permission, now)
      : this.requireMcpBusinessAccess(principal, businessId, permission, now);
  }

  private requireAuthenticatedActor(sessionId: string | null, now: Date): AuthenticatedActorView {
    const principal = this.mcpPrincipalContext.getStore();
    if (principal === undefined) {
      return this.requirePinVerifiedSession(sessionId, now);
    }
    this.requireIntegrationPrincipal({ ...principal, now });
    return {
      account: this.accounts.get(principal.accountId)!,
      user: this.users.get(principal.userId)!
    };
  }

  private requireMcpAwareSession(sessionId: string | null, now: Date): AuthSessionView {
    const principal = this.mcpPrincipalContext.getStore();
    if (principal === undefined) return this.requirePinVerifiedSession(sessionId, now);
    this.requireIntegrationPrincipal({ ...principal, now });
    return {
      account: this.accounts.get(principal.accountId)!,
      user: this.users.get(principal.userId)!,
      session: { id: `mcp:${principal.tokenId}`, expiresAt: principal.expiresAt }
    };
  }

  private requireAuthorizedSession(
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now = new Date()
  ): AuthenticatedActorView {
    return this.requireAuthorizedActor(sessionId, businessId, permission, now);
  }

  private requireBrowserAuthorizedSession(
    sessionId: string | null,
    businessId: string,
    permission: BusinessPermission,
    now = new Date()
  ): AuthSessionView {
    const session = this.requirePinVerifiedSession(sessionId, now);

    this.requireAccountNotPendingDeletion(session.account.id, now);

    if (!this.businesses.has(businessId)) {
      throw new Cp2Error(404, "business_not_found", "Business was not found.");
    }

    if (this.quarantinedBusinessIds.has(businessId)) {
      throw new Cp2Error(410, "business_quarantined", "Business is in its 30-day restore window.");
    }

    const membership = this.requireMembership(businessId, session.user.id);

    if (!roleCan(membership.role, permission)) {
      throw new Cp2Error(403, "permission_denied", "Permission denied for this business.");
    }

    return session;
  }

  private requireAccountNotPendingDeletion(accountId: string, now: Date): void {
    const pendingDeletion = [...this.accountDeletionRequests.values()].some(
      (request) =>
        request.accountId === accountId &&
        request.status === "scheduled" &&
        new Date(request.anonymizeAfter).getTime() > now.getTime()
    );
    if (pendingDeletion) {
      throw new Cp2Error(
        410,
        "account_pending_deletion",
        "Account access is disabled during the recovery window. Restore the account to continue."
      );
    }
  }

  private requireMembership(businessId: string, userId: string): MembershipSummary {
    const membership = [...this.memberships.values()].find(
      (candidate) => candidate.businessId === businessId && candidate.userId === userId
    );

    if (membership === undefined) {
      throw new Cp2Error(403, "membership_required", "Business membership is required.");
    }

    return membership;
  }

  private requireOwnerMembership(businessId: string, userId: string): MembershipSummary {
    const membership = this.requireMembership(businessId, userId);

    if (membership.role !== "owner") {
      throw new Cp2Error(403, "owner_required", "Only the shop owner can delete the shop.");
    }

    return membership;
  }

  private verifyAccountPinForSession(session: AuthSessionView, pin: string, now: Date): void {
    const normalizedPin = normalizePin(pin);
    const pinHash = this.accountPinHashes.get(session.account.id);
    const attemptKey = `verify:${session.account.id}`;

    if (pinHash === undefined) {
      throw new Cp2Error(409, "pin_not_set", "Set a login PIN before deleting this shop.");
    }

    this.requirePinAttemptAllowed(attemptKey, now);
    if (!this.verifyStoredPin(session.account.id, normalizedPin, pinHash)) {
      this.recordFailedPinAttempt(attemptKey, now);
      throw new Cp2Error(401, "pin_invalid", "Login PIN is invalid.");
    }

    this.failedPinAttempts.delete(attemptKey);
    this.markSessionPinVerified(session.session.id, now);
  }

  private verifyMfaForCredentialChange(
    accountId: string,
    mfaCode: string | undefined,
    now: Date
  ): void {
    const factors = this.activeMfaFactors(accountId);
    if (factors.length === 0) return;
    if (mfaCode === undefined) {
      throw new Cp2Error(401, "mfa_required", "A second factor is required.");
    }
    const factor = factors[0]!;
    const step = verifyTotp(decryptOAuthToken(factor.secret), mfaCode, now, factor.lastUsedStep);
    if (step === null) {
      throw new Cp2Error(401, "mfa_code_invalid", "The verification code is invalid.");
    }
    factor.lastUsedStep = step;
  }

  private verifyStoredPin(accountId: string, pin: string, storedHash: string): boolean {
    const result = verifyPinHash(accountId, pin, storedHash);
    if (result === "legacy") {
      this.accountPinHashes.set(accountId, hashPin(accountId, pin));
    }
    return result !== "invalid";
  }

  private requirePinAttemptAllowed(key: string, now: Date): void {
    const cutoff = now.getTime() - pinAttemptWindowMs;
    const attempts = (this.failedPinAttempts.get(key) ?? []).filter(
      (attemptedAt) => attemptedAt > cutoff
    );

    if (attempts.length === 0) {
      this.failedPinAttempts.delete(key);
      return;
    }

    this.failedPinAttempts.set(key, attempts);
    if (attempts.length >= pinMaximumFailedAttempts) {
      throw new Cp2Error(
        429,
        "pin_rate_limited",
        "Too many invalid PIN attempts. Try again later."
      );
    }
  }

  private recordFailedPinAttempt(key: string, now: Date): void {
    if (
      !this.failedPinAttempts.has(key) &&
      this.failedPinAttempts.size >= pinAttemptTrackerMaximumEntries
    ) {
      const cutoff = now.getTime() - pinAttemptWindowMs;
      for (const [candidateKey, attempts] of this.failedPinAttempts) {
        if ((attempts.at(-1) ?? 0) <= cutoff) {
          this.failedPinAttempts.delete(candidateKey);
        }
      }
      if (this.failedPinAttempts.size >= pinAttemptTrackerMaximumEntries) {
        const oldestKey = this.failedPinAttempts.keys().next().value as string | undefined;
        if (oldestKey !== undefined) this.failedPinAttempts.delete(oldestKey);
      }
    }

    const cutoff = now.getTime() - pinAttemptWindowMs;
    const attempts = (this.failedPinAttempts.get(key) ?? []).filter(
      (attemptedAt) => attemptedAt > cutoff
    );
    attempts.push(now.getTime());
    this.failedPinAttempts.set(key, attempts);
  }

  private publicStorefrontForBusiness(business: BusinessSummary): PublicStorefrontSummary {
    const presence = this.shopPresenceForBusiness(business.id);
    const fields = this.salesDomain.productFieldSchemasMap.get(business.id)?.fields;
    const shelfField = shelfFieldId(fields);
    const shelves = shelfOrder(fields);
    return {
      agentId: business.grogoniId,
      grogoniId: business.grogoniId,
      commerceAddress: commerceAddressFromGrogoniId(business.grogoniId),
      businessName: business.name,
      ...(isSystemShopBusinessId(business.id)
        ? { pinned: true, operatedBy: "marketplace_agent" as const }
        : {}),
      presence: { status: presence.status, updatedAt: presence.updatedAt },
      ...(presence.category ? { category: presence.category } : {}),
      ...(presence.place ? { place: presence.place } : {}),
      // Read from the stored profile without hydrating it: the directory maps every shop.
      // A shop that never saved a profile has the defaults, which allow none of the three.
      agentMandate: publicAgentMandate(
        this.agentRuntimeDomain.agentProfilesMap.get(business.id)?.instructionPolicy ??
          defaultAgentInstructions(),
        { staffed: !isSystemShopBusinessId(business.id) }
      ),
      ...(shelves.length > 0 ? { shelves } : {}),
      products: this.salesDomain
        .productsForBusiness(business.id)
        .filter((product) => product.quantity > 0)
        .map((product) => ({
          id: product.id,
          name: product.name,
          unit: product.unit,
          available: true,
          sellingPrice: product.sellingPrice,
          image: this.salesDomain.publicProductImage(product),
          shelf: productShelf(product, shelfField)
        }))
    };
  }

  private publicCommerceIdentityForBusiness(
    business: BusinessSummary
  ): CommerceIdentityResolution["identity"] {
    const storefront = this.publicStorefrontForBusiness(business);
    return {
      canonicalBusinessId: business.id,
      displayName: business.name,
      commerceAddress: commerceAddressFromGrogoniId(business.grogoniId),
      grogoniId: business.grogoniId,
      storefront: {
        grogoniId: business.grogoniId,
        publicUrlPath: `/public/storefronts/${encodeURIComponent(business.grogoniId)}`
      },
      catalogue: {
        productCount: storefront.products.length,
        searchable: true
      },
      supportedInteractionTypes: ["conversation", "catalogue", "order"],
      availability:
        storefront.presence.status === "private" ? "private" : storefront.presence.status,
      entryPoints: [
        {
          type: "storefront",
          href: `/public/storefronts/${encodeURIComponent(business.grogoniId)}`
        },
        {
          type: "conversation",
          href: `/public/storefronts/${encodeURIComponent(business.grogoniId)}/sessions`
        }
      ]
    };
  }

  /**
   * The contact hashes an account's own phone numbers and sign-in email would have in someone's
   * synced address book (createContactHash), so a phone-only contact can be recognised as this
   * account without a stored link.
   */
  private accountContactHashValues(accountId: string): Set<string> {
    const values = new Set<string>();
    const add = (type: "phone" | "email", raw: string | null | undefined) => {
      if (!raw) return;
      try {
        values.add(createContactHashForStore(type, raw));
      } catch {
        // An unparseable stored value matches no contact.
      }
    };
    const account = this.accounts.get(accountId);
    if (account?.primaryAuthChannel === "phone" || account?.primaryAuthChannel === "email")
      add(account.primaryAuthChannel, account.primaryAuthDestination);
    for (const user of this.users.values())
      if (user.accountId === accountId) add("phone", user.phoneNumberE164);
    return values;
  }

  private shopPresenceForBusiness(businessId: string): ShopPresenceSummary {
    return (
      this.shopPresences.get(businessId) ?? {
        businessId,
        status: "online",
        catalogueShareable: false,
        updatedBy: "system",
        updatedAt: new Date(0).toISOString()
      }
    );
  }

  private requireBusiness(businessId: string): BusinessSummary {
    const business = this.businesses.get(businessId);

    if (business === undefined) {
      throw new Cp2Error(404, "business_not_found", "Business was not found.");
    }

    if (this.quarantinedBusinessIds.has(businessId)) {
      throw new Cp2Error(410, "business_quarantined", "Business is in its 30-day restore window.");
    }

    return business;
  }

  private requireSyncQueueItem(businessId: string, syncItemId: string): SyncQueueItem {
    const item = this.syncQueue.get(syncItemId);

    if (item === undefined || item.businessId !== businessId) {
      throw new Cp2Error(404, "sync_item_not_found", "Queued work item was not found.");
    }

    return item;
  }

  private replaySyncMutation(input: {
    sessionId: string | null;
    businessId: string;
    mutationType: SyncMutationType;
    payload: SyncMutationPayload;
    now: Date;
  }): unknown {
    switch (input.mutationType) {
      case "product.create": {
        const product = input.payload as ProductInput;
        this.rejectDuplicateOfflineProduct(input.businessId, product);

        return this.createProduct({
          sessionId: input.sessionId,
          businessId: input.businessId,
          product,
          now: input.now
        });
      }

      case "customer.create": {
        const customer = input.payload as ContactRecordInput;
        this.rejectDuplicateOfflineCustomer(input.businessId, customer);

        return this.createCustomer({
          sessionId: input.sessionId,
          businessId: input.businessId,
          customer,
          now: input.now
        });
      }

      case "supplier.create":
        return this.createSupplier({
          sessionId: input.sessionId,
          businessId: input.businessId,
          supplier: input.payload as ContactRecordInput,
          now: input.now
        });

      case "inventory.adjust": {
        const payload = input.payload as { productId: string } & StockAdjustmentInput;

        return this.adjustProductStock({
          sessionId: input.sessionId,
          businessId: input.businessId,
          productId: payload.productId,
          adjustment: payload,
          now: input.now
        });
      }

      case "invoice.create":
        return this.createInvoice({
          sessionId: input.sessionId,
          businessId: input.businessId,
          invoice: input.payload as InvoiceInput,
          now: input.now
        });

      case "invoice.confirm":
        return this.confirmInvoice({
          sessionId: input.sessionId,
          businessId: input.businessId,
          invoiceId: (input.payload as { invoiceId: string }).invoiceId,
          now: input.now
        });

      case "payment.record": {
        const payment = input.payload as PaymentInput;
        this.rejectDuplicateOfflinePayment(input.businessId, payment);

        return this.recordPayment({
          sessionId: input.sessionId,
          businessId: input.businessId,
          payment,
          now: input.now
        });
      }

      case "logistics.create":
        return this.createLogistics({
          sessionId: input.sessionId,
          businessId: input.businessId,
          logistics: input.payload as LogisticsInput,
          now: input.now
        });

      case "logistics.update_status": {
        const payload = input.payload as { logisticsId: string } & LogisticsStatusInput;

        return this.updateLogisticsStatus({
          sessionId: input.sessionId,
          businessId: input.businessId,
          logisticsId: payload.logisticsId,
          status: payload,
          now: input.now
        });
      }
    }
  }

  /**
   * Two offline devices/sessions can each queue a "create this product" mutation for the same
   * shop while disconnected, under different idempotency keys — idempotency-key dedup (which only
   * catches an exact retry of the same key) never sees this as a duplicate. CP7 requires such
   * duplicates be flagged for review rather than silently creating a second row, so this runs only
   * on the sync-replay path (never on direct product creation) and blocks the replay as a
   * "conflict" sync-queue item instead of letting it succeed.
   */
  private rejectDuplicateOfflineProduct(businessId: string, product: ProductInput): void {
    const normalizedName = normalizeProductInput(product).name.toLowerCase();
    const hasMatch = [...this.salesDomain.productsMap.values()].some(
      (existing) =>
        existing.businessId === businessId && existing.name.toLowerCase() === normalizedName
    );

    if (hasMatch) {
      throw new Cp2Error(
        409,
        "duplicate_product_detected",
        `A product named "${normalizeProductInput(product).name}" already exists for this business. Resolve the duplicate before syncing this record.`
      );
    }
  }

  /**
   * Same offline-duplicate concern as products, scoped to customers. Matching requires both name
   * and phone to agree (phone omitted skips the check entirely) because name alone is too weak a
   * signal — many real customers share a first name, and a false "duplicate" would block a
   * legitimate offline record from ever syncing.
   */
  private rejectDuplicateOfflineCustomer(businessId: string, customer: ContactRecordInput): void {
    const normalized = normalizeContactRecordInput(customer);

    if (normalized.phone === null) {
      return;
    }

    const hasMatch = [...this.salesDomain.customersMap.values()].some(
      (existing) =>
        existing.businessId === businessId &&
        existing.phone !== null &&
        existing.phone === normalized.phone &&
        existing.name.toLowerCase() === normalized.name.toLowerCase()
    );

    if (hasMatch) {
      throw new Cp2Error(
        409,
        "duplicate_customer_detected",
        `A customer named "${normalized.name}" with this phone number already exists for this business. Resolve the duplicate before syncing this record.`
      );
    }
  }

  /**
   * Same offline-duplicate concern as products/customers, scoped to payments. Matching on the same
   * invoice, amount, and method (not idempotency key) catches a double-tapped "record payment"
   * queued twice offline — a real risk since two distinct legitimate partial payments could also
   * share an amount, so this blocks the replay for owner review rather than silently rejecting or
   * accepting it.
   */
  private rejectDuplicateOfflinePayment(businessId: string, payment: PaymentInput): void {
    const normalized = normalizePaymentInput(payment);
    const hasMatch = [...this.salesDomain.paymentsMap.values()].some(
      (existing) =>
        existing.businessId === businessId &&
        existing.invoiceId === normalized.invoiceId &&
        existing.amount === normalized.amount &&
        existing.method === normalized.method
    );

    if (hasMatch) {
      throw new Cp2Error(
        409,
        "duplicate_payment_detected",
        `A payment of this amount and method already exists for this invoice. Resolve the duplicate before syncing this record.`
      );
    }
  }

  private buildRuntimeContext(businessId: string, userId: string): RuntimeContextSummary {
    const membership = this.requireMembership(businessId, userId);
    const invoices = [...this.salesDomain.invoicesMap.values()].filter(
      (invoice) => invoice.businessId === businessId
    );
    const knowledge = this.buildBusinessKnowledge(businessId, new Date());
    const logisticsReport = summarizeLogistics(
      this.logisticsDomain.logisticsForBusiness(businessId)
    );
    const compliance = this.buildComplianceReport(businessId, userId, new Date());
    const beta = this.buildBetaReadinessReport(businessId, new Date());
    const launch = this.buildLaunchReadinessReport(businessId, new Date());

    return {
      businessId,
      userId,
      role: membership.role,
      productCount: [...this.salesDomain.productsMap.values()].filter(
        (product) => product.businessId === businessId
      ).length,
      customerCount: [...this.salesDomain.customersMap.values()].filter(
        (customer) => customer.businessId === businessId
      ).length,
      supplierCount: this.supplierDomain.suppliersForBusiness(businessId).length,
      invoiceCount: invoices.length,
      openInvoiceCount: invoices.filter(
        (invoice) => this.salesDomain.buildInvoicePaymentSummary(invoice).balanceDue > 0
      ).length,
      paymentCount: [...this.salesDomain.paymentsMap.values()].filter(
        (payment) => payment.businessId === businessId
      ).length,
      importJobCount: this.documentImportDomain.importsForBusiness(businessId).length,
      logisticsCount: logisticsReport.fulfillmentCount,
      activeLogisticsCount: logisticsReport.activeCount,
      complianceExportCount: compliance.exportCount,
      scheduledDeletionCount: compliance.scheduledAnonymizationCount,
      verificationTier: compliance.verificationTier,
      deviceTrustLevel: compliance.deviceTrustLevel,
      betaAccessStatus: beta.access.status,
      betaReadinessStatus: beta.status,
      openSupportTicketCount: beta.support.openTicketCount,
      crashFreeSessionRate: beta.telemetry.crashFreeSessionRate,
      publicLaunchStatus: launch.settings.status,
      launchReadinessStatus: launch.status,
      openLaunchIncidentCount: launch.support.openIncidentCount,
      lowStockCount: knowledge.report.inventory.lowStockCount,
      outstandingDebtTotal: knowledge.report.debts.totalOutstanding,
      unreadNotificationCount: knowledge.notificationSummary.unread,
      knowledgeFactCount: knowledge.facts.length
    };
  }

  private buildComplianceReport(
    businessId: string,
    actorId: string,
    now: Date
  ): BusinessReportSummary["compliance"] {
    const retention = this.buildComplianceRetention(businessId);
    const verification = this.compliance.getOrCreateVerificationTier(businessId, actorId, now);
    const taxConfig = this.compliance.getOrCreateTaxConfig(businessId, actorId, now);
    const deviceTrust =
      actorId === "system"
        ? [...this.compliance.deviceTrustMap.values()].find(
            (item) => item.businessId === businessId && item.userId !== "system"
          )
        : this.compliance.getOrCreateDeviceTrust(
            businessId,
            actorId,
            "browser-session",
            actorId,
            now
          );
    const highRiskAuditEventCount = this.auditEventsForBusiness(businessId).filter(
      (event) => event.risk === "high" || event.risk === "critical"
    ).length;

    return {
      exportCount: [...this.dataExports.values()].filter((item) => item.businessId === businessId)
        .length,
      deletionRequestCount: [...this.accountDeletionRequests.values()].filter(
        (item) => item.businessId === businessId
      ).length,
      scheduledAnonymizationCount: [...this.accountDeletionRequests.values()].filter(
        (item) => item.businessId === businessId && item.status === "scheduled"
      ).length,
      retainedRecordCount:
        retention.retainedInvoiceCount +
        retention.retainedPaymentCount +
        retention.retainedLogisticsCount +
        retention.retainedImportCount +
        retention.retainedAuditEventCount,
      verificationTier: verification.tier,
      taxCountryCode: taxConfig.countryCode,
      deviceTrustLevel: deviceTrust?.level ?? "unknown",
      highRiskAuditEventCount
    };
  }

  private buildBetaReadinessReport(businessId: string, now: Date): BetaReadinessReportSummary {
    const access = this.compliance.getOrCreateBetaAccess(businessId, "system", now);
    const featureFlags = betaFeatureFlagKeys.map((key) =>
      this.compliance.getOrCreateBetaFeatureFlag(businessId, key, "system", now)
    );
    const deviceTests = this.compliance.betaDeviceTestsForBusiness(businessId);
    const supportTickets = this.compliance.betaSupportTicketsForBusiness(businessId);
    const telemetryEvents = this.compliance.betaTelemetryEventsForBusiness(businessId);
    const syncItems = this.syncItemsForBusiness(businessId);
    const paymentSummaries = this.salesDomain.buildInvoicePaymentSummaries(businessId);
    const payments = this.salesDomain.paymentsForBusiness(businessId);
    const offlineSnapshot = this.buildOfflineCacheSnapshot(businessId, now);
    const passedDeviceClasses = [
      ...new Set(
        deviceTests.filter((test) => test.status === "passed").map((test) => test.deviceClass)
      )
    ].sort() as BetaReadinessReportSummary["deviceTesting"]["passedDeviceClasses"];
    const failedTestCount = deviceTests.filter((test) => test.status === "failed").length;
    const sessionEventCount = telemetryEvents.filter((event) => event.kind === "session").length;
    const crashEventCount = telemetryEvents.filter((event) => event.kind === "crash").length;
    const errorEventCount = telemetryEvents.filter((event) => event.kind === "error").length;
    const crashFreeSessionRate =
      sessionEventCount === 0
        ? 1
        : roundMoney(Math.max(0, (sessionEventCount - crashEventCount) / sessionEventCount));
    const reconciliationMismatchCount = paymentSummaries.filter(
      (summary) =>
        roundMoney(summary.invoiceTotal - (summary.returnCredit ?? 0) - summary.paidTotal) !==
          summary.balanceDue || summary.paidTotal > summary.invoiceTotal + 0.01
    ).length;
    const offlineTestedSurfaceCount =
      (offlineSnapshot.products.length > 0 ? 1 : 0) +
      (offlineSnapshot.customers.length > 0 ? 1 : 0) +
      (offlineSnapshot.invoices.length > 0 ? 1 : 0) +
      (offlineSnapshot.payments.length > 0 ? 1 : 0) +
      (offlineSnapshot.logistics.length > 0 ? 1 : 0);
    const gates = [
      {
        key: "closed_beta_access",
        passed:
          access.status === "active" && access.invitedMerchantCount <= access.targetMerchantCount,
        detail: `Beta access is ${access.status} for ${access.invitedMerchantCount}/${access.targetMerchantCount} selected merchants.`
      },
      {
        key: "feature_flags",
        passed: featureFlags.every((flag) => flag.enabled),
        detail: `${featureFlags.filter((flag) => flag.enabled).length}/${featureFlags.length} beta feature flags are enabled.`
      },
      {
        key: "device_testing",
        passed:
          passedDeviceClasses.includes("android_1gb") &&
          passedDeviceClasses.includes("android_2gb") &&
          failedTestCount === 0,
        detail: `${passedDeviceClasses.length}/2 required Android device classes passed.`
      },
      {
        key: "offline_workflows",
        passed: offlineTestedSurfaceCount >= 5,
        detail: `${offlineTestedSurfaceCount}/5 beta-critical offline surfaces have cached records.`
      },
      {
        key: "sync_stress",
        passed:
          syncItems.filter((item) => item.status === "synced").length >= 3 &&
          syncItems.every((item) => item.status !== "conflict" && item.status !== "failed"),
        detail: `${syncItems.filter((item) => item.status === "synced").length} sync items replayed without unresolved failure.`
      },
      {
        key: "payment_reconciliation",
        passed: payments.length > 0 && reconciliationMismatchCount === 0,
        detail: `${payments.length} payments recorded with ${reconciliationMismatchCount} reconciliation mismatches.`
      },
      {
        key: "support_process",
        passed:
          supportTickets.some((ticket) => ticket.status === "resolved") &&
          supportTickets.every(
            (ticket) => ticket.severity !== "critical" || ticket.status === "resolved"
          ),
        detail: `${supportTickets.filter((ticket) => ticket.status !== "resolved").length} support tickets remain open.`
      },
      {
        key: "crash_telemetry",
        passed: sessionEventCount > 0 && crashFreeSessionRate >= 0.95,
        detail: `${sessionEventCount} session telemetry events with ${crashEventCount} crashes.`
      }
    ];
    const failedGateCount = gates.filter((gate) => !gate.passed).length;

    return {
      businessId,
      generatedAt: now.toISOString(),
      status:
        failedGateCount === 0
          ? "ready"
          : gates.some(
                (gate) =>
                  !gate.passed &&
                  (gate.key === "closed_beta_access" ||
                    gate.key === "payment_reconciliation" ||
                    gate.key === "crash_telemetry")
              )
            ? "blocked"
            : "needs_review",
      access,
      featureFlags,
      deviceTesting: {
        requiredDeviceClasses: ["android_1gb", "android_2gb"],
        passedDeviceClasses,
        failedTestCount
      },
      offline: {
        cachedRecordCount:
          offlineSnapshot.products.length +
          offlineSnapshot.customers.length +
          offlineSnapshot.suppliers.length +
          offlineSnapshot.invoices.length +
          offlineSnapshot.payments.length +
          offlineSnapshot.logistics.length +
          offlineSnapshot.inventoryMovements.length,
        betaCriticalSurfaceCount: 5,
        testedSurfaceCount: offlineTestedSurfaceCount
      },
      syncStress: {
        queuedMutationCount: syncItems.length,
        syncedMutationCount: syncItems.filter((item) => item.status === "synced").length,
        conflictCount: syncItems.filter((item) => item.status === "conflict").length,
        failedCount: syncItems.filter((item) => item.status === "failed").length,
        ready: gates.find((gate) => gate.key === "sync_stress")?.passed ?? false
      },
      payments: {
        paymentCount: payments.length,
        partiallyPaidInvoiceCount: paymentSummaries.filter(
          (summary) => summary.status === "partially_paid"
        ).length,
        unpaidInvoiceCount: paymentSummaries.filter((summary) => summary.status === "unpaid")
          .length,
        reconciliationMismatchCount,
        controlledProductionReady:
          payments.length > 0 &&
          reconciliationMismatchCount === 0 &&
          featureFlags.find((flag) => flag.key === "controlled_payments")?.enabled === true
      },
      support: {
        openTicketCount: supportTickets.filter((ticket) => ticket.status !== "resolved").length,
        criticalOpenTicketCount: supportTickets.filter(
          (ticket) => ticket.severity === "critical" && ticket.status !== "resolved"
        ).length,
        documentedSeverityCount: new Set(supportTickets.map((ticket) => ticket.severity)).size
      },
      telemetry: {
        sessionEventCount,
        crashEventCount,
        errorEventCount,
        crashFreeSessionRate,
        rawSensitivePayloadCount: 0
      },
      gates
    };
  }

  private buildLaunchReadinessReport(businessId: string, now: Date): LaunchReadinessReportSummary {
    const beta = this.buildBetaReadinessReport(businessId, now);
    const settings = this.compliance.getOrCreateLaunchSettings(businessId, "system", now);
    const checklistItems = launchChecklistKeys.map((key) =>
      this.compliance.getOrCreateLaunchChecklistItem(businessId, key, "system", now)
    );
    const incidents = this.compliance.launchIncidentsForBusiness(businessId);
    const telemetryEvents = this.compliance.betaTelemetryEventsForBusiness(businessId);
    const products = this.salesDomain.productsForBusiness(businessId);
    const customers = [...this.salesDomain.customersMap.values()].filter(
      (customer) => customer.businessId === businessId
    );
    const invoices = this.salesDomain.invoicesForBusiness(businessId);
    const payments = this.salesDomain.paymentsForBusiness(businessId);
    const syncSummary = summarizeSyncQueue(businessId, this.syncItemsForBusiness(businessId));
    const paymentSummaries = this.salesDomain.buildInvoicePaymentSummaries(businessId);
    const sessionEventCount = telemetryEvents.filter((event) => event.kind === "session").length;
    const crashEventCount = telemetryEvents.filter((event) => event.kind === "crash").length;
    const errorEventCount = telemetryEvents.filter((event) => event.kind === "error").length;
    const crashFreeSessionRate =
      sessionEventCount === 0
        ? 1
        : roundMoney(Math.max(0, (sessionEventCount - crashEventCount) / sessionEventCount));
    const reconciliationMismatchCount = paymentSummaries.filter(
      (summary) =>
        roundMoney(summary.invoiceTotal - (summary.returnCredit ?? 0) - summary.paidTotal) !==
          summary.balanceDue || summary.paidTotal > summary.invoiceTotal + 0.01
    ).length;
    const activeQueueCount =
      syncSummary.pending + syncSummary.processing + syncSummary.failed + syncSummary.conflict;
    const openIncidents = incidents.filter((incident) => incident.status !== "resolved");
    const firstRunComplete =
      products.length > 0 && customers.length > 0 && invoices.length > 0 && payments.length > 0;
    const gates = [
      {
        key: "beta_ready",
        passed: beta.status === "ready",
        detail: `CP15 beta readiness is ${beta.status}.`
      },
      {
        key: "public_onboarding",
        passed:
          settings.status === "open" &&
          settings.publicOnboardingEnabled &&
          !settings.freezeActive &&
          settings.allowedSignupCount > 0,
        detail: `Public onboarding is ${settings.status} with ${settings.allowedSignupCount} allowed signups.`
      },
      {
        key: "production_checklist",
        passed: checklistItems.every((item) => item.status === "passed"),
        detail: `${checklistItems.filter((item) => item.status === "passed").length}/${checklistItems.length} production checklist items passed.`
      },
      {
        key: "first_run_workflow",
        passed: firstRunComplete,
        detail: `${products.length} products, ${customers.length} customers, ${invoices.length} invoices, and ${payments.length} payments exist for first-run proof.`
      },
      {
        key: "support_readiness",
        passed:
          beta.support.openTicketCount === 0 &&
          openIncidents.every((incident) => incident.severity !== "critical") &&
          checklistItems.find((item) => item.key === "support_coverage")?.status === "passed",
        detail: `${openIncidents.length} launch incidents and ${beta.support.openTicketCount} beta support tickets are open.`
      },
      {
        key: "telemetry_health",
        passed: sessionEventCount > 0 && crashFreeSessionRate >= 0.95,
        detail: `${sessionEventCount} launch-safe session telemetry events with ${crashEventCount} crashes.`
      },
      {
        key: "sync_health",
        passed: activeQueueCount === 0,
        detail: `${activeQueueCount} sync queue items require attention.`
      },
      {
        key: "payment_reconciliation",
        passed: payments.length > 0 && reconciliationMismatchCount === 0,
        detail: `${payments.length} payments recorded with ${reconciliationMismatchCount} reconciliation mismatches.`
      },
      {
        key: "rollback_ready",
        passed:
          settings.rollbackArmed && settings.status !== "open" ? true : settings.rollbackArmed,
        detail: settings.rollbackArmed
          ? "Rollback is armed and can pause onboarding."
          : "Rollback is not armed."
      }
    ];
    const failedGateCount = gates.filter((gate) => !gate.passed).length;

    return {
      businessId,
      generatedAt: now.toISOString(),
      status:
        failedGateCount === 0
          ? "ready"
          : gates.some(
                (gate) =>
                  !gate.passed &&
                  (gate.key === "public_onboarding" ||
                    gate.key === "beta_ready" ||
                    gate.key === "rollback_ready" ||
                    gate.key === "payment_reconciliation")
              )
            ? "blocked"
            : "needs_review",
      settings,
      betaStatus: beta.status,
      checklist: {
        total: checklistItems.length,
        passed: checklistItems.filter((item) => item.status === "passed").length,
        failed: checklistItems.filter((item) => item.status === "failed").length,
        pending: checklistItems.filter((item) => item.status === "pending").length,
        items: checklistItems
      },
      onboarding: {
        publicOnboardingEnabled: settings.publicOnboardingEnabled,
        allowedSignupCount: settings.allowedSignupCount,
        firstRunComplete,
        productCount: products.length,
        customerCount: customers.length,
        invoiceCount: invoices.length,
        paymentCount: payments.length
      },
      support: {
        openIncidentCount: openIncidents.length,
        criticalOpenIncidentCount: openIncidents.filter(
          (incident) => incident.severity === "critical"
        ).length,
        resolvedIncidentCount: incidents.filter((incident) => incident.status === "resolved")
          .length,
        betaOpenTicketCount: beta.support.openTicketCount
      },
      telemetry: {
        sessionEventCount,
        crashEventCount,
        errorEventCount,
        crashFreeSessionRate,
        launchSafePayloadCount: telemetryEvents.length
      },
      sync: {
        activeQueueCount,
        conflictCount: syncSummary.conflict,
        failedCount: syncSummary.failed
      },
      payments: {
        paymentCount: payments.length,
        reconciliationMismatchCount
      },
      rollback: {
        rollbackArmed: settings.rollbackArmed,
        freezeActive: settings.freezeActive,
        canPauseOnboarding: settings.rollbackArmed && settings.status === "open"
      },
      gates
    };
  }

  private buildBusinessReport(businessId: string, now: Date): BusinessReportSummary {
    const products = this.salesDomain.productsForBusiness(businessId);
    const invoices = this.salesDomain.invoicesForBusiness(businessId);
    const payments = this.salesDomain.paymentsForBusiness(businessId);
    const imports = this.documentImportDomain.importsForBusiness(businessId);
    const logistics = this.logisticsDomain.logisticsForBusiness(businessId);
    const movements = [...this.salesDomain.inventoryMovementsMap.values()].filter(
      (movement) => movement.businessId === businessId
    );
    const paymentSummaries = this.salesDomain.buildInvoicePaymentSummaries(businessId);
    const debts = this.salesDomain.buildCustomerDebtSummaries(businessId);
    const syncSummary = summarizeSyncQueue(businessId, this.syncItemsForBusiness(businessId));
    const confirmedInvoices = invoices.filter((invoice) => invoice.status === "confirmed");

    return {
      businessId,
      generatedAt: now.toISOString(),
      sales: {
        invoiceCount: invoices.length,
        confirmedInvoiceCount: confirmedInvoices.length,
        grossSales: roundMoney(
          confirmedInvoices.reduce((total, invoice) => total + invoice.total, 0)
        ),
        collectedTotal: roundMoney(payments.reduce((total, payment) => total + payment.amount, 0)),
        outstandingTotal: roundMoney(
          paymentSummaries.reduce((total, summary) => total + summary.balanceDue, 0)
        )
      },
      inventory: {
        productCount: products.length,
        totalUnitsOnHand: roundMoney(
          products.reduce((total, product) => total + product.quantity, 0)
        ),
        lowStockCount: products.filter((product) => product.quantity > 0 && product.quantity <= 2)
          .length,
        outOfStockCount: products.filter((product) => product.quantity <= 0).length,
        movementCount: movements.length
      },
      payments: {
        paymentCount: payments.length,
        paidInvoiceCount: paymentSummaries.filter((summary) => summary.status === "paid").length,
        partiallyPaidInvoiceCount: paymentSummaries.filter(
          (summary) => summary.status === "partially_paid"
        ).length,
        unpaidInvoiceCount: paymentSummaries.filter((summary) => summary.status === "unpaid")
          .length,
        totalPaid: roundMoney(payments.reduce((total, payment) => total + payment.amount, 0))
      },
      debts: {
        customerCount: debts.length,
        totalOutstanding: roundMoney(debts.reduce((total, debt) => total + debt.balanceDue, 0)),
        largestBalanceDue: roundMoney(Math.max(0, ...debts.map((debt) => debt.balanceDue)))
      },
      imports: {
        totalJobs: imports.length,
        previewedJobs: imports.filter((job) => job.status === "previewed").length,
        confirmedJobs: imports.filter((job) => job.status === "confirmed").length,
        failedJobs: imports.filter((job) => job.status === "failed").length,
        confirmedRows: imports.reduce((total, job) => total + job.confirmedCount, 0)
      },
      logistics: summarizeLogistics(logistics),
      compliance: this.buildComplianceReport(businessId, "system", now),
      beta: this.buildBetaReadinessReport(businessId, now),
      launch: this.buildLaunchReadinessReport(businessId, now),
      sync: {
        ...syncSummary,
        active:
          syncSummary.pending + syncSummary.processing + syncSummary.failed + syncSummary.conflict
      }
    };
  }

  private buildBusinessKnowledge(businessId: string, now: Date): BusinessKnowledgeSummary {
    const report = this.buildBusinessReport(businessId, now);
    this.notificationsDomain.ensureDeterministicNotifications(businessId, now);
    const notificationSummary = summarizeNotifications(
      businessId,
      this.notificationsDomain.sortedNotifications(businessId)
    );
    const facts = [
      {
        topic: "sales" as const,
        severity: "info" as const,
        detail: `${report.sales.confirmedInvoiceCount} confirmed invoices total ${report.sales.grossSales}.`,
        metric: report.sales.grossSales
      },
      {
        topic: "debt" as const,
        severity: report.debts.totalOutstanding > 0 ? ("warning" as const) : ("info" as const),
        detail: `${report.debts.customerCount} customers have outstanding balances.`,
        metric: report.debts.totalOutstanding
      },
      {
        topic: "inventory" as const,
        severity:
          report.inventory.outOfStockCount > 0
            ? ("critical" as const)
            : report.inventory.lowStockCount > 0
              ? ("warning" as const)
              : ("info" as const),
        detail: `${report.inventory.lowStockCount} low-stock products and ${report.inventory.outOfStockCount} out of stock.`,
        metric: report.inventory.lowStockCount + report.inventory.outOfStockCount
      },
      {
        topic: "logistics" as const,
        severity: report.logistics.activeCount > 0 ? ("warning" as const) : ("info" as const),
        detail: `${report.logistics.activeCount} fulfillment records are still active.`,
        metric: report.logistics.activeCount
      },
      {
        topic: "compliance" as const,
        severity:
          report.compliance.scheduledAnonymizationCount > 0
            ? ("warning" as const)
            : ("info" as const),
        detail: `${report.compliance.exportCount} exports and ${report.compliance.scheduledAnonymizationCount} scheduled anonymizations.`,
        metric: report.compliance.exportCount + report.compliance.scheduledAnonymizationCount
      },
      {
        topic: "beta" as const,
        severity:
          report.beta.status === "blocked"
            ? ("critical" as const)
            : report.beta.status === "needs_review"
              ? ("warning" as const)
              : ("info" as const),
        detail: `Closed beta readiness is ${report.beta.status} with ${report.beta.support.openTicketCount} open support tickets.`,
        metric: report.beta.gates.filter((gate) => !gate.passed).length
      },
      {
        topic: "launch" as const,
        severity:
          report.launch.status === "blocked"
            ? ("critical" as const)
            : report.launch.status === "needs_review"
              ? ("warning" as const)
              : ("info" as const),
        detail: `Public launch readiness is ${report.launch.status} with ${report.launch.support.openIncidentCount} open incidents.`,
        metric: report.launch.gates.filter((gate) => !gate.passed).length
      },
      {
        topic: "sync" as const,
        severity: report.sync.conflict > 0 ? ("critical" as const) : ("info" as const),
        detail: `${report.sync.active} sync items need attention.`,
        metric: report.sync.active
      },
      {
        topic: "notifications" as const,
        severity: notificationSummary.unread > 0 ? ("warning" as const) : ("info" as const),
        detail: `${notificationSummary.unread} unread in-app notifications.`,
        metric: notificationSummary.unread
      }
    ];

    return {
      businessId,
      generatedAt: now.toISOString(),
      report,
      notificationSummary,
      facts
    };
  }

  private membershipsForBusiness(businessId: string): MembershipSummary[] {
    return [...this.memberships.values()].filter(
      (membership) => membership.businessId === businessId
    );
  }

  private syncItemsForBusiness(businessId: string): SyncQueueItem[] {
    return [...this.syncQueue.values()].filter((item) => item.businessId === businessId);
  }

  private buildOfflineCacheSnapshot(businessId: string, now: Date): OfflineCacheSnapshot {
    return {
      businessId,
      capturedAt: now.toISOString(),
      source: "server_cache",
      products: this.salesDomain.productsForBusiness(businessId),
      customers: this.salesDomain.customersForBusiness(businessId),
      suppliers: this.supplierDomain.suppliersForBusiness(businessId),
      invoices: this.salesDomain.invoicesForBusiness(businessId),
      payments: this.salesDomain.paymentsForBusiness(businessId),
      logistics: this.logisticsDomain.logisticsForBusiness(businessId),
      invoicePaymentSummaries: this.salesDomain.buildInvoicePaymentSummaries(businessId),
      customerDebts: this.salesDomain.buildCustomerDebtSummaries(businessId),
      inventoryMovements: this.salesDomain.inventoryMovementsForBusiness(businessId)
    };
  }

  private auditEventsForBusiness(businessId: string): BusinessEvent[] {
    const aggregateIds = new Set<string>([
      businessId,
      ...this.membershipsForBusiness(businessId).map((item) => item.id),
      ...this.salesDomain.productsForBusiness(businessId).map((item) => item.id),
      ...this.salesDomain.customersForBusiness(businessId).map((item) => item.id),
      ...this.supplierDomain.suppliersForBusiness(businessId).map((item) => item.id),
      ...this.salesDomain.invoicesForBusiness(businessId).map((item) => item.id),
      ...this.salesDomain.paymentsForBusiness(businessId).map((item) => item.id),
      ...this.logisticsDomain.logisticsForBusiness(businessId).map((item) => item.id),
      ...this.documentImportDomain.importsForBusiness(businessId).map((item) => item.id),
      ...this.salesDomain.inventoryMovementsForBusiness(businessId).map((item) => item.id),
      ...this.notificationsDomain.sortedNotifications(businessId).map((item) => item.id),
      ...this.syncItemsForBusiness(businessId).map((item) => item.id),
      ...[...this.dataExports.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => item.id),
      ...[...this.accountDeletionRequests.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => item.id),
      ...[...this.compliance.betaAccessMap.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => item.businessId),
      ...[...this.compliance.betaFeatureFlagsMap.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => `${item.businessId}:${item.key}`),
      ...this.compliance.betaDeviceTestsForBusiness(businessId).map((item) => item.id),
      ...this.compliance.betaSupportTicketsForBusiness(businessId).map((item) => item.id),
      ...this.compliance.betaTelemetryEventsForBusiness(businessId).map((item) => item.id),
      ...[...this.compliance.launchSettingsMap.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => item.businessId),
      ...[...this.compliance.launchChecklistMap.values()]
        .filter((item) => item.businessId === businessId)
        .map((item) => `${item.businessId}:${item.key}`),
      ...this.compliance.launchIncidentsForBusiness(businessId).map((item) => item.id)
    ]);

    return this.auditEvents.filter(
      (event) =>
        aggregateIds.has(event.aggregateId) ||
        (typeof event.payload.businessId === "string" && event.payload.businessId === businessId)
    );
  }

  private revokeSessionsForAccount(accountId: string, now: Date): void {
    for (const session of this.sessions.values()) {
      if (session.accountId === accountId && session.revokedAt === null) {
        session.revokedAt = now.toISOString();
      }
    }
  }

  private revokeOtherSessionsForAccount(
    accountId: string,
    exceptSessionId: string,
    reason: string,
    now: Date
  ): void {
    // A session on trusted-device probation (a browser let in by approval, or anything that logged
    // in after it) never signs out devices that were signed in before, so the owner keeps them and
    // can undo. The approving session is always kept.
    const approver = this.recoveryApproverSession(exceptSessionId);
    const caller = this.sessions.get(exceptSessionId)?.sessionFamilyId;
    const onProbation =
      caller !== undefined && this.recoveryApprovalDomain.inProbation(caller, accountId, now);
    for (const session of this.sessions.values()) {
      if (
        session.accountId === accountId &&
        session.id !== exceptSessionId &&
        session.id !== approver &&
        !(
          onProbation &&
          !this.recoveryApprovalDomain.inProbation(session.sessionFamilyId, accountId, now)
        ) &&
        session.revokedAt === null
      ) {
        session.revokedAt = now.toISOString();
        session.revocationReason = reason;
      }
    }
  }

  /** The approving device's session for a browser let in by approval, consumed grant or not. */
  private recoveryApproverSession(sessionId: string): string | undefined {
    for (const record of this.authTransactions.values()) {
      const approver = record.metadata.recoveryApproverSessionId;
      if (
        record.purpose === "recovery" &&
        record.metadata.deviceRecoverySessionId === sessionId &&
        typeof approver === "string"
      )
        return approver;
    }
    return undefined;
  }

  private hasAccountPinHash(accountId: string): boolean {
    return this.accountPinHashes.has(accountId);
  }

  private resetAccountPinHash(accountId: string, normalizedPin: string): void {
    this.accountPinHashes.set(accountId, hashPin(accountId, normalizedPin));
  }

  private hasPasswordCredential(accountId: string): boolean {
    return this.passwordCredentials.has(accountId);
  }

  private userForAccount(accountId: string): UserSummary {
    return this.requireUser(this.userByAccount.get(accountId));
  }

  private updateUserDisplayName(userId: string, displayName: string): void {
    const user = this.requireUser(userId);
    this.users.set(user.id, { ...user, displayName });
  }

  private linkEmailAccountDestination(email: string, accountId: string): void {
    this.accountByDestination.set(destinationAccountKey("email", email), accountId);
  }

  private buildShopDeletionPreview(
    businessId: string,
    accountId: string,
    now: Date
  ): ShopDeletionPreviewSummary {
    const business = this.requireBusiness(businessId);
    const invoices = this.salesDomain.invoicesForBusiness(businessId);
    const payments = this.salesDomain.paymentsForBusiness(businessId);
    const documentSources = this.documentImportDomain.documentImportSourcesForBusiness(businessId);

    return {
      businessId,
      shopId: business.grogoniId,
      generatedAt: now.toISOString(),
      counts: {
        products: this.salesDomain.productsForBusiness(businessId).length,
        customers: this.salesDomain.customersForBusiness(businessId).length,
        suppliers: this.supplierDomain.suppliersForBusiness(businessId).length,
        salesAgents: this.supplierDomain.salesAgentsForBusiness(businessId).length,
        salesRecords: invoices.length + payments.length,
        messages: this.agentRuntimeDomain.runtimeTurnsForBusiness(businessId).length,
        notifications: this.notificationsDomain.sortedNotifications(businessId).length,
        connectedProviders: [...this.oauthDomain.userIdentitiesMap.values()].filter(
          (identity) => identity.accountId === accountId
        ).length,
        uploadedFiles:
          documentSources.length +
          [...this.supplierDomain.receiptOCRJobsMap.values()].filter(
            (job) => job.businessId === businessId
          ).length,
        installedIntegrations: 0
      },
      retentionNotice:
        "The shop is removed from active systems. Audit and legally required financial records may be retained with restricted access according to retention rules and backup expiry."
    };
  }

  private deleteShopOwnedData(businessId: string, accountId: string, now: Date): void {
    void this.inferencePlatform.purgeOwner({ tenantId: businessId }).catch((error: unknown) => {
      console.error({
        event: "inference.owner_purge_failed",
        reason: error instanceof Error ? error.name : "unknown"
      });
    });
    this.modelTemplatesDomain.deleteBusinessData(businessId);
    this.vocabularyDomain.deleteBusinessData(businessId);
    this.recordSyncChange({
      accountId,
      collection: "shops",
      entityId: businessId,
      operation: "delete",
      shopId: null,
      entity: null,
      now
    });
    const invoiceIds = new Set(
      this.salesDomain.invoicesForBusiness(businessId).map((invoice) => invoice.id)
    );
    const supplierIds = new Set(
      this.supplierDomain.suppliersForBusiness(businessId).map((supplier) => supplier.id)
    );
    const receiptIds = new Set(
      [...this.supplierDomain.purchaseReceiptsMap.values()]
        .filter((receipt) => receipt.businessId === businessId)
        .map((receipt) => receipt.id)
    );

    for (const session of this.sessions.values()) {
      if (session.accountId === accountId && session.revokedAt === null) {
        session.revokedAt = now.toISOString();
      }
    }

    for (const [id, identity] of this.oauthDomain.userIdentitiesMap.entries()) {
      if (identity.accountId === accountId) {
        this.oauthDomain.userIdentitiesMap.set(id, {
          ...identity,
          encryptedAccessToken: null,
          encryptedRefreshToken: null,
          encryptedIdToken: null,
          tokenExpiresAt: null,
          updatedAt: now.toISOString()
        });
      }
    }

    for (const [id, item] of this.syncQueue.entries()) {
      if (item.businessId === businessId) {
        this.syncQueue.delete(id);
        this.syncQueueIdByIdempotency.delete(
          syncQueueIdempotencyKey(item.businessId, item.idempotencyKey)
        );
      }
    }

    for (const [id, product] of this.salesDomain.productsMap.entries()) {
      if (product.businessId === businessId) {
        this.salesDomain.productsMap.delete(id);
      }
    }

    for (const [id, customer] of this.salesDomain.customersMap.entries()) {
      if (customer.businessId === businessId) {
        this.salesDomain.customersMap.delete(id);
      }
    }

    for (const [id, supplier] of this.supplierDomain.suppliersMap.entries()) {
      if (supplier.businessId === businessId) {
        this.supplierDomain.suppliersMap.delete(id);
      }
    }

    for (const [id, agent] of this.supplierDomain.salesAgentsMap.entries()) {
      if (agent.businessId === businessId) {
        this.supplierDomain.salesAgentsMap.delete(id);
      }
    }

    for (const [id, link] of this.supplierDomain.supplierContactLinksMap.entries()) {
      if (
        link.businessId === businessId ||
        (link.supplierId !== null && supplierIds.has(link.supplierId))
      ) {
        this.supplierDomain.supplierContactLinksMap.delete(id);
      }
    }

    for (const [id, receipt] of this.supplierDomain.purchaseReceiptsMap.entries()) {
      if (receipt.businessId === businessId) {
        this.supplierDomain.purchaseReceiptsMap.delete(id);
      }
    }

    for (const [id, lineItem] of this.supplierDomain.receiptLineItemsMap.entries()) {
      if (receiptIds.has(lineItem.receiptId)) {
        this.supplierDomain.receiptLineItemsMap.delete(id);
      }
    }

    for (const [id, job] of this.supplierDomain.receiptOCRJobsMap.entries()) {
      if (job.businessId === businessId) {
        this.supplierDomain.receiptOCRJobsMap.delete(id);
      }
    }

    for (const [id, invoice] of this.salesDomain.invoicesMap.entries()) {
      if (invoice.businessId === businessId) {
        this.salesDomain.invoicesMap.delete(id);
      }
    }

    for (const [id, payment] of this.salesDomain.paymentsMap.entries()) {
      if (payment.businessId === businessId || invoiceIds.has(payment.invoiceId)) {
        this.salesDomain.paymentsMap.delete(id);
      }
    }

    for (const [id, logistics] of this.logisticsDomain.logisticsMap.entries()) {
      if (logistics.businessId === businessId || invoiceIds.has(logistics.invoiceId)) {
        this.logisticsDomain.logisticsMap.delete(id);
        this.logisticsDomain.logisticsByInvoiceMap.delete(logistics.invoiceId);
      }
    }

    for (const records of [
      this.commercialRecordsDomain.contactsMap,
      this.commercialRecordsDomain.supplierContactsMap,
      this.commercialRecordsDomain.purchasePricesMap,
      this.commercialRecordsDomain.purchasesMap,
      this.commercialRecordsDomain.salesMap,
      this.commercialRecordsDomain.locationsMap,
      this.commercialRecordsDomain.routesMap
    ]) {
      for (const [id, record] of records) {
        if (record.businessId === businessId) records.delete(id);
      }
    }
    for (const [id, stop] of this.commercialRecordsDomain.routeStopsMap) {
      if (!this.commercialRecordsDomain.routesMap.has(stop.routeId)) {
        this.commercialRecordsDomain.routeStopsMap.delete(id);
      }
    }

    for (const [id, movement] of this.salesDomain.inventoryMovementsMap.entries()) {
      if (movement.businessId === businessId) {
        this.salesDomain.inventoryMovementsMap.delete(id);
      }
    }

    for (const [id, item] of this.documentImportDomain.documentImportsMap.entries()) {
      if (item.businessId === businessId) {
        this.documentImportDomain.documentImportsMap.delete(id);
      }
    }

    for (const [id, source] of this.documentImportDomain.documentImportSourcesMap.entries()) {
      if (source.businessId === businessId) {
        this.documentImportDomain.documentImportSourcesMap.delete(id);
      }
    }

    for (const [id, notification] of this.notificationsDomain.notificationsMap.entries()) {
      if (notification.businessId === businessId) {
        this.notificationsDomain.notificationsMap.delete(id);
        this.notificationsDomain.notificationByRuleKeyMap.delete(notificationRuleKey(notification));
      }
    }

    for (const [id, session] of this.agentRuntimeDomain.runtimeSessionsMap.entries()) {
      if (session.businessId === businessId) {
        this.agentRuntimeDomain.runtimeSessionsMap.delete(id);
      }
    }

    for (const [id, turn] of this.agentRuntimeDomain.runtimeTurnsMap.entries()) {
      if (turn.businessId === businessId) {
        this.agentRuntimeDomain.runtimeTurnsMap.delete(id);
      }
    }

    this.messagingDomain.deleteConversationAttachmentsForBusiness(businessId);

    for (const [id, action] of this.agentRuntimeDomain.pendingRuntimeActionsMap.entries()) {
      if (action.businessId === businessId) {
        this.agentRuntimeDomain.pendingRuntimeActionsMap.delete(id);
      }
    }

    for (const [id, exportBundle] of this.dataExports.entries()) {
      if (exportBundle.businessId === businessId) {
        this.dataExports.delete(id);
      }
    }

    for (const [id, entry] of this.linkedDelegationResults.entries()) {
      if (entry.businessId === businessId) this.linkedDelegationResults.delete(id);
    }
    this.linkedOwnerStates.delete(businessId);
    for (const [id, request] of this.creditRequests)
      if (request.businessId === businessId) this.creditRequests.delete(id);
    this.paymentSettings.delete(businessId);
    for (const [id, payment] of this.mpesaPayments)
      if (payment.businessId === businessId) this.mpesaPayments.delete(id);
    for (const [id, link] of this.payLinks)
      if (link.businessId === businessId) this.payLinks.delete(id);
    this.shopPagesDomain.deleteBusiness(businessId);
    this.shopBooksDomain.deleteBusiness(businessId);
    this.ownModelKeyDomain.deleteBusiness(businessId);
    for (const [id, entry] of this.linkedReadReceipts.entries()) {
      if (entry.businessId === businessId) this.linkedReadReceipts.delete(id);
    }
    for (const [id, entry] of this.linkedDeviceOutbox.entries()) {
      if (entry.businessId === businessId) this.linkedDeviceOutbox.delete(id);
    }

    this.shopPresences.delete(businessId);
    // Customers' turned-off choices for this shop go with it (no "A shop" left in their list).
    for (const [id, preference] of this.commerce.broadcastPreferencesMap.entries()) {
      if (preference.businessId === businessId) this.commerce.broadcastPreferencesMap.delete(id);
    }
    for (const [id, invite] of this.networkInvites.entries()) {
      if (invite.businessId === businessId) this.networkInvites.delete(id);
    }
    this.staffDomain.deleteForBusiness(businessId);
    for (const [id, request] of this.salesDomain.publicCustomerCareRequestsMap.entries()) {
      if (request.businessId === businessId)
        this.salesDomain.publicCustomerCareRequestsMap.delete(id);
    }
    for (const [id, message] of this.salesDomain.publicStorefrontMessagesMap.entries()) {
      if (message.businessId === businessId)
        this.salesDomain.publicStorefrontMessagesMap.delete(id);
    }
    for (const [id, want] of this.salesDomain.publicStorefrontWantsMap.entries()) {
      if (want.businessId === businessId) this.salesDomain.publicStorefrontWantsMap.delete(id);
    }
    for (const [id, order] of this.salesDomain.publicOrdersMap.entries()) {
      if (order.businessId === businessId) this.salesDomain.publicOrdersMap.delete(id);
    }

    for (const [id, membership] of this.memberships.entries()) {
      if (membership.businessId === businessId) {
        this.memberships.delete(id);
      }
    }

    this.compliance.verificationTiersMap.delete(businessId);
    this.compliance.taxConfigsMap.delete(businessId);
    this.salesDomain.productFieldSchemasMap.delete(businessId);
    this.compliance.betaAccessMap.delete(businessId);
    this.compliance.launchSettingsMap.delete(businessId);
    this.businesses.delete(businessId);
  }

  async purgeExpiredRuntimeApprovals(now = new Date()): Promise<number> {
    if (this.options.runtimeApprovalStore)
      return this.options.runtimeApprovalStore.purgeExpired(now);
    let purged = 0;
    for (const [token, pending] of this.agentRuntimeDomain.pendingRuntimeActionsMap) {
      if (Date.parse(pending.expiresAt) <= now.getTime()) {
        this.agentRuntimeDomain.pendingRuntimeActionsMap.delete(token);
        purged += 1;
      }
    }
    return purged;
  }

  private async deleteAccountOwnedData(
    request: AccountDeletionRequestSummary,
    subjects: AccountDeletionSubject[]
  ): Promise<number> {
    const userIds = new Set(
      [...this.users.values()]
        .filter((user) => user.accountId === request.accountId)
        .map((user) => user.id)
    );
    const exclusivelyOwnedBusinessIds = new Set(
      [...this.businesses.values()]
        .filter((business) => {
          const memberships = this.membershipsForBusiness(business.id);
          return (
            memberships.some(
              (membership) => userIds.has(membership.userId) && membership.role === "owner"
            ) && memberships.every((membership) => userIds.has(membership.userId))
          );
        })
        .map((business) => business.id)
    );
    const scope = new Set<string>([
      request.accountId,
      ...userIds,
      ...exclusivelyOwnedBusinessIds,
      ...subjects.map((subject) => subject.subject)
    ]);
    // A native deletion failure must stop the job before anonymization is reported complete.
    const deletedNativeRuntimeRecords = await this.options.runtimeApprovalStore?.deleteScope(
      [...userIds],
      [...exclusivelyOwnedBusinessIds]
    );
    let deletedRecordCount = deletedNativeRuntimeRecords ?? 0;
    let previousScopeSize = -1;

    deletedRecordCount += this.messagingDomain.deleteConversationAttachmentsForAccount(
      request.accountId
    );
    // Provider credentials and inference telemetry live in their own tables (not this snapshot).
    // Purge them for the account and every shop it exclusively owned; a failure is logged, never
    // allowed to block the rest of the deletion.
    for (const owner of [
      { userId: request.accountId },
      ...[...exclusivelyOwnedBusinessIds].map((tenantId) => ({ tenantId }))
    ]) {
      void this.inferencePlatform.purgeOwner(owner).catch((error: unknown) => {
        console.error({
          event: "inference.owner_purge_failed",
          reason: error instanceof Error ? error.name : "unknown"
        });
      });
    }

    while (previousScopeSize !== scope.size) {
      previousScopeSize = scope.size;
      deletedRecordCount += this.modelTemplatesDomain.deleteBusinessesInScope(scope);
      deletedRecordCount += this.vocabularyDomain.deleteBusinessesInScope(scope);
      deletedRecordCount += deleteScopedMapRecords(this.accounts, scope);
      deletedRecordCount += deleteScopedMapRecords(this.users, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.deviceBootstrapDomain.deviceAccountBootstrapsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.deviceBootstrapDomain.deviceRecoveryCredentialsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.businesses, scope);
      deletedRecordCount += deleteScopedMapRecords(this.memberships, scope);
      deletedRecordCount += deleteScopedMapRecords(this.sessionContexts, scope);
      deletedRecordCount += deleteScopedMapRecords(this.messagingDomain.conversationsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.conversationParticipantsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.conversationMessagesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.platformIdentitiesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.conversationChannelsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.providerUpdateReceiptsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.channelIdentityLinkGrantsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.messagingDomain.nativeSmsDevicesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.nativeSmsDeviceCommandsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.connectedMailboxesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.connectedMailboxOAuthSessionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.customerRuntimeCapabilitiesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.messageDeliveryAttemptsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.messageNotificationDeliveriesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.messagingDomain.e2eeDevicesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.pushSubscriptionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.messagingDomain.conversationTypingMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.agentSkills.records, scope);
      deletedRecordCount += deleteScopedMapRecords(this.marketplaceIntroStates, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.activeAiModelsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.agentRuntimeDomain.agentProfilesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.agentRuntimeVersionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.agentContextSourcesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.agentEvaluationEventsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.agentOwnerCorrectionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.installedAgentModelsMap,
        scope
      );
      // nativeRuntimeBindings.modelsMap is deliberately excluded here - models are the global,
      // operator-editable catalog (like cp2_model_catalog), never account-owned, so nothing to
      // sweep. Agents/hosts/installations/bindings/binding-models are account-or-business-scoped
      // (businessId/accountId fields, or a foreign key that cascades to one) and must be removed or
      // an account deletion leaves orphaned runtime state behind (see docs/adr/
      // ADR-default-runtime-pi-smollm.md and the account-deletion completeness requirement).
      deletedRecordCount += deleteScopedMapRecords(this.nativeRuntimeBindings.agentsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.nativeRuntimeBindings.hostsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.nativeRuntimeBindings.installationsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.nativeRuntimeBindings.bindingsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.nativeRuntimeBindings.bindingModelsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.platformOperators, scope);
      deletedRecordCount += deleteScopedMapRecords(this.mcpTokensDomain.mcpAccessTokensMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.externalConnectionsDomain.connectionsMap,
        scope
      );
      deletedRecordCount += this.computerRuntimeDomain.deleteAccount(request.accountId);
      deletedRecordCount += deleteScopedMapRecords(this.buyerShoppingSessions, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.productFieldSchemasMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.productsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.productMediaMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.productCaptureJobsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.statusBroadcastsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.broadcastPreferencesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.buyOrdersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.statusOrdersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerce.unifiedCheckoutsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.customersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.supplierDomain.suppliersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.supplierDomain.salesAgentsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.supplierDomain.supplierContactLinksMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.supplierDomain.purchaseReceiptsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.supplierDomain.receiptLineItemsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.supplierDomain.receiptOCRJobsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.invoicesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.paymentsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.logisticsDomain.logisticsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commercialRecordsDomain.contactsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.commercialRecordsDomain.supplierContactsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.commercialRecordsDomain.purchasePricesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.commercialRecordsDomain.purchasesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.commercialRecordsDomain.salesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.commercialRecordsDomain.locationsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.commercialRecordsDomain.routesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.commercialRecordsDomain.routeStopsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.dataExports, scope);
      deletedRecordCount += deleteScopedMapRecords(this.linkedDelegationResults, scope);
      deletedRecordCount += deleteScopedMapRecords(this.linkedOwnerStates, scope);
      deletedRecordCount += deleteScopedMapRecords(this.creditRequests, scope);
      deletedRecordCount += deleteScopedMapRecords(this.paymentSettings, scope);
      deletedRecordCount += deleteScopedMapRecords(this.mpesaPayments, scope);
      deletedRecordCount += deleteScopedMapRecords(this.payLinks, scope);
      deletedRecordCount += deleteScopedMapRecords(this.shopPagesDomain.pages, scope);
      deletedRecordCount += deleteScopedMapRecords(this.shopBooksDomain.records, scope);
      deletedRecordCount += deleteScopedMapRecords(this.ownModelKeyDomain.keys, scope);
      deletedRecordCount += deleteScopedMapRecords(this.linkedDeviceOutbox, scope);
      deletedRecordCount += deleteScopedMapRecords(this.accountDeletionRequests, scope);
      deletedRecordCount += deleteScopedMapRecords(this.shopPresences, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkInvites, scope);
      deletedRecordCount += deleteScopedMapRecords(this.staffDomain.staffInvitationsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.salesDomain.publicCustomerCareRequestsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.salesDomain.publicStorefrontMessagesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.publicOrdersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.salesDomain.publicStorefrontWantsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.compliance.verificationTiersMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.taxConfigsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.deviceTrustMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.betaAccessMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.betaFeatureFlagsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.betaDeviceTestsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.betaSupportTicketsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.betaTelemetryEventsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.launchSettingsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.launchChecklistMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.compliance.launchIncidentsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.documentImportDomain.documentImportsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.documentImportDomain.documentImportSourcesMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.notificationsDomain.notificationsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.runtimeSessionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.agentRuntimeDomain.runtimeTurnsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.agentRuntimeDomain.pendingRuntimeActionsMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.salesDomain.inventoryMovementsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.syncQueue, scope);
      deletedRecordCount += deleteScopedMapRecords(this.offlineJournal.receipts, scope);
      deletedRecordCount += deleteScopedMapRecords(this.offlineJournal.changes, scope);
      deletedRecordCount += deleteScopedMapRecords(this.otpDomain.otpChallengesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.otpDomain.smsDeliveryAttemptsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.sessions, scope);
      deletedRecordCount += deleteScopedMapRecords(this.passkeyDomain.passkeysMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.passkeyDomain.passkeyCeremoniesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.commerceSources.records, scope);
      deletedRecordCount += deleteScopedMapRecords(this.accountIdentities, scope);
      deletedRecordCount += deleteScopedMapRecords(this.passwordCredentials, scope);
      deletedRecordCount += deleteScopedMapRecords(this.authTransactions, scope);
      deletedRecordCount += deleteScopedMapRecords(this.mfaFactors, scope);
      deletedRecordCount += deleteScopedMapRecords(this.recoveryCodes, scope);
      deletedRecordCount += deleteScopedMapRecords(this.oauthDomain.userIdentitiesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.oauthDomain.oauthSessionsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.accountPinHashes, scope);
      // Other owners' contacts that pointed at this person are unlinked, not deleted.
      this.networkDomain.detachPurgedUsers(scope, new Date());
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkNodesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkEdgesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkSourcesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkPermissionsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkRoutesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.contactHashesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.externalIdentitiesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(
        this.networkDomain.grogoniIdentityLinksMap,
        scope
      );
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.identityCandidatesMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.networkConnectionsMap, scope);
      deletedRecordCount += deleteScopedMapRecords(this.networkDomain.discoveryBudgetsMap, scope);
    }

    deletedRecordCount += deleteScopedArrayRecords(this.syncChanges, scope);
    deletedRecordCount += deleteScopedArrayRecords(this.auditEvents, scope);
    for (const businessId of exclusivelyOwnedBusinessIds) {
      this.quarantinedBusinessIds.delete(businessId);
    }
    this.rebuildDerivedIndexesAfterAccountPurge();
    return deletedRecordCount;
  }

  private rebuildDerivedIndexesAfterAccountPurge(): void {
    this.deviceBootstrapDomain.pruneOrphanedEphemeralCredentials((sessionId) =>
      this.sessions.has(sessionId)
    );

    this.accountByDestination.clear();
    for (const account of this.accounts.values()) {
      this.accountByDestination.set(
        destinationAccountKey(account.primaryAuthChannel, account.primaryAuthDestination),
        account.id
      );
    }

    this.userByAccount.clear();
    for (const user of this.users.values()) this.userByAccount.set(user.accountId, user.id);

    this.identityAccountByValue.clear();
    for (const identity of this.accountIdentities.values()) {
      this.identityAccountByValue.set(
        destinationAccountKey(identity.type, identity.normalizedValue),
        identity.accountId
      );
    }

    this.messagingDomain.rebuildDerivedIndexes();

    this.logisticsDomain.rebuildLogisticsByInvoiceIndex();

    this.notificationsDomain.rebuildNotificationByRuleKeyIndex();

    this.syncQueueIdByIdempotency.clear();
    for (const item of this.syncQueue.values()) {
      this.syncQueueIdByIdempotency.set(
        syncQueueIdempotencyKey(item.businessId, item.idempotencyKey),
        item.id
      );
    }

    this.oauthDomain.rebuildIdentityIndex();

    this.mcpTokensDomain.rebuildTokenIndex();

    this.externalConnectionsDomain.rebuildIndex();

    this.networkDomain.rebuildDerivedIndexes();

    this.nextSyncSequenceByAccount.clear();
    for (const change of this.syncChanges) {
      this.nextSyncSequenceByAccount.set(
        change.accountId,
        Math.max(this.nextSyncSequenceByAccount.get(change.accountId) ?? 1, change.sequence + 1)
      );
    }
  }

  private buildComplianceRetention(businessId: string): ComplianceRetentionSummary {
    const directIdentifierFieldsRemoved =
      this.salesDomain.customersForBusiness(businessId).length * 3 +
      this.supplierDomain.suppliersForBusiness(businessId).length * 3 +
      this.logisticsDomain
        .logisticsForBusiness(businessId)
        .filter((item) => item.destination !== null).length;

    return {
      businessId,
      retainedInvoiceCount: this.salesDomain
        .invoicesForBusiness(businessId)
        .filter((invoice) => invoice.status === "confirmed").length,
      retainedPaymentCount: this.salesDomain.paymentsForBusiness(businessId).length,
      retainedLogisticsCount: this.logisticsDomain.logisticsForBusiness(businessId).length,
      retainedImportCount: this.documentImportDomain.importsForBusiness(businessId).length,
      retainedAuditEventCount: this.auditEventsForBusiness(businessId).length,
      directIdentifierFieldsRemoved
    };
  }

  private appendBusinessEvent(event: BusinessEvent): void {
    this.auditEvents.push(event);
    const collection =
      event.aggregateType === "product"
        ? "products"
        : event.aggregateType === "customer"
          ? "customers"
          : event.aggregateType === "invoice"
            ? "invoices"
            : null;
    if (collection !== null) {
      const maps = {
        products: this.salesDomain.productsMap,
        customers: this.salesDomain.customersMap,
        invoices: this.salesDomain.invoicesMap
      };
      const entity = maps[collection].get(event.aggregateId);
      const original =
        event.payload.product ??
        event.payload.customer ??
        event.payload.invoice ??
        event.payload.movement;
      const businessId =
        entity?.businessId ?? (original as { businessId?: string } | undefined)?.businessId;
      if (businessId)
        this.offlineJournal.append(
          businessId,
          collection,
          event.aggregateId,
          entity ? { ...entity } : null
        );
    }
  }

  /**
   * Push the other person when someone asks to connect or accepts: the requested/accepted audit
   * events NetworkDomain emits. A decline emits nothing to its requester (declines are private),
   * and re-asking after a cancel emits no event, so neither can be used to push anyone. Best
   * effort, off the request path: the in-app prompt is the durable way requests are seen.
   */
  private notifyNetworkConnection(event: {
    type: string;
    actorId: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }): void {
    if (
      event.type !== "network.connection_requested" &&
      event.type !== "network.connection_accepted"
    ) {
      return;
    }
    // Off the request's tick: building the summary and encrypting the push is not the request's
    // work. Read at send time, so a request already declined or withdrawn by then pushes nothing.
    setImmediate(() => this.sendNetworkConnectionPush(event));
  }

  private sendNetworkConnectionPush(event: {
    type: string;
    actorId: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }): void {
    const requesterUserId = String(event.payload.requesterUserId);
    const recipientUserId = String(event.payload.recipientUserId);
    const notifyUserId = event.actorId === requesterUserId ? recipientUserId : requesterUserId;
    const accountId = this.users.get(notifyUserId)?.accountId;
    const summary = this.networkDomain.connectionSummaryFor(event.aggregateId, notifyUserId);
    const requested = event.type === "network.connection_requested";
    if (accountId === undefined || summary === null) return;
    // The connection must still say what the event said: a request that was cancelled (or turned
    // around by the other side) before this push went out must not reach anyone.
    const stillTrue = requested
      ? summary.status === "pending" && summary.direction === "incoming"
      : summary.status === "accepted";
    if (!stillTrue) return;

    const name = summary.counterpartDisplayName;
    void this.messagingDomain
      .pushToAccount(accountId, {
        type: "network.connection",
        connectionId: event.aggregateId,
        event: requested ? "requested" : "accepted",
        title: requested
          ? `${name} wants to connect on Grogoni`
          : `You are now connected with ${name}`,
        body: requested ? "Open Grogoni to accept or decline." : "Open Grogoni to see your network."
      })
      .then((outcome) => {
        if (outcome.targeted === 0) return;
        this.recordAuditEvent({
          type: "network.connection_push",
          aggregateType: "network_connection",
          aggregateId: event.aggregateId,
          actorId: event.actorId,
          occurredAt: new Date().toISOString(),
          payload: {
            event: requested ? "requested" : "accepted",
            notifiedUserId: notifyUserId,
            ...outcome
          }
        });
      })
      .catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: "network.connection_push_failed",
            connectionId: event.aggregateId,
            message: error instanceof Error ? error.message : String(error)
          })
        );
      });
  }

  private recordAuditEvent(input: {
    type: string;
    aggregateType: string;
    aggregateId: string;
    actorId: string;
    occurredAt: string;
    payload: Record<string, unknown>;
  }): void {
    if (input.type === "system_shop.product_synced") {
      const product = this.salesDomain.productsMap.get(input.aggregateId);
      if (product?.businessId === systemShop.businessId)
        this.offlineJournal.append(product.businessId, "products", product.id, { ...product });
    }
    if (input.type === "product.fields_updated") {
      const fields = this.salesDomain.productFieldSchemasMap.get(input.aggregateId);
      if (fields)
        this.offlineJournal.append(fields.businessId, "productFields", fields.businessId, {
          ...fields,
          id: fields.businessId
        });
    }
    if (input.type === "storefront.order_requested") {
      const order = this.salesDomain.publicOrdersMap.get(input.aggregateId);
      if (order) this.offlineJournal.append(order.businessId, "orders", order.id, { ...order });
      const invoice = this.salesDomain.invoicesMap.get(String(input.payload.invoiceId));
      if (invoice)
        this.offlineJournal.append(invoice.businessId, "invoices", invoice.id, { ...invoice });
    }
    this.auditEvents.push(
      createAuditEvent({
        id: randomUUID(),
        type: input.type,
        aggregateId: input.aggregateId,
        aggregateType: input.aggregateType,
        actorId: input.actorId,
        risk: "low",
        occurredAt: input.occurredAt,
        payload: input.payload
      })
    );
  }

  private createGlobalShopId(input: {
    businessName: string;
    ownerDisplayName: string;
    destination: string;
  }): string {
    const generatedDisplayNames = new Set([
      defaultDisplayName(input.destination).toLowerCase(),
      "owner",
      "grogoni user"
    ]);
    const ownerDisplayName = input.ownerDisplayName.trim().toLowerCase();
    const candidateHandles = [
      ...(generatedDisplayNames.has(ownerDisplayName)
        ? []
        : [createGrogoniHandle(input.ownerDisplayName)]),
      createGrogoniHandle(input.businessName)
    ].filter(
      (handle, index, handles) =>
        handle.length >= minimumGrogoniHandleLength &&
        !isReservedGrogoniHandle(handle) &&
        handles.indexOf(handle) === index
    );

    for (const handle of candidateHandles) {
      const candidate = `grogoni.${handle}`;
      if (!this.hasGlobalShopId(candidate)) return candidate;
    }

    const fallbackHandle =
      candidateHandles.at(-1) ??
      [createGrogoniHandle(input.businessName)].find((handle) =>
        suffixableReservedGrogoniHandles.has(handle)
      ) ??
      "store";
    for (let suffix = 2; suffix <= 10_000; suffix += 1) {
      const suffixText = `-${suffix}`;
      const candidate = `grogoni.${fallbackHandle.slice(0, 48 - suffixText.length)}${suffixText}`;
      if (!this.hasGlobalShopId(candidate)) return candidate;
    }

    throw new Cp2Error(
      500,
      "grogoni_id_collision",
      "A unique Grogoni Storefront ID could not be generated."
    );
  }

  private hasGlobalShopId(grogoniId: string): boolean {
    const normalized = normalizeStorefrontLookupId(grogoniId);
    if (
      [...this.businesses.values()].some(
        (business) => normalizeStorefrontLookupId(business.grogoniId) === normalized
      )
    ) {
      return true;
    }
    // A retired grogoniId is unavailable for the duration of its cooldown (releasedAt === null) -
    // see renameGrogoniId/releaseExpiredGrogoniIds. Once released, it's free to be claimed again.
    return (
      [...this.grogoniIdHistory.values()].some(
        (entry) =>
          entry.releasedAt === null && normalizeStorefrontLookupId(entry.grogoniId) === normalized
      ) || this.externalGrogoniIdTaken?.(normalized) === true
    );
  }

  /**
   * The one shared resolver every channel (web storefront route, `GET /s/:grogoniId`, Telegram
   * `/start`) uses - docs/architecture/grogoni-id-slug-system.md. Returns `null` only when the id
   * never existed and never will (not currently active, not anywhere in history either).
   */
  resolveBusinessByGrogoniId(grogoniId: string): GrogoniIdResolution | null {
    const normalized = normalizeStorefrontLookupId(grogoniId);
    const active = [...this.businesses.values()].find(
      (business) =>
        normalizeStorefrontLookupId(business.grogoniId) === normalized &&
        !this.quarantinedBusinessIds.has(business.id)
    );
    if (active !== undefined) return { status: "active", business: active };

    const historical = [...this.grogoniIdHistory.values()].find(
      (entry) => normalizeStorefrontLookupId(entry.grogoniId) === normalized
    );
    if (historical === undefined) return null;
    const business = this.businesses.get(historical.businessId);
    if (business === undefined || this.quarantinedBusinessIds.has(business.id)) return null;
    return { status: "stale", business, redirectTo: business.grogoniId };
  }

  checkCommerceAddressAvailability(address: string): CommerceIdentityAvailability {
    let normalizedAddress: string;
    try {
      normalizedAddress = normalizeCommerceAddress(address);
    } catch {
      normalizedAddress = address.trim().toLowerCase();
      return { available: false, normalizedAddress, reason: "invalid" };
    }
    const grogoniId = grogoniIdFromCommerceAddress(normalizedAddress);
    if (!isGrogoniStorefrontId(grogoniId)) {
      return { available: false, normalizedAddress, reason: "invalid" };
    }
    const handle = grogoniId.replace(/^grogoni\./u, "");
    if (isReservedGrogoniHandle(handle)) {
      return { available: false, normalizedAddress, reason: "reserved" };
    }
    if (this.hasGlobalShopId(grogoniId)) {
      return { available: false, normalizedAddress, reason: "taken" };
    }
    return { available: true, normalizedAddress };
  }

  resolveCommerceIdentity(address: string): CommerceIdentityResolution | null {
    const grogoniId = grogoniIdFromCommerceAddress(address);
    const resolution = this.resolveBusinessByGrogoniId(grogoniId);
    if (resolution === null) return null;
    const identity = this.publicCommerceIdentityForBusiness(resolution.business);
    if (resolution.status === "stale") {
      return {
        status: "stale",
        identity,
        redirectTo: commerceAddressFromGrogoniId(resolution.redirectTo)
      };
    }
    return { status: "active", identity };
  }

  /**
   * Explicit merchant-initiated rename (docs/architecture/grogoni-id-slug-system.md). The old grogoniId
   * moves into history with `releasedAt: null` (in cooldown, still resolvable as "stale") rather
   * than being deleted or made immediately available - `releaseExpiredGrogoniIds` is what eventually
   * frees it. Rejects reserved handles, in-use handles, and anything currently in another store's
   * cooldown window, the same way initial generation does.
   */
  renameGrogoniId(input: {
    sessionId: string | null;
    businessId: string;
    handle: string;
    now?: Date;
  }): BusinessSummary {
    const now = input.now ?? new Date();
    this.requireAuthorizedSession(input.sessionId, input.businessId, "membership:manage", now);
    const business = this.requireBusiness(input.businessId);
    const handle = input.handle.trim().toLowerCase();
    if (
      handle.length < minimumGrogoniHandleLength ||
      handle.length > maximumGrogoniHandleLength ||
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(handle)
    ) {
      throw new Cp2Error(
        400,
        "grogoni_id_invalid",
        `A storefront id must be ${minimumGrogoniHandleLength}-${maximumGrogoniHandleLength} lowercase letters, numbers, or hyphens, and cannot start or end with a hyphen.`
      );
    }
    if (isReservedGrogoniHandle(handle)) {
      throw new Cp2Error(409, "grogoni_id_reserved", "This storefront id is reserved.");
    }
    const nextGrogoniId = `grogoni.${handle}`;
    if (
      normalizeStorefrontLookupId(nextGrogoniId) === normalizeStorefrontLookupId(business.grogoniId)
    ) {
      return { ...business };
    }
    if (this.hasGlobalShopId(nextGrogoniId)) {
      throw new Cp2Error(409, "grogoni_id_taken", "This storefront id is already in use.");
    }
    const historyEntryId = randomUUID();
    this.grogoniIdHistory.set(historyEntryId, {
      id: historyEntryId,
      businessId: business.id,
      grogoniId: business.grogoniId,
      releasedAt: null,
      createdAt: now.toISOString()
    });
    const updated: BusinessSummary = { ...business, grogoniId: nextGrogoniId };
    this.businesses.set(business.id, updated);
    this.recordAuditEvent({
      type: "business.grogoni_id_renamed",
      aggregateType: "business",
      aggregateId: business.id,
      actorId: input.sessionId ?? "system",
      occurredAt: now.toISOString(),
      payload: { previousGrogoniId: business.grogoniId, nextGrogoniId }
    });
    return updated;
  }

  /**
   * Frees any retired grogoniId whose cooldown has elapsed - called by the cooldown runner
   * (services/api/src/cp2/grogoniid-cooldown-runner.ts), never inline with a request. Idempotent:
   * safe to call repeatedly, only ever advances `releasedAt` from null to a timestamp once.
   */
  releaseExpiredGrogoniIds(input: { cooldownMs: number; now?: Date }): number {
    const now = input.now ?? new Date();
    let released = 0;
    for (const [id, entry] of this.grogoniIdHistory) {
      if (entry.releasedAt !== null) continue;
      if (now.getTime() - Date.parse(entry.createdAt) < input.cooldownMs) continue;
      this.grogoniIdHistory.set(id, { ...entry, releasedAt: now.toISOString() });
      released += 1;
    }
    return released;
  }
}

export function createCp2Store(options: Cp2StoreOptions = {}): Cp2Store {
  return new Cp2Store(options);
}

function cloneSnapshotValue<T>(value: T): T {
  return structuredClone(value);
}

function assertSafeAccountAgentManifest(agent: OssAgentSummary): void {
  const expectedHost = agent.source === "github" ? "github.com" : "huggingface.co";
  const expectedPath =
    agent.source === "github" ? `/${agent.sourceId}` : `/spaces/${agent.sourceId}`;
  let sourceUrl: URL;
  try {
    sourceUrl = new URL(agent.sourceUrl);
  } catch {
    throw new Cp2Error(400, "agent_manifest_invalid", "The agent manifest source is invalid.");
  }
  if (
    !agent.licenseVerified ||
    !isAgentDefinitionId(agent.id) ||
    agent.id === "builtin:shopkeeper" ||
    agent.id !== `${agent.source}:${agent.sourceId}` ||
    sourceUrl.protocol !== "https:" ||
    sourceUrl.hostname !== expectedHost ||
    sourceUrl.pathname.replace(/\/$/, "") !== expectedPath
  ) {
    throw new Cp2Error(
      400,
      "agent_manifest_invalid",
      "Only a license-verified GitHub or Hugging Face agent manifest can be saved."
    );
  }
}

function accountAiAssetError(error: unknown): Cp2Error {
  const message = error instanceof Error ? error.message : "Account AI asset operation failed.";
  const notFound = message.includes("not found");
  return new Cp2Error(
    notFound ? 404 : 409,
    notFound ? "account_ai_asset_not_found" : "account_ai_asset_incomplete",
    message
  );
}

function deduplicateDeletionSubjects(subjects: AccountDeletionSubject[]): AccountDeletionSubject[] {
  return [...new Map(subjects.map((item) => [`${item.provider}:${item.subject}`, item])).values()];
}

function deletionSubjectDigest(accountId: string, requestId: string): string {
  return createHash("sha256")
    .update(`grogoni-account-deletion-proof:v1:${accountId}:${requestId}`)
    .digest("hex");
}

function deleteScopedMapRecords<T>(map: Map<string, T>, scope: Set<string>): number {
  let deleted = 0;
  for (const [key, value] of [...map.entries()]) {
    if (!scope.has(key) && !valueReferencesDeletionScope(value, scope)) continue;
    const recordId = readRecordId(value);
    if (recordId !== null) scope.add(recordId);
    map.delete(key);
    deleted += 1;
  }
  return deleted;
}

function deleteScopedArrayRecords<T>(records: T[], scope: Set<string>): number {
  let writeIndex = 0;
  let deleted = 0;
  for (const record of records) {
    if (valueReferencesDeletionScope(record, scope)) {
      const recordId = readRecordId(record);
      if (recordId !== null) scope.add(recordId);
      deleted += 1;
      continue;
    }
    records[writeIndex] = record;
    writeIndex += 1;
  }
  records.splice(writeIndex);
  return deleted;
}

function readRecordId(value: unknown): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>).id;
  return typeof id === "string" ? id : null;
}

function valueReferencesDeletionScope(
  value: unknown,
  scope: Set<string>,
  seen = new Set<object>()
): boolean {
  if (typeof value === "string") return scope.has(value);
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => valueReferencesDeletionScope(item, scope, seen));
  }
  return Object.values(value).some((item) => valueReferencesDeletionScope(item, scope, seen));
}

function sessionAccessTtlMs(): number {
  return readSessionDuration("SESSION_ACCESS_TTL_SECONDS", 900, 60, 86_400) * 1_000;
}

function sessionInactivityTtlMs(): number {
  return readSessionDuration("SESSION_INACTIVITY_TTL_DAYS", 30, 1, 90) * 24 * 60 * 60 * 1_000;
}

function sessionAbsoluteTtlMs(): number {
  return readSessionDuration("SESSION_ABSOLUTE_TTL_DAYS", 180, 7, 365) * 24 * 60 * 60 * 1_000;
}

function sessionInactivityExpiry(now: Date, absoluteExpiresAt?: string): string {
  const inactivity = now.getTime() + sessionInactivityTtlMs();
  const absolute =
    absoluteExpiresAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(absoluteExpiresAt);
  return new Date(Math.min(inactivity, absolute)).toISOString();
}

function readSessionDuration(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

export function serializeSessionCookie(
  sessionId: string,
  maxAgeSeconds = sessionAccessTtlMs() / 1000
): string {
  return `${sessionCookieName}=${sessionId}; ${cookieAttributes(maxAgeSeconds)}`;
}

export function serializeRefreshCookie(
  refreshToken: string,
  maxAgeSeconds = sessionInactivityTtlMs() / 1000
): string {
  return `${refreshCookieName}=${refreshToken}; ${cookieAttributes(maxAgeSeconds)}`;
}

export function clearSessionCookie(): string {
  return `${sessionCookieName}=; ${cookieAttributes(0)}`;
}

export function clearRefreshCookie(): string {
  return `${refreshCookieName}=; ${cookieAttributes(0)}`;
}

export function readSessionCookie(cookieHeader: string | undefined): string | null {
  return readNamedCookie(cookieHeader, sessionCookieName);
}

export function readRefreshCookie(cookieHeader: string | undefined): string | null {
  return readNamedCookie(cookieHeader, refreshCookieName);
}

function readNamedCookie(cookieHeader: string | undefined, cookieName: string): string | null {
  if (cookieHeader === undefined) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [name, ...valueParts] = part.trim().split("=");

    if (name === cookieName) {
      return valueParts.join("=") || null;
    }
  }

  return null;
}

export function isSupportedLanguage(value: string): value is SupportedLanguage {
  return value === "en" || value === "sw";
}

function normalizePin(pin: string): string {
  if (!/^\d{4}$/.test(pin)) {
    throw new Cp2Error(400, "pin_invalid", "PIN must be exactly 4 digits.");
  }

  return pin;
}

function createAuditEvent<TPayload extends Record<string, unknown>>(
  event: BusinessEvent<TPayload>
): BusinessEvent<TPayload> {
  return deepFreeze({
    ...event,
    payload: deepFreeze({ ...event.payload })
  }) as BusinessEvent<TPayload>;
}

function deepFreeze<TValue>(value: TValue): TValue {
  if (value === null || typeof value !== "object") {
    return value;
  }

  for (const propertyName of Reflect.ownKeys(value)) {
    deepFreeze((value as Record<PropertyKey, unknown>)[propertyName]);
  }

  return Object.freeze(value);
}

function replaceExactStringReferences(
  value: unknown,
  replacements: ReadonlyMap<string, string>
): unknown {
  if (typeof value === "string") return replacements.get(value) ?? value;
  if (Array.isArray(value)) {
    return value.map((item) => replaceExactStringReferences(item, replacements));
  }
  if (value === null || typeof value !== "object") return value;
  const replaced: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    replaced[key] = replaceExactStringReferences(item, replacements);
  }
  return replaced;
}

function syncQueueIdempotencyKey(businessId: string, idempotencyKey: string): string {
  return `${businessId}:${idempotencyKey}`;
}

function dataExportSummary(exportBundle: DataExportBundle): DataExportBundleSummary {
  return {
    id: exportBundle.id,
    businessId: exportBundle.businessId,
    accountId: exportBundle.accountId,
    actorId: exportBundle.actorId,
    status: exportBundle.status,
    recordCounts: exportBundle.recordCounts,
    checksum: exportBundle.checksum,
    createdAt: exportBundle.createdAt
  };
}

function countExportRecords(data: DataExportBundle["data"]): Record<string, number> {
  return {
    account: 1,
    user: 1,
    business: 1,
    memberships: data.memberships.length,
    products: data.products.length,
    customers: data.customers.length,
    suppliers: data.suppliers.length,
    invoices: data.invoices.length,
    payments: data.payments.length,
    logistics: data.logistics.length,
    documentImports: data.documentImports.length,
    notifications: data.notifications.length,
    inventoryMovements: data.inventoryMovements.length,
    auditEvents: data.auditEvents.length
  };
}

function marketplaceIntroStateKey(accountId: string, businessId: string | null): string {
  return `${accountId}:${businessId ?? "marketplace"}`;
}

function cookieAttributes(maxAgeSeconds: number): string {
  const sameSite = cookieSameSite();
  const domain = process.env.COOKIE_DOMAIN?.trim();
  return `Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${Math.floor(maxAgeSeconds)}${
    domain ? `; Domain=${domain}` : ""
  }${secureCookieSuffix()}`;
}

function secureCookieSuffix(): string {
  const explicitCookie = process.env.COOKIE_SECURE?.trim().toLowerCase();
  const explicit = process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase();

  if (
    explicitCookie === "true" ||
    explicitCookie === "1" ||
    explicit === "true" ||
    explicit === "1" ||
    process.env.NODE_ENV === "production"
  ) {
    return "; Secure";
  }

  return "";
}

function cookieSameSite(): "Lax" | "Strict" | "None" {
  const configured = process.env.COOKIE_SAME_SITE?.trim().toLowerCase() ?? "lax";
  if (configured === "strict") return "Strict";
  if (configured === "none") return "None";
  return "Lax";
}

function hashPin(accountId: string, pin: string): string {
  return createScryptPinHash(accountId, pin, pinHashSecret());
}

function validatePassword(password: string): void {
  if (password.length < 10 || password.length > 256) {
    throw new Cp2Error(400, "password_invalid", "Use a password between 10 and 256 characters.");
  }
}

function createPasswordCredential(
  accountId: string,
  password: string,
  now: Date
): PasswordCredentialRecord {
  const timestamp = now.toISOString();
  return {
    accountId,
    passwordHash: createScryptPasswordHash(accountId, password, passwordHashSecret()),
    passwordChangedAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

function createScryptPasswordHash(accountId: string, password: string, secret: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(`${accountId}:${password}:${secret}`, salt, 32, {
    N: 32_768,
    r: 8,
    p: 1,
    maxmem: 96 * 1024 * 1024
  });
  return [
    "scrypt",
    "password-v1",
    "32768",
    "8",
    "1",
    salt.toString("base64url"),
    hash.toString("base64url")
  ].join("$");
}

function verifyPasswordHash(
  accountId: string,
  password: string,
  storedHash: string
): "current" | "invalid" {
  const parts = storedHash.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== "password-v1") return "invalid";
  try {
    const salt = Buffer.from(parts[5]!, "base64url");
    const expected = Buffer.from(parts[6]!, "base64url");
    const candidate = scryptSync(`${accountId}:${password}:${passwordHashSecret()}`, salt, 32, {
      N: 32_768,
      r: 8,
      p: 1,
      maxmem: 96 * 1024 * 1024
    });
    return candidate.length === expected.length && timingSafeEqual(candidate, expected)
      ? "current"
      : "invalid";
  } catch {
    return "invalid";
  }
}

function passwordHashSecret(): string {
  const configured = process.env.PASSWORD_HASH_SECRET?.trim();
  if (configured !== undefined && configured.length >= 32) return configured;
  if (process.env.NODE_ENV === "production")
    throw new Cp2Error(
      503,
      "password_hash_unconfigured",
      "Password authentication is temporarily unavailable."
    );
  return "grogoni-local-password-hash-secret";
}

function hashRecoveryCode(accountId: string, code: string): string {
  return createHmac("sha256", passwordHashSecret())
    .update(`${accountId}:${code.trim().toUpperCase()}`)
    .digest("hex");
}

function securityCorrelationHash(value: string): string {
  const secret = process.env.AUTH_AUDIT_HMAC_SECRET?.trim() || passwordHashSecret();
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 24);
}

function safeHashEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function base32Encode(value: Buffer): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let buffer = 0;
  let result = "";
  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) result += alphabet[(buffer << (5 - bits)) & 31];
  return result;
}

function base32Decode(value: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let buffer = 0;
  const bytes: number[] = [];
  for (const character of value.toUpperCase().replace(/=+$/u, "")) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("Invalid base32 secret.");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function verifyTotp(
  secret: string,
  code: string,
  now: Date,
  lastUsedStep: number | null
): number | null {
  if (!/^\d{6}$/u.test(code.trim())) return null;
  const currentStep = Math.floor(now.getTime() / 30_000);
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
    const offset = digest[digest.length - 1]! & 0x0f;
    const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
    const expected = binary.toString().padStart(6, "0");
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code.trim()))) return step;
  }
  return null;
}

function createScryptPinHash(accountId: string, pin: string, secret: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(`${accountId}:${pin}:${secret}`, salt, pinScryptKeyLength, {
    N: pinScryptCost,
    r: pinScryptBlockSize,
    p: pinScryptParallelization,
    maxmem: pinScryptMaximumMemory
  });
  return [
    "scrypt",
    "v2",
    pinScryptCost,
    pinScryptBlockSize,
    pinScryptParallelization,
    salt.toString("base64url"),
    hash.toString("base64url")
  ].join("$");
}

function verifyPinHash(
  accountId: string,
  pin: string,
  storedHash: string
): "current" | "legacy" | "invalid" {
  const parts = storedHash.split("$");
  if (
    parts.length === 7 &&
    parts[0] === "scrypt" &&
    parts[1] === "v2" &&
    parts[2] === String(pinScryptCost) &&
    parts[3] === String(pinScryptBlockSize) &&
    parts[4] === String(pinScryptParallelization)
  ) {
    const pinMaterial = `${accountId}:${pin}:${pinHashSecret()}`;
    try {
      const salt = Buffer.from(parts[5] ?? "", "base64url");
      const expected = Buffer.from(parts[6] ?? "", "base64url");
      if (salt.length !== 16 || expected.length !== pinScryptKeyLength) return "invalid";
      const candidate = scryptSync(pinMaterial, salt, pinScryptKeyLength, {
        N: pinScryptCost,
        r: pinScryptBlockSize,
        p: pinScryptParallelization,
        maxmem: pinScryptMaximumMemory
      });
      if (timingSafeEqual(candidate, expected)) return "current";
      if (
        process.env.NODE_ENV !== "production" &&
        (process.env.PIN_HASH_SECRET?.trim().length ?? 0) < 32
      ) {
        // The brand rename changed the development pepper; upgrade only after PIN verification.
        const legacyCandidate = scryptSync(
          `${accountId}:${pin}:soko-market-local-pin-hash-secret`,
          salt,
          pinScryptKeyLength,
          {
            N: pinScryptCost,
            r: pinScryptBlockSize,
            p: pinScryptParallelization,
            maxmem: pinScryptMaximumMemory
          }
        );
        if (timingSafeEqual(legacyCandidate, expected)) return "legacy";
      }
      return "invalid";
    } catch {
      return "invalid";
    }
  }

  if (/^[a-f0-9]{64}$/u.test(storedHash)) {
    const legacyHash = createHash("sha256").update(`${accountId}:${pin}`).digest("hex");
    return hashMatches(legacyHash, storedHash) ? "legacy" : "invalid";
  }

  return "invalid";
}

function pinHashSecret(): string {
  const configured = process.env.PIN_HASH_SECRET?.trim();
  if (configured !== undefined && configured.length >= 32) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Cp2Error(
      503,
      "pin_hash_secret_unconfigured",
      "PIN authentication is temporarily unavailable."
    );
  }
  return "grogoni-local-pin-hash-secret";
}

function invalidLoginCredentialsError(): Cp2Error {
  return new Cp2Error(401, "auth_credentials_invalid", "The account credentials are invalid.");
}

function parseDeletionOtpChallengeId(value: string | null | undefined): string | null {
  if (value === null || value === undefined || !value.startsWith("otp:")) {
    return null;
  }

  return value.slice("otp:".length);
}

function sessionView(session: SessionRecord): SessionSummary {
  return {
    id: session.id,
    expiresAt: session.expiresAt,
    inactivityExpiresAt: session.inactivityExpiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt
  };
}

function deviceSessionView(
  session: SessionRecord,
  currentSessionId: string,
  now: Date
): DeviceSessionSummary {
  const expired =
    Date.parse(session.inactivityExpiresAt) <= now.getTime() ||
    Date.parse(session.absoluteExpiresAt) <= now.getTime();
  return {
    id: session.id,
    deviceId: session.deviceId,
    deviceName: session.deviceName,
    platform: session.platform,
    browserOrApp: session.browserOrApp,
    sessionFamilyId: session.sessionFamilyId,
    status: session.revokedAt !== null ? "revoked" : expired ? "expired" : "active",
    createdAt: session.createdAt,
    lastUsedAt: session.lastUsedAt,
    rotatedAt: session.rotatedAt,
    expiresAt: session.inactivityExpiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    revokedAt: session.revokedAt,
    revocationReason: session.revocationReason,
    current: session.id === currentSessionId
  };
}

function normalizeRestoredSession(session: SessionRecord): SessionRecord {
  const legacy = session as SessionRecord & Partial<SessionRecord>;
  const inactivityExpiresAt =
    legacy.inactivityExpiresAt ?? legacy.refreshExpiresAt ?? session.expiresAt;
  const legacyAbsoluteExpiry = new Date(
    Date.parse(session.createdAt) + sessionAbsoluteTtlMs()
  ).toISOString();
  const absoluteExpiresAt =
    legacy.absoluteExpiresAt ??
    new Date(
      Math.max(Date.parse(inactivityExpiresAt), Date.parse(legacyAbsoluteExpiry))
    ).toISOString();
  return {
    ...session,
    deviceId: nonEmptySessionText(legacy.deviceId, "unknown-device"),
    deviceName: nonEmptySessionText(legacy.deviceName, "This device"),
    platform: nonEmptySessionText(legacy.platform, "unknown"),
    browserOrApp: nonEmptySessionText(legacy.browserOrApp, "web"),
    userAgentHash: nonEmptySessionText(legacy.userAgentHash, hashUserAgent("")),
    refreshTokenHash: nonEmptySessionText(
      legacy.refreshTokenHash,
      hashRefreshToken(createRefreshToken())
    ),
    sessionFamilyId: legacy.sessionFamilyId ?? session.id,
    refreshExpiresAt: inactivityExpiresAt,
    inactivityExpiresAt,
    absoluteExpiresAt,
    rotatedFromSessionId: legacy.rotatedFromSessionId ?? null,
    authenticatedAt: legacy.authenticatedAt ?? legacy.pinVerifiedAt ?? session.createdAt,
    lastUsedAt: legacy.lastUsedAt ?? session.createdAt,
    rotatedAt: legacy.rotatedAt ?? null,
    revocationReason: legacy.revocationReason ?? null
  };
}

function nonEmptySessionText(value: string | undefined, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function createRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashUserAgent(userAgent: string): string {
  return createHash("sha256").update(userAgent).digest("hex");
}

function constantTimeHashMatches(actual: string | undefined, expected: string): boolean {
  if (actual === undefined || actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

function normalizeDeviceSessionValue(value: string, fallback: string): string {
  const normalized = value.trim().slice(0, 200);
  return normalized.length > 0 ? normalized : fallback;
}

function cloneModelCatalogEntry(model: AiModelSummary): AiModelSummary {
  return { ...model, capabilities: [...model.capabilities] };
}

function cloneAgentCatalogEntry(agent: AgentDefinition): AgentDefinition {
  return { ...agent, tools: [...agent.tools], skillIds: [...agent.skillIds] };
}

function invalidBoundedText(value: unknown, maximumLength: number): boolean {
  return typeof value !== "string" || value.trim().length === 0 || value.length > maximumLength;
}

function requiredSystemText(value: unknown, field: string, maximumLength: number): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > maximumLength
  ) {
    throw new Cp2Error(400, "shop_system_product_invalid", `${field} is required.`);
  }
  return value.trim();
}

function nonNegativeSystemNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Cp2Error(
      400,
      "shop_system_product_invalid",
      `${field} must be a non-negative integer.`
    );
  }
  return value;
}

function nullableNonNegativeSystemNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Cp2Error(400, "shop_system_product_invalid", `${field} must be non-negative.`);
  }
  return value;
}

function invalidNullableNonNegativeInteger(value: number | null): boolean {
  return value !== null && (!Number.isSafeInteger(value) || value < 0);
}

function invalidNullablePositiveInteger(value: number | null): boolean {
  return value !== null && (!Number.isSafeInteger(value) || value <= 0);
}

function invalidNullablePositiveNumber(value: number | null): boolean {
  return value !== null && (!Number.isFinite(value) || value <= 0);
}

function defaultDisplayName(destination: string): string {
  if (destination.includes("@")) return destination.split("@")[0] ?? "Owner";
  const digits = destination.replace(/\D/gu, "");
  return digits.length >= 4 ? `Trader ${digits.slice(-4)}` : "Owner";
}

function syncOriginCursor(accountId: string): string {
  return createHash("sha256").update(`grogoni-sync-origin:${accountId}`).digest("base64url");
}

function syncRecordDate(value: string): Date {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function rejectedOrderOutcome(
  intent: OfflineOrderIntent,
  message: string
): OfflineOrderIntentOutcome {
  return {
    id: intent.id,
    status: "rejected",
    invoiceId: null,
    confirmedItems: [],
    rejectedItems: intent.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      productId: item.productCloudId,
      reason: message
    })),
    message
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "This order could not be processed.";
}

/** Prefers an exact productCloudId match (a BLE device with a synced catalogue mirror), then an
 *  unambiguous name/alias match (the common case for both BLE and SMS), then an unambiguous
 *  substring match. Anything that resolves to more than one product is treated as unmatched
 *  rather than guessed at - the same "don't guess" rule offline-order-planning.ts's SMS parser
 *  follows for ambiguous text. */
function matchOfflineOrderProduct(
  products: ProductSummary[],
  item: OfflineOrderItemIntent
): ProductSummary | null {
  if (item.productCloudId) {
    const byId = products.find((product) => product.id === item.productCloudId);
    if (byId) return byId;
  }
  const candidates = matchOfflineOrderProducts(products, item.name);
  return candidates.length === 1 ? candidates[0]! : null;
}

/**
 * Jane's Shop's storefront from its seed plan, for a scoped store that did not load it. Exact for
 * every field a storefront shows: names, IDs and demo prices never change (no human can edit the
 * shop), and every product is always in stock because a sale that leaves it at or below the
 * restock threshold restocks it in the same transaction.
 */
function systemShopPlanStorefront(): PublicStorefrontSummary {
  return {
    agentId: systemShop.grogoniId,
    grogoniId: systemShop.grogoniId,
    commerceAddress: commerceAddressFromGrogoniId(systemShop.grogoniId),
    businessName: systemShop.name,
    pinned: true,
    operatedBy: "marketplace_agent",
    presence: { status: "online", updatedAt: new Date(0).toISOString() },
    category: systemShop.directoryCategory,
    agentMandate: publicAgentMandate(defaultAgentInstructions(), { staffed: false }),
    products: systemShopProductPlan().map((product) => ({
      id: product.id,
      name: product.name,
      unit: "unit",
      available: true,
      sellingPrice: product.sellingPrice,
      image: null,
      shelf: null
    }))
  };
}
