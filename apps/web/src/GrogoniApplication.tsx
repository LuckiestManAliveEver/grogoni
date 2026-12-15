import { useInboxRefresh } from "./hooks/useInboxRefresh";
import { OfflineRuntimeNotice } from "./OfflineRuntimeNotice";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

import { Surface } from "@grogoni/ui";
import { commerceAddressFromGrogoniId } from "@grogoni/shared-types";
import type { E2eeDeviceSummary, GrogoniSessionContext } from "@grogoni/shared-types";
import {
  createInitialChatMessages,
  type ChatMessage,
  type ShellView,
  type GrogoniMode
} from "./app-shell";

import { ensureE2eeIdentity, type E2eeIdentity } from "./e2ee";
import {
  authenticationRoute,
  readAuthenticationRouteHash,
  readAuthenticationRoutePath,
  readOwnerRoute
} from "./routes";
import { initialModeForPath } from "./session-restore-place";
import {
  initializeOwnerHistory,
  navigateToOwnerRoute,
  readCurrentOwnerRoute,
  readGrogoniHistoryState,
  subscribeToBrowserNavigation
} from "./browser-navigation";
import {
  clearOwnerNavigationSession,
  navigationSessionForChat,
  readOwnerNavigationSession,
  scheduleOwnerNavigationSessionWrite,
  writeOwnerNavigationSession
} from "./owner-navigation-session";
import { useAsyncActions } from "./hooks/useAsyncActions";
import { useAuthState } from "./hooks/useAuthState";
import { useDomainResetRegistry } from "./hooks/useDomainReset";
import { useCustomersState } from "./hooks/useCustomersState";
import { useImportsState } from "./hooks/useImportsState";
import { useInvoicesState } from "./hooks/useInvoicesState";
import { useBusinessSetupState } from "./hooks/useBusinessSetupState";
import { useBuyCartState } from "./hooks/useBuyCartState";
import { useChatAttachmentsState } from "./hooks/useChatAttachmentsState";
import { useChatInboxState } from "./hooks/useChatInboxState";
import { useChatRuntimeState } from "./hooks/useChatRuntimeState";
import { useChatThreadState } from "./hooks/useChatThreadState";
import { useLogisticsState } from "./hooks/useLogisticsState";
import { useMarketplaceState } from "./hooks/useMarketplaceState";
import { useNavigationState } from "./hooks/useNavigationState";
import { useReadinessState } from "./hooks/useReadinessState";
import { useReportsState } from "./hooks/useReportsState";
import { useRuntimeHistoryState } from "./hooks/useRuntimeHistoryState";
import { useStorefrontCareState } from "./hooks/useStorefrontCareState";
import { useNetworkState } from "./hooks/useNetworkState";
import { stopDaemonLane, useDaemonLane } from "./hooks/useDaemonLane";
import { useMessagingOutboxCount } from "./hooks/useMessagingOutboxCount";
import { useProductsState } from "./hooks/useProductsState";
import { useSyncState } from "./hooks/useSyncState";
import { usePaymentsState } from "./hooks/usePaymentsState";
import { useSuppliersState } from "./hooks/useSuppliersState";
import { useNotificationsState } from "./hooks/useNotificationsState";
import { useOssAgentSelectionState } from "./hooks/useOssAgentSelectionState";
import { useOrdersFollowShopChats } from "./hooks/useOrdersFollowShopChats";
import { useBusinessViewRefresh, useViewRefreshRegistry } from "./hooks/useViewRefresh";
import { surfaceForShellView } from "./cross-device-session-context";
import { clearPersistentApiRequestCache } from "./api-request-cache";
import { detectCapabilitySettings } from "./capability-profile";
import { markNavigationCommitted, startNavigationMeasurement } from "./performance";
import { prefetchOwnerView } from "./prefetch";
import { setConnectivityAuthentication } from "./connectivity";

import { clearMessagingOutbox } from "./messaging/outbox";

import { AppIcon } from "./AppIcon";
import { IdentityNetworkOnboardingCard } from "./IdentityNetworkOnboardingCard";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { clearDeviceRecoveryCredential } from "./device-recovery";
import type { RememberedAccount } from "./PhoneFirstAuthentication";

import {
  bootstrapProgressMessage,
  clearCachedAuthSession,
  hasServerAuthenticatedSession,
  isAuthBootstrapPending,
  readCachedAuthSession
} from "./auth-bootstrap";

import {
  AccountRestorationPanel,
  BusinessSetupPanel,
  type ActiveBusiness,
  type AgentSettings,
  type CountryDialCode,
  PhoneFirstAuthentication,
  PhoneSignup,
  type SessionResponse,
  type SetupDraft,
  activeAgentStorageKey,
  activeBusinessStorageKey,
  activeModeStorageKey,
  emptyProductForm,
  guestBrowsingStorageKey,
  legacyActiveBusinessStorageKey,
  ownerAuthStorageKey,
  pendingOAuthStorageKey,
  setupDraftStorageKey,
  uiBackgroundRefreshIntervalMs
} from "./grogoni-application-shared";

import { postJson } from "./api-helpers";

import { createPublicStorefrontUrl } from "./grogoniid-and-storefront";
import { inferCountryCode } from "./country-dial-codes";
import {
  readStoredBusiness,
  readStoredGrogoniMode,
  readStoredAgent,
  readStoredOwnerAuth,
  readSetupDraft,
  createDefaultAgent
} from "./owner-app-bootstrap";

import {
  isHumanDirectConversation,
  getErrorMessage,
  logClientEvent
} from "./chat-message-plumbing";

import { useInstallPrompt } from "./misc-browser-utils";

import { SecureShopPrompt } from "./SecureShopPrompt";
import { TrustedDeviceApproval } from "./TrustedDeviceApproval";
import { WhatsAppLinkedStartupGate } from "./WhatsAppLinkedStartupGate";
import { MenuDrawer } from "./MenuDrawer";

import { ChatSurface } from "./ChatSurface";
import { LazyOwnerWorkspace, type OwnerWorkspaceBindings } from "./LazyOwnerWorkspace";

import { BuildIdentity, NativeLaunchScreen } from "./BuildIdentity";
import { OwnerCoreProvider, type OwnerCoreState } from "./hooks/OwnerCoreContext";
import {
  agentProfileModuleKeys,
  hasPendingLazyModuleRecovery,
  loadLazyModuleWithRecovery,
  ownerModuleKeys,
  registerPreReloadFlush
} from "./lazy-module-recovery";

import ShellNotices from "./ShellNotices";
import { permissionsForOpenShop } from "./active-shop-permissions";
import { useScreenWakeLock, useWakeLockAuthentication } from "./wake-lock/screen-wake-lock";
import { MerchantTabBar, type MerchantTab } from "./MerchantTabBar";
import { readSellerCanvas, subscribeSellerCanvas } from "./seller-canvas-preference";
import { openCanvasDestination } from "./seller-canvas-navigation";
import { useSellerTodayTurn } from "./seller-today-turn";
import { useSellerJobTurns } from "./seller-job-turn";
import { sellerCanvasNavigation, sellerHomeConversation } from "./seller-menu-turn";
import { HelperQuickSettings } from "./HelperQuickSettings";
import { shellVoiceNavigation } from "./messaging/voice-destinations";
import { useAgentJobs, waitingJobCount } from "./hooks/useAgentJobs";

const AgentProfileSurface = lazy(() =>
  loadLazyModuleWithRecovery(
    agentProfileModuleKeys.surface,
    () => import("./AgentProfileSurface")
  ).then((module) => ({ default: module.AgentProfileSurface }))
);

export function OwnerApp() {
  const installPrompt = useInstallPrompt();
  const capabilitySettingsRef = useRef(detectCapabilitySettings());
  const shellInstanceIdRef = useRef(
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `shell-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const accountDeletionIntent =
    new URLSearchParams(window.location.search).get("intent") === "account-deletion";
  const accountRestorationIntent =
    new URLSearchParams(window.location.search).get("intent") === "account-restoration";
  const initialAuthenticationTarget =
    readAuthenticationRoutePath(window.location.pathname) ??
    readAuthenticationRouteHash(window.location.hash);
  const initialSetupDraft = readSetupDraft();
  const initialBusiness = readStoredBusiness();
  const initialOwnerAuth = readStoredOwnerAuth();
  // A PIN-based account remembered from a prior successful login on this browser. Excludes
  // social/OAuth logins (no PIN to enter) so the login screen only skips identifier entry when
  // a PIN attempt actually makes sense.
  const rememberedAccount: RememberedAccount | null =
    initialOwnerAuth !== null && initialOwnerAuth.provider === undefined
      ? {
          type: initialOwnerAuth.contact.includes("@") ? "email" : "phone",
          identifier: initialOwnerAuth.contact,
          label: initialOwnerAuth.contact
        }
      : null;
  const initialCachedSession = readCachedAuthSession();
  const initialOwnerRoute = readOwnerRoute(window.location.pathname);
  const initialNavigationSession = navigationSessionForChat(
    readOwnerNavigationSession(initialCachedSession?.account.id ?? null),
    initialOwnerRoute?.conversationId
  );
  const initialCountryCode: CountryDialCode =
    initialOwnerAuth?.countryCode ?? initialSetupDraft?.countryCode ?? "+254";
  const [session, setSession] = useState<SessionResponse | null>(initialCachedSession);
  const [grogoniSessionContext, setGrogoniSessionContext] = useState<GrogoniSessionContext | null>(
    null
  );
  const [business, setBusiness] = useState<ActiveBusiness | null>(initialBusiness);
  const [agentSettings, setAgentSettings] = useState<AgentSettings>(
    () => readStoredAgent() ?? createDefaultAgent(initialBusiness)
  );
  const [statusMessage, setStatusMessage] = useState("Checking session");
  const [view, setView] = useState<ShellView>(
    accountDeletionIntent
      ? "agent"
      : Object.values(agentProfileModuleKeys).some((moduleKey) =>
            hasPendingLazyModuleRecovery(moduleKey)
          )
        ? "agent"
        : (initialOwnerRoute?.view ?? "chat")
  );
  const [mode, setMode] = useState<GrogoniMode>(() =>
    initialModeForPath(
      window.location.pathname,
      initialOwnerRoute?.mode ?? null,
      readStoredGrogoniMode(),
      initialBusiness !== null
    )
  );
  // Memoized so OwnerCoreContext consumers only re-render when one of these four pieces of state
  // actually changes, not on every OwnerApp render (i.e. every keystroke in any unrelated domain
  // form) - see docs/architecture/frontend-modularization-roadmap.md's OwnerApp decomposition notes.
  const ownerCoreValue: OwnerCoreState = useMemo(
    () => ({
      session,
      setSession,
      grogoniSessionContext,
      setGrogoniSessionContext,
      business,
      setBusiness,
      agentSettings,
      setAgentSettings,
      view,
      setView,
      mode,
      setMode
    }),
    [session, grogoniSessionContext, business, agentSettings, view, mode]
  );
  const { hasPending, isPending, isRunning, runAction } = useAsyncActions();
  const domainResetRegistry = useDomainResetRegistry();
  const { allRefreshers, registerRefresh, refreshersFor } = useViewRefreshRegistry();
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isWorkspacePanelOpen, setIsWorkspacePanelOpen] = useState(
    initialOwnerRoute?.panel === "shop-hub"
  );
  const [e2eeIdentity, setE2eeIdentity] = useState<E2eeIdentity | null>(null);
  // Purely local, ephemeral display state: which capability a card in this session's own thread
  // came from (Grogoni Home's "trace" affordance). Never sent to the server and not worth surviving
  // navigation, unlike the hook-owned state above.
  const [isCapabilityTraceOpen, setIsCapabilityTraceOpen] = useState(false);
  // Grogoni Home's hamburger menu drawer and which of AgentProfileSurface's own settings groups it
  // should open+scroll to on arrival - both purely local UI state, reset once consumed.
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(false);
  // Kazi (the helpers' jobs module) and Leo (the seller's today screen): ephemeral module state
  // like the Shop Hub's, opened from the merchant bottom bar (MerchantTabBar.tsx).
  const [agentJobsView, setAgentJobsView] = useState<"list" | "hire" | null>(null);
  const [agentJobsRevision, setAgentJobsRevision] = useState(0);
  const [leoDashboard, setLeoDashboard] = useState(false);
  const [todayTaps, setTodayTaps] = useState(0);
  // The one-canvas home (docs/frontend/frontend.md, "Seller canvas"): a device setting, on by default.
  const [sellerCanvasEnabled, setSellerCanvasEnabled] = useState(readSellerCanvas);
  useEffect(() => subscribeSellerCanvas(setSellerCanvasEnabled), []);
  const [agentProfileInitialSection, setAgentProfileInitialSection] = useState<
    "business" | "agent" | "security" | null
  >(null);

  const publicStorefrontUrl = business === null ? "" : createPublicStorefrontUrl(business);
  const userLabel = session?.user.displayName ?? "Guest";
  // Grogoni Home's "recognized device" pill: this device remembers a stronger identity
  // (initialOwnerAuth/initialBusiness, read once at cold boot) than the one the current session
  // actually holds (a fresh device-only account, per progressive-identity.md). Once the account
  // this session belongs to is itself upgraded past "device", the pill has nothing left to invite
  // and disappears on its own - no separate dismiss state to track. Hidden while the device
  // account owns a shop: logging in would replace the account that owns it (same rule as
  // showsSignInEntry below).
  const recognizedDeviceLabel =
    business === null && session?.account.identityLevel === "device" && initialOwnerAuth !== null
      ? initialBusiness !== null
        ? `This device — continue to ${initialBusiness.name}?`
        : "This device — log in to pick up where you left off?"
      : null;

  // Domain hooks extracted from OwnerApp's state (see docs/architecture/frontend-modularization-
  // roadmap.md's OwnerApp decomposition). Grouped together and placed after every raw useState/
  // useRef declaration above (not interspersed among them) since several of these hooks take
  // still-inline OwnerApp state as a dependency (e.g. `invoices`) - a `const` declared earlier in
  // this function via useState, which would throw a temporal-dead-zone error if referenced by a
  // hook call positioned before that declaration.
  //
  // useSyncState is called first, ahead of every other domain hook, because its
  // queueMutationAfterNetworkFailure is itself an injected dependency several other domain hooks'
  // deps objects need (Logistics/Customers/Payments) - those hooks reference it by name in their
  // own deps, which is only TDZ-safe if the const it resolves to already exists by then.
  const {
    syncQueue,
    syncSummary,
    offlineCache,
    syncRepositoryRef,
    loadSyncQueue,
    loadOfflineCache,
    replaySyncQueue,
    replaySyncQueueItem,
    queueMutationAfterNetworkFailure
  } = useSyncState({
    businessId: business?.id ?? null,
    session,
    setStatusMessage,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const { notificationInbox, loadNotifications, updateNotification } = useNotificationsState({
    businessId: business?.id ?? null,
    setStatusMessage,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  // useReportsState is called early, before any hook whose deps object references loadReports
  // (Logistics, Suppliers, Imports), for the same reason Sync is called first: those hooks
  // reference loadReports by name at hook-call time, which requires the const it resolves to
  // already exist.
  const { reportSummary, knowledgeSummary, loadReports } = useReportsState({
    setStatusMessage,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    logistics,
    logisticsForm,
    setLogisticsForm,
    loadLogistics,
    createLogistics,
    updateLogisticsStatus
  } = useLogisticsState({
    businessId: business?.id ?? null,
    getInvoices: () => invoices,
    setStatusMessage,
    loadReports,
    queueMutationAfterNetworkFailure,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const { customers, customerForm, setCustomerForm, loadCustomers, saveCustomer } =
    useCustomersState({
      businessId: business?.id ?? null,
      setStatusMessage,
      queueMutationAfterNetworkFailure,
      registerReset: domainResetRegistry.registerReset,
      registerRefresh
    });
  const {
    suppliers,
    purchaseReceipts,
    receiptOcrJobs,
    supplierForm,
    setSupplierForm,
    loadSuppliers,
    saveSupplier,
    deleteSupplierCard,
    saveSalesAgent,
    deleteSalesAgentCard,
    searchSupplierContacts,
    linkSupplierPhoneContact,
    createSupplierFromPhoneContact,
    linkSalesAgentPhoneContact,
    createSalesAgentFromPhoneContact,
    uploadSupplierReceipt,
    confirmSupplierReceipt
  } = useSuppliersState({
    businessId: business?.id ?? null,
    setStatusMessage,
    loadReports,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    payments,
    invoicePayments,
    customerDebts,
    paymentForm,
    setPaymentForm,
    loadPaymentData,
    recordPayment
  } = usePaymentsState({
    businessId: business?.id ?? null,
    setStatusMessage,
    queueMutationAfterNetworkFailure,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    products,
    productFields,
    productForm,
    setProductForm,
    stockProductId,
    setStockProductId,
    stockQuantityAfter,
    setStockQuantityAfter,
    stockReason,
    setStockReason,
    populateProductForm,
    loadProducts,
    loadProductFields,
    saveProduct,
    deleteProduct,
    adjustStock,
    saveProductFieldStructure
  } = useProductsState({
    businessId: business?.id ?? null,
    setStatusMessage,
    queueMutationAfterNetworkFailure,
    getNavigationHelpers: () => ({ routedProductId, setRoutedProductId, navigateToView }),
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  // useNavigationState is called right after useProductsState (needs its populateProductForm as an
  // eager dep) and before the chat hook group/useAuthState (whose deps objects reference
  // navigateToView/requireMessagingSignIn by name at hook-call time). Its own dependencies on Auth/BusinessSetup/
  // Chat setters - all called later - are deferred behind getters (see useNavigationState.ts) to
  // avoid the reverse TDZ problem; useProductsState's dependency on this hook's routedProductId/
  // setRoutedProductId/navigateToView is deferred the same way, via getNavigationHelpers above.
  const {
    isMarketplaceShortcutOpen,
    setIsMarketplaceShortcutOpen,
    shopPresenceStatus,
    setShopPresenceStatus,
    routedProductId,
    setRoutedProductId,
    navigateToView,
    openProduct,
    openAgentProfile,
    returnToChat,
    requireMessagingSignIn,
    openAuth,
    browseAsGuest,
    switchMode,
    openShopHub,
    openShopOrBrowse,
    closeShopHub,
    updateShopPresenceStatus
  } = useNavigationState({
    business,
    session,
    mode,
    setMode,
    view,
    setView,
    getIsMarketplaceIntroComplete: () => isMarketplaceIntroComplete,
    preservedScreenLimit: capabilitySettingsRef.current.preservedScreenLimit,
    // Previously true whenever the URL was exactly "/marketplace" (a leftover from before that
    // path, "/" and "/chat" all became the same unified-chat route): the "Marketplace" panel it
    // opens is a modal (StackedModule) that makes the rest of the shell inert, including the
    // header's shop icon, blocking it on the very first load of the customer's canonical URL.
    initialMarketplaceShortcutOpen: false,
    initialRoutedProductId: initialOwnerRoute?.productId ?? null,
    populateProductForm,
    setStatusMessage,
    setIsWorkspacePanelOpen,
    runAction,
    getAuthSetters: () => ({ setIsAuthOpen, setAuthenticationView, setIsAccountRestorationOpen }),
    getBusinessSetupSetters: () => ({ setIsBusinessSetupOpen, setBusinessSetupStep }),
    getChatSetters: () => ({ setIsMessagingInboxOpen, setChatMessages }),
    getContinueToGrogoni: () => continueToGrogoni,
    sessionContextLoaded: grogoniSessionContext !== null,
    getSessionContextLoad: () => ({
      loaded: grogoniSessionContext !== null,
      retry: sessionContextRetry.retry
    }),
    registerReset: domainResetRegistry.registerReset
  });
  // useMarketplaceState is called after useNavigationState (completeMarketplaceIntro/
  // validateStoredBusiness need its setIsMarketplaceShortcutOpen/setShopPresenceStatus, deferred
  // behind a getter since they're only read inside those two functions, not at Marketplace's own
  // hook-call time) and before the chat hook group/useAuthState (whose deps objects reference
  // buyFeed/setBuyCart/setBuyFeed and loadMarketplaceIntroState/validateStoredBusiness by name, eagerly).
  const {
    isMarketplaceIntroComplete,
    publicStorefronts,
    publicStorefrontsLoading,
    buyFeed,
    setBuyFeed,
    buyCart,
    setBuyCart,
    loadMarketplaceIntroState,
    loadPublicStorefronts,
    completeMarketplaceIntro,
    validateStoredBusiness
  } = useMarketplaceState({
    session,
    setBusiness,
    setAgentSettings,
    setStatusMessage,
    getNavigationSetters: () => ({ setIsMarketplaceShortcutOpen, setShopPresenceStatus }),
    registerReset: domainResetRegistry.registerReset
  });
  const {
    importJobs,
    selectedImportJobId,
    setSelectedImportJobId,
    importForm,
    setImportForm,
    activeImportJob,
    loadDocumentImports,
    createDocumentImport,
    updateImportRowLocal,
    saveImportRow,
    confirmImport
  } = useImportsState({
    businessId: business?.id ?? null,
    setStatusMessage,
    loadProducts,
    loadSuppliers,
    loadReports,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    invoices,
    invoiceForm,
    setInvoiceForm,
    invoicePreview,
    setInvoicePreview,
    loadInvoices,
    previewInvoice,
    saveInvoice,
    confirmInvoice,
    printInvoice
  } = useInvoicesState({
    businessId: business?.id ?? null,
    setStatusMessage,
    loadProducts,
    queueMutationAfterNetworkFailure,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    networkGraph,
    setNetworkGraph,
    networkInvites,
    devicePhonebook,
    runNetworkConnectionAction,
    loadNetworkGraph,
    loadNetworkInvites,
    syncPhoneNetwork,
    syncSelectedNetworkPhoneContacts,
    inviteNetworkContacts,
    syncSocialNetwork,
    requestNetworkRoute,
    approveNetworkRoute,
    rejectNetworkRoute,
    disconnectNetworkSource,
    shareOwnerStorefrontInvite,
    syncOwnerPhoneContacts,
    importContactsFile,
    exportOwnerContacts
  } = useNetworkState({
    ...(session?.user.phoneCountryCode ? { defaultCountry: session.user.phoneCountryCode } : {}),
    business,
    getCustomers: () => customers,
    loadCustomers,
    setStatusMessage,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const {
    runtimeSessions,
    selectedRuntimeHistorySessionId,
    setSelectedRuntimeHistorySessionId,
    runtimeTurns,
    loadRuntimeSessions,
    loadRuntimeTurns,
    createRuntimeHistorySession,
    createManagedRuntimeSession,
    ensureRuntimeSession,
    restoreOrCreateRuntimeSession
  } = useRuntimeHistoryState({
    business,
    session,
    setStatusMessage,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  const { storefrontCareRequests, storefrontMessages, storefrontOrders, loadStorefrontInbox } =
    useStorefrontCareState({
      setStatusMessage,
      registerReset: domainResetRegistry.registerReset,
      registerRefresh
    });
  const {
    securityReview,
    dataExport,
    verificationTier,
    taxConfig,
    deviceTrust,
    complianceForm,
    setComplianceForm,
    loadCompliance,
    createDataExport,
    saveVerificationTier,
    saveTaxConfig,
    saveDeviceTrust,
    scheduleAccountDeletion,
    betaReadiness,
    betaSupportTickets,
    betaForm,
    setBetaForm,
    loadBetaReadiness,
    updateBetaAccess,
    enableBetaFlags,
    recordBetaDeviceTest,
    createBetaSupportTicket,
    updateBetaSupportTicketStatus,
    recordBetaTelemetry,
    launchReadiness,
    launchIncidents,
    launchForm,
    setLaunchForm,
    loadLaunchReadiness,
    updateLaunchSettings,
    updateLaunchChecklist,
    createLaunchIncident,
    updateLaunchIncidentStatus
  } = useReadinessState({
    business,
    session,
    isOnline,
    setStatusMessage,
    loadReports,
    resetClientToStartup,
    registerReset: domainResetRegistry.registerReset,
    registerRefresh
  });
  // Thread owns shared chat state. Inbox must follow it, and BusinessSetup must follow Inbox
  // because its dependencies reference the inbox setters and loadConversationThread.
  const {
    chatDraft,
    setChatDraft,
    pendingAttachments,
    setPendingAttachments,
    runtimeSessionId,
    setRuntimeSessionId,
    chatMessages,
    setChatMessages,
    replyToMessageId,
    setReplyToMessageId
  } = useChatThreadState({
    initialNavigationSession,
    initialBusiness,
    registerReset: domainResetRegistry.registerReset
  });
  const {
    authBootstrapState,
    setAuthBootstrapState,
    oauthProviders,
    oauthProvidersLoaded,
    isAuthOpen,
    setIsAuthOpen,
    authenticationView,
    setAuthenticationView,
    isAccountRestorationOpen,
    setIsAccountRestorationOpen,
    forgetRememberedOwnerAuth,
    handleOAuthCallback,
    loadOAuthProviders,
    acceptAuthenticatedSession,
    completePhoneFirstAuthentication,
    continueToGrogoni,
    refreshSession,
    ensureAuthenticatedSession,
    rejectDefinitiveAuthenticationFailure,
    authenticateSocialProfile,
    completeAccountRestoration,
    loadGrogoniSessionContext,
    sessionContextRetry,
    patchGrogoniSessionContext,
    applySessionContextForConversation,
    switchActiveBusiness,
    joinStaffShop
  } = useAuthState({
    business,
    setBusiness,
    setSession,
    grogoniSessionContext,
    setGrogoniSessionContext,
    setAgentSettings,
    setMode,
    setView,
    setStatusMessage,
    setNetworkGraph,
    navigateToView,
    loadMarketplaceIntroState,
    validateStoredBusiness,
    accountDeletionIntent,
    accountRestorationIntent,
    initialAuthenticationTarget,
    initialCountryCode,
    initialOwnerAuth,
    registerReset: domainResetRegistry.registerReset
  });
  const {
    isMessagingInboxOpen,
    setIsMessagingInboxOpen,
    conversationInbox,
    setConversationInbox,
    activeConversationId,
    setActiveConversationId,
    activeConversation,
    isContactTyping,
    recycleBin,
    loadMessagingInbox,
    loadConversationThread,
    selectConversation,
    createDirectConversation,
    updateConversationPreference,
    renameConversation,
    deleteConversation,
    restoreConversation,
    loadRecycleBin,
    emptyRecycleBin,
    updateMessageAction,
    replyVersionDeps,
    forwardMessage,
    requestMessagingNotifications,
    disableMessagingNotifications,
    signalTyping,
    recordSmsHandoff,
    recordPlatformHandoff,
    retryQueuedMessages,
    submitAgentResponseFeedback,
    createAgentSession
  } = useChatInboxState({
    business,
    session,
    e2eeIdentity,
    mode,
    setStatusMessage,
    setView,
    applySessionContextForConversation,
    requireMessagingSignIn,
    chatMessages,
    chatDraft,
    isSendInFlight: () => isRunning("chat-send"),
    setChatMessages,
    setChatDraft,
    setReplyToMessageId,
    registerReset: domainResetRegistry.registerReset
  });
  const {
    addAttachmentFiles,
    handleChatAttachmentChange,
    removePendingAttachment,
    handleSellerPhotoCapture
  } = useChatAttachmentsState({
    business,
    setStatusMessage,
    setPendingAttachments,
    setChatMessages
  });
  const {
    handleSearchBuyFeed,
    handleAddToCart,
    handleRemoveFromCart,
    handleCheckout,
    handleStatusBroadcastPosted
  } = useBuyCartState({
    runAction,
    setStatusMessage,
    buyCart,
    setBuyCart,
    setBuyFeed,
    setChatMessages
  });
  const {
    isBrowserGenerating,
    sendChatDraft,
    confirmRuntimeAction,
    rejectRuntimeAction,
    cancelGeneration
  } = useChatRuntimeState({
    // Declared below; called only when a chat message registers a shop.
    registerShopFromChat: (input) => registerShopFromChat(input),
    business,
    mode,
    session,
    authBootstrapState,
    ensureAuthenticatedSession,
    rejectDefinitiveAuthenticationFailure,
    agentSettings,
    setStatusMessage,
    navigateToView,
    requireMessagingSignIn,
    searchBuyFeed: handleSearchBuyFeed,
    loadProducts,
    loadSuppliers,
    loadCustomers,
    loadInvoices,
    loadReports,
    loadNotifications,
    loadRuntimeSessions,
    createManagedRuntimeSession,
    ensureRuntimeSession,
    loadDocumentImports,
    chatMessages,
    setChatMessages,
    chatDraft,
    setChatDraft,
    pendingAttachments,
    setPendingAttachments,
    runtimeSessionId,
    setRuntimeSessionId,
    replyToMessageId,
    setReplyToMessageId,
    activeConversationId,
    activeConversation,
    loadMessagingInbox,
    registerReset: domainResetRegistry.registerReset
  });
  // useAuthState is called after useNetworkState/the chat hook group (whose setNetworkGraph escape
  // hatch and requireMessagingSignIn/setConversationInbox/setActiveConversationId/
  // loadConversationThread it depends on) and before useBusinessSetupState (whose deps object
  // references refreshSession by name at hook-call time) - same TDZ-avoidance reasoning as every
  // other domain hook ordering decision in this effort.
  const authBootstrapPending = isAuthBootstrapPending(authBootstrapState);
  // Device accounts can use chat immediately; account sign-in remains optional.
  const isSignedOut = session === null || session.account.identityLevel === "device";
  useDaemonLane(session?.account.id ?? null);
  const shouldShowAuth = !authBootstrapPending && isAuthOpen && isSignedOut;
  // Log in / Sign up entry points (menu drawer, seller header). A device account can already own a
  // shop; offering it a login that replaces that account would strand the shop, so a shop owner's
  // upgrade path is adding a PIN/passkey in account settings, not these buttons.
  const showsSignInEntry = isSignedOut && business === null;
  const setupComplete = business !== null && !shouldShowAuth && !authBootstrapPending;
  const isAuthScreen = authBootstrapPending || shouldShowAuth || isAccountRestorationOpen;
  // Keep the screen awake through signed-in foreground use, touch or no touch (docs/frontend/
  // screen-wake-lock.md). Sign-out, expiry and revocation clear `session`, which releases it, so the
  // sign-in screen and every authentication prompt keep the phone's normal screen timeout.
  useWakeLockAuthentication(session !== null && !isAuthScreen);
  useScreenWakeLock("app-foreground");
  // The merchant shell's bottom bar shows for a signed-in shop in seller mode, outside the auth,
  // restoration and setup screens (docs/frontend/frontend.md, "Merchant bottom bar").
  const showsMerchantTabs = setupComplete && !isAuthScreen && mode === "seller";
  const agentJobs = useAgentJobs(business?.id ?? null, showsMerchantTabs, agentJobsRevision);
  const waitingJobs = waitingJobCount(agentJobs);
  const {
    businessName,
    setBusinessName,
    language,
    setLanguage,
    businessSetupStep,
    setBusinessSetupStep,
    shopPhoneCountryCode,
    setShopPhoneCountryCode,
    shopPhoneNumber,
    setShopPhoneNumber,
    isBusinessSetupOpen,
    setIsBusinessSetupOpen,
    createBusiness,
    registerShopFromChat
  } = useBusinessSetupState({
    business,
    setBusiness,
    session,
    setSession,
    setAgentSettings,
    setMode,
    setView,
    refreshSession,
    setConversationInbox,
    setActiveConversationId,
    loadConversationThread,
    setStatusMessage,
    initialSetupDraft,
    initialCountryCode,
    registerReset: domainResetRegistry.registerReset
  });

  useEffect(() => {
    function openAuthenticationFromHash() {
      const target = readAuthenticationRouteHash(window.location.hash);
      if (target === null) return;

      openAuth(target);

      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`
      );
    }

    openAuthenticationFromHash();
    window.addEventListener("hashchange", openAuthenticationFromHash);
    return () => window.removeEventListener("hashchange", openAuthenticationFromHash);
  }, []);

  useEffect(() => {
    if (isOnline && authBootstrapState === "offline-authenticated") {
      void refreshSession();
    }
  }, [isOnline, authBootstrapState]);

  useEffect(() => {
    setConnectivityAuthentication(session !== null);
  }, [session]);

  const queuedMessageCount = useMessagingOutboxCount(
    session?.account.id ?? null,
    activeConversationId
  );
  // The menu's "Browse" and a swipe right on the chat for someone without a shop.
  function browseShops() {
    if (mode !== "marketplace") switchMode("marketplace");
    if (view !== "chat" && view !== "home") returnToChat();
    setIsMarketplaceShortcutOpen(true);
  }
  // The account's session context (its shops, last mode and surface) applies once per sign-in
  // (session-context-retry.ts). A load that failed (offline, server down) used to stay failed until
  // a reload, keeping a stale stored shop, which for a device session also hid Log in
  // (showsSignInEntry). It now retries when the device comes back online or the app is shown
  // again, and never re-runs once any load in this sign-in has applied. A retry only refreshes
  // data (it never moves the user: they may have navigated since).
  useEffect(() => {
    if (session === null) {
      sessionContextRetry.track(null);
      setGrogoniSessionContext(null);
      return;
    }
    // The retry decides restore (first load of the sign-in) versus refresh (data-only retry).
    sessionContextRetry.track(session.account.id, (shouldApply, apply) => {
      const started = navigationSessionSnapshotRef.current;
      const path = window.location.pathname;
      return loadGrogoniSessionContext(setActiveConversationId, shouldApply, apply, () => {
        const current = navigationSessionSnapshotRef.current;
        return (
          !started.chatDraft.trim() &&
          !started.chatMessages.some((message) => message.id !== "welcome") &&
          current.chatDraft === started.chatDraft &&
          current.chatMessages === started.chatMessages &&
          current.activeConversationId === started.activeConversationId &&
          window.location.pathname === path
        );
      });
    });

    function retryWhenVisible() {
      if (document.visibilityState === "visible") sessionContextRetry.retry();
    }
    window.addEventListener("online", sessionContextRetry.retry);
    document.addEventListener("visibilitychange", retryWhenVisible);
    // A transient server outage must recover without requiring a reload or connectivity event.
    const contextRetryTimer = window.setInterval(() => {
      if (navigator.onLine) retryWhenVisible();
    }, 15000);
    return () => {
      window.clearInterval(contextRetryTimer);
      window.removeEventListener("online", sessionContextRetry.retry);
      document.removeEventListener("visibilitychange", retryWhenVisible);
    };
  }, [session?.account.id]);

  useEffect(() => {
    if (session === null || grogoniSessionContext === null) return;
    if (mode === "seller" && business === null) return;

    const activeSurface = surfaceForShellView(view, mode);
    const activeShopId = business?.id ?? null;
    const conversationId = activeConversationId ?? grogoniSessionContext.conversationId;
    if (
      grogoniSessionContext.mode === mode &&
      grogoniSessionContext.activeShopId === activeShopId &&
      grogoniSessionContext.activeSurface === activeSurface &&
      grogoniSessionContext.conversationId === conversationId
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void patchGrogoniSessionContext({ mode, activeShopId, activeSurface, conversationId });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    activeConversationId,
    business?.id,
    mode,
    session?.account.id,
    grogoniSessionContext?.sessionVersion,
    view
  ]);

  useEffect(() => {
    if (authBootstrapPending) return;
    void loadPublicStorefronts();
  }, [authBootstrapPending]);

  useEffect(() => {
    void loadOAuthProviders();
    void handleOAuthCallback().then((handled) => {
      if (!handled) {
        void refreshSession();
      }
    });
  }, []);

  useEffect(() => {
    if (session === null) return;

    const savedPhone =
      session.user.phoneNumberE164 ??
      (session.account.primaryAuthChannel === "phone"
        ? session.account.primaryAuthDestination
        : null);
    if (savedPhone === null) return;

    const savedCountryCode = inferCountryCode(savedPhone);
    if (savedCountryCode !== null) {
      setShopPhoneCountryCode(savedCountryCode);
    }
    setShopPhoneNumber(savedPhone);
  }, [
    session?.account.primaryAuthChannel,
    session?.account.primaryAuthDestination,
    session?.user.phoneNumberE164
  ]);

  useEffect(() => {
    const initialRoute = readCurrentOwnerRoute();
    if (initialRoute === null) return;
    initializeOwnerHistory(initialRoute);
    const previousScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";

    function restoreRoute() {
      const route = readCurrentOwnerRoute();
      if (route === null) return;
      const measurement = startNavigationMeasurement(window.location.pathname);
      setMode(route.mode);
      setView(route.view);
      setRoutedProductId(route.productId ?? null);
      setActiveConversationId(route.conversationId ?? null);
      setReplyToMessageId(null);
      setIsWorkspacePanelOpen(route.panel === "shop-hub");
      setIsMarketplaceShortcutOpen(false);
      markNavigationCommitted(measurement);
      const historyState = readGrogoniHistoryState(window.history.state);
      if (historyState !== null) {
        window.requestAnimationFrame(() => {
          window.scrollTo(historyState.scrollX, historyState.scrollY);
        });
      }
    }

    const unsubscribe = subscribeToBrowserNavigation(restoreRoute);
    return () => {
      window.history.scrollRestoration = previousScrollRestoration;
      unsubscribe();
    };
  }, []);

  const navigationSessionSnapshotRef = useRef({
    activeConversationId,
    runtimeSessionId,
    chatDraft,
    chatMessages
  });
  useEffect(() => {
    navigationSessionSnapshotRef.current = {
      activeConversationId,
      runtimeSessionId,
      chatDraft,
      chatMessages
    };
    scheduleOwnerNavigationSessionWrite(
      session?.account.id ?? null,
      navigationSessionSnapshotRef.current
    );
  }, [activeConversationId, chatDraft, chatMessages, runtimeSessionId, session?.account.id]);

  // Deployment recovery (apps/web/src/lazy-module-recovery.ts) reloads the page on a confirmed
  // stale chunk before the debounced navigation-session write above may have flushed - register a
  // synchronous flush so the active conversation and any unsent composer draft never lose the
  // latest keystroke to that reload.
  useEffect(() => {
    const flush = () =>
      writeOwnerNavigationSession(
        session?.account.id ?? null,
        navigationSessionSnapshotRef.current
      );
    const unregister = registerPreReloadFlush(flush);
    window.addEventListener("pagehide", flush);
    return () => {
      unregister();
      window.removeEventListener("pagehide", flush);
    };
  }, [session?.account.id]);

  useEffect(() => {
    if (routedProductId === null || products.length === 0) return;
    const product = products.find((candidate) => candidate.id === routedProductId);
    if (product === undefined) {
      setRoutedProductId(null);
      navigateToView("products", { replace: true, mode: "seller" });
      setStatusMessage("That product is no longer available.");
      return;
    }
    populateProductForm(product);
  }, [products, routedProductId]);

  useEffect(() => {
    function updateOnlineStatus() {
      setIsOnline(navigator.onLine);
    }

    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);

    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);

  useEffect(() => {
    if (session === null && business === null) {
      localStorage.removeItem(activeAgentStorageKey);
      return;
    }
    localStorage.setItem(activeAgentStorageKey, JSON.stringify(agentSettings));
  }, [agentSettings, business, session]);

  useOssAgentSelectionState({
    agentSettings,
    setAgentSettings,
    business,
    session,
    isOnline,
    setupComplete,
    setStatusMessage
  });

  useEffect(() => {
    localStorage.setItem(activeModeStorageKey, mode);
  }, [mode]);

  useEffect(() => {
    if (session === null) return;
    let cancelled = false;
    void ensureE2eeIdentity(session.account.id)
      .then(async (identity) => {
        await postJson<E2eeDeviceSummary>("/v1/e2ee/devices", {
          deviceId: identity.deviceId,
          label:
            (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
              ?.platform ||
            navigator.platform ||
            "This browser",
          publicKey: identity.publicKey
        });
        if (!cancelled) setE2eeIdentity(identity);
      })
      .catch((error) => {
        if (!cancelled) setStatusMessage(getErrorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [session?.account.id]);

  useInboxRefresh({
    accountId: session?.account.id ?? null,
    encryptionDeviceId: e2eeIdentity?.deviceId ?? null,
    mode,
    activeConversationId,
    loadMessagingInbox,
    retryQueuedMessages,
    selectConversation
  });

  useEffect(() => {
    if (business !== null) {
      localStorage.removeItem(setupDraftStorageKey);
      return;
    }
    if (!isBusinessSetupOpen && businessName.trim().length === 0) {
      localStorage.removeItem(setupDraftStorageKey);
      return;
    }

    const draft: SetupDraft = {
      countryCode: shopPhoneCountryCode,
      businessName,
      language,
      completedStep: businessSetupStep === "phone" ? 1 : 2,
      ...(isBusinessSetupOpen ? { open: true } : {}),
      ...(shopPhoneNumber.trim() ? { phoneNumber: shopPhoneNumber } : {})
    };
    localStorage.setItem(setupDraftStorageKey, JSON.stringify(draft));
  }, [
    business,
    businessName,
    businessSetupStep,
    isBusinessSetupOpen,
    language,
    shopPhoneCountryCode,
    shopPhoneNumber
  ]);

  useEffect(() => {
    if (business !== null) {
      setAgentSettings((agent) => {
        const defaultAgent = createDefaultAgent(business);

        if (agent.globalAgentId.length === 0) {
          return defaultAgent;
        }

        if (
          agent.globalAgentId === defaultAgent.globalAgentId &&
          agent.storefrontUrl === defaultAgent.storefrontUrl
        ) {
          return agent;
        }

        return {
          ...agent,
          globalAgentId: defaultAgent.globalAgentId,
          storefrontUrl: defaultAgent.storefrontUrl
        };
      });
      setChatMessages((messages) => [
        createInitialChatMessages(business.name)[0] as ChatMessage,
        ...messages.filter((message) => message.id !== "welcome")
      ]);
    }
  }, [business]);

  useEffect(() => {
    if (!setupComplete || business === null || session === null) return;

    let cancelled = false;
    const accountId = session.account.id;
    const businessId = business.id;

    if (navigator.onLine && hasServerAuthenticatedSession(authBootstrapState)) {
      logClientEvent("agent.runtime_restore_started", { accountId, businessId });
      void restoreOrCreateRuntimeSession(setRuntimeSessionId)
        .then((restoredRuntimeSessionId) => {
          if (cancelled) return;
          logClientEvent("agent.runtime_restore_completed", {
            accountId,
            businessId,
            runtimeSessionId: restoredRuntimeSessionId
          });
        })
        .catch((error) => {
          if (cancelled) return;
          logClientEvent("agent.runtime_restore_failed", {
            accountId,
            businessId,
            errorCode: getErrorMessage(error)
          });
          if (!rejectDefinitiveAuthenticationFailure(error)) {
            setStatusMessage(
              `Your shop is open, but its agent session could not start. ${getErrorMessage(error)}`
            );
          }
        });
    }
    // The agent's model is always resolved server-side (see ensureDefaultRuntimeForTurn in
    // services/api/src/cp2/domains/agent-runtime/store.ts) - there is no private per-device model
    // installation to restore or re-activate on launch.

    return () => {
      cancelled = true;
    };
  }, [business?.id, session?.account.id, setupComplete, isOnline, authBootstrapState]);

  useEffect(() => {
    if (!setupComplete || business === null) {
      return;
    }

    let cancelled = false;
    let refreshInFlight = false;
    const businessId = business.id;

    async function refreshActiveView(force = false) {
      if (
        cancelled ||
        refreshInFlight ||
        (!force &&
          (session === null || !navigator.onLine || document.visibilityState !== "visible"))
      ) {
        return;
      }

      refreshInFlight = true;
      // Domain hooks extracted from OwnerApp register their own `load*` here (keyed by which
      // views should trigger them) instead of adding another inline `if (view === ...)` branch
      // below - see apps/web/src/hooks/useViewRefresh.ts. Empty until the first hook registers.
      const refreshes: Promise<void>[] = refreshersFor(view).map((refresh) => refresh(businessId));

      if (view === "invoices") {
        refreshes.push(loadCustomers(businessId));
      }

      if (view === "runtime") {
        refreshes.push(loadRuntimeSessions(businessId));
      }

      await Promise.allSettled(refreshes);
      refreshInFlight = false;
    }

    void refreshActiveView(true);
    const interval = window.setInterval(
      () => void refreshActiveView(),
      uiBackgroundRefreshIntervalMs
    );
    const refreshWhenForegrounded = () => {
      if (document.visibilityState === "visible") {
        void refreshActiveView();
      }
    };
    const refreshWhenOnline = () => void refreshActiveView();

    document.addEventListener("visibilitychange", refreshWhenForegrounded);
    window.addEventListener("focus", refreshWhenForegrounded);
    window.addEventListener("online", refreshWhenOnline);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenForegrounded);
      window.removeEventListener("focus", refreshWhenForegrounded);
      window.removeEventListener("online", refreshWhenOnline);
    };
  }, [business?.id, session?.account.id, setupComplete, view]);

  useBusinessViewRefresh(business?.id ?? null, setupComplete, view, allRefreshers);
  useOrdersFollowShopChats(
    setupComplete ? (business?.id ?? null) : null,
    conversationInbox,
    loadInvoices
  );

  useEffect(() => {
    if (!setupComplete || view !== "chat" || business === null) return;
    let cancelled = false;
    const hydrate = () => {
      if (cancelled) return;
      void Promise.allSettled([
        loadProducts(business.id),
        loadProductFields(business.id),
        loadSuppliers(business.id),
        loadCustomers(business.id),
        loadInvoices(business.id),
        loadReports(business.id),
        loadNetworkGraph(),
        loadNetworkInvites(business.id)
      ]);
    };
    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(hydrate, { timeout: 1_200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }
    const timeoutId = window.setTimeout(hydrate, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [business?.id, setupComplete, view]);

  async function resetClientToStartup(accountId: string | null, message: string) {
    if (accountId !== null) {
      await syncRepositoryRef.current?.clearAllAccountData(accountId).catch(() => undefined);
      clearMessagingOutbox(accountId);
    }
    await clearPersistentApiRequestCache();
    await clearDeviceRecoveryCredential().catch(() => undefined);
    clearCachedAuthSession();
    clearOwnerNavigationSession(accountId);
    clearOwnerNavigationSession(null);
    localStorage.removeItem(activeBusinessStorageKey);
    localStorage.removeItem(legacyActiveBusinessStorageKey);
    localStorage.removeItem(activeAgentStorageKey);
    localStorage.removeItem(activeModeStorageKey);
    localStorage.removeItem(ownerAuthStorageKey);
    localStorage.removeItem(setupDraftStorageKey);
    sessionStorage.removeItem(pendingOAuthStorageKey);
    sessionStorage.removeItem(guestBrowsingStorageKey);
    setSession(null);
    setBusiness(null);
    // Fires every domain hook's registered reset (empty until each phase of the OwnerApp state
    // decomposition lands its hook - see docs/architecture/frontend-modularization-roadmap.md).
    // Ordered after session/business so any in-flight request's `business === null` guard already
    // sees the logged-out state before a domain's own reset could race a just-completed response.
    domainResetRegistry.resetAll();
    setAgentSettings(createDefaultAgent(null));
    setAuthBootstrapState("unauthenticated");
    setE2eeIdentity(null);
    setView("chat");
    setMode("marketplace");
    navigateToOwnerRoute({ mode: "marketplace", view: "chat" }, { replace: true });
    setIsWorkspacePanelOpen(false);
    // isBusinessSetupOpen/isAccountRestorationOpen/routedProductId are already closed/cleared by
    // domainResetRegistry.resetAll() above (BusinessSetup/Auth/Navigation's own registered resets) -
    // setIsAuthOpen(true)/setAuthenticationView("signup") are the one deliberate override Auth's own
    // reset doesn't make (its reset closes the auth screen; post-logout wants it open on signup).
    setIsAuthOpen(true);
    setAuthenticationView("signup");
    window.history.replaceState(window.history.state, "", authenticationRoute("signup"));
    setStatusMessage(message);
  }

  async function logout(allSessions = false) {
    const accountId = session?.account.id ?? null;
    await stopDaemonLane();
    try {
      await postJson(allSessions ? "/auth/logout-all" : "/auth/logout", {});
    } catch {
      // Local state still needs to return to startup if the API is unavailable.
    }

    await resetClientToStartup(
      accountId,
      allSessions ? "Signed out on every device." : "Signed out."
    );
  }

  const ownerWorkspaceBindings: OwnerWorkspaceBindings = {
    businessId: business?.id ?? null,
    businessPermissions: permissionsForOpenShop(grogoniSessionContext, business?.id ?? null),
    view,
    publicStorefrontUrl,
    asyncActions: { runAction },
    productsState: {
      products,
      productForm,
      stockProductId,
      stockQuantityAfter,
      stockReason,
      setProductForm,
      setStockProductId,
      setStockQuantityAfter,
      setStockReason,
      loadProducts,
      saveProduct,
      deleteProduct,
      adjustStock
    },
    suppliersState: {
      suppliers,
      purchaseReceipts,
      receiptOcrJobs,
      supplierForm,
      setSupplierForm,
      saveSupplier,
      deleteSupplierCard,
      saveSalesAgent,
      deleteSalesAgentCard,
      searchSupplierContacts,
      linkSupplierPhoneContact,
      createSupplierFromPhoneContact,
      linkSalesAgentPhoneContact,
      createSalesAgentFromPhoneContact,
      uploadSupplierReceipt,
      confirmSupplierReceipt
    },
    customersState: { customers, customerForm, setCustomerForm, saveCustomer, loadCustomers },
    invoicesState: {
      invoices,
      invoiceForm,
      invoicePreview,
      setInvoiceForm,
      setInvoicePreview,
      previewInvoice,
      saveInvoice,
      confirmInvoice,
      printInvoice,
      loadInvoices
    },
    networkState: {
      networkGraph,
      networkInvites,
      loadNetworkGraph,
      loadNetworkInvites,
      syncPhoneNetwork,
      syncSocialNetwork,
      requestNetworkRoute,
      approveNetworkRoute,
      rejectNetworkRoute,
      disconnectNetworkSource,
      shareOwnerStorefrontInvite,
      syncOwnerPhoneContacts,
      importContactsFile,
      exportOwnerContacts
    },
    syncState: {
      syncSummary,
      syncQueue,
      offlineCache,
      loadSyncQueue,
      loadOfflineCache,
      replaySyncQueue,
      replaySyncQueueItem
    },
    runtimeHistoryState: {
      runtimeSessions,
      selectedRuntimeHistorySessionId,
      setSelectedRuntimeHistorySessionId,
      runtimeTurns,
      loadRuntimeSessions,
      loadRuntimeTurns,
      createRuntimeHistorySession
    },
    paymentsState: {
      payments,
      invoicePayments,
      customerDebts,
      paymentForm,
      setPaymentForm,
      loadPaymentData,
      recordPayment
    },
    importsState: {
      importForm,
      importJobs,
      activeImportJob,
      selectedImportJobId,
      setImportForm,
      setSelectedImportJobId,
      createDocumentImport,
      updateImportRowLocal,
      saveImportRow,
      confirmImport,
      loadDocumentImports
    },
    logisticsState: {
      logistics,
      logisticsForm,
      setLogisticsForm,
      loadLogistics,
      createLogistics,
      updateLogisticsStatus
    },
    readinessState: {
      securityReview,
      dataExport,
      verificationTier,
      taxConfig,
      deviceTrust,
      complianceForm,
      setComplianceForm,
      loadCompliance,
      createDataExport,
      saveVerificationTier,
      saveTaxConfig,
      saveDeviceTrust,
      betaReadiness,
      betaSupportTickets,
      betaForm,
      setBetaForm,
      loadBetaReadiness,
      updateBetaAccess,
      enableBetaFlags,
      recordBetaDeviceTest,
      createBetaSupportTicket,
      updateBetaSupportTicketStatus,
      recordBetaTelemetry,
      launchReadiness,
      launchIncidents,
      launchForm,
      setLaunchForm,
      loadLaunchReadiness,
      updateLaunchSettings,
      updateLaunchChecklist,
      createLaunchIncident,
      updateLaunchIncidentStatus
    },
    reportsState: { reportSummary, knowledgeSummary, loadReports },
    notificationState: { notificationInbox, loadNotifications, updateNotification },
    storefrontCareState: {
      storefrontCareRequests,
      storefrontMessages,
      storefrontOrders,
      loadStorefrontInbox
    },
    navigationState: { navigateToView, setRoutedProductId, openProduct },
    networkOnboarding:
      session === null ? null : (
        <IdentityNetworkOnboardingCard
          key={session.account.id}
          session={session}
          graph={networkGraph}
          oauthProviders={oauthProviders}
          oauthProvidersLoaded={oauthProvidersLoaded}
          onGoogleContacts={authenticateSocialProfile}
          onPhoneContactsSync={syncSelectedNetworkPhoneContacts}
        />
      ),
    authState: { authenticateSocialProfile, oauthProviders },
    chatThreadState: { setChatMessages, setRuntimeSessionId }
  };

  // One navigation at a time: the one-canvas home (no top bar; screens open by asking) or, with
  // the canvas off, the bottom bar. Either way the menu drawer is for buyers and visitors only.
  const merchantShell = showsMerchantTabs && !isBusinessSetupOpen; // hides the menu drawer
  const sellerCanvas = merchantShell && sellerCanvasEnabled;
  const merchantTabsVisible = merchantShell && !sellerCanvas;
  // The canvas's opening turn: today's summary, posted once a day into the home conversation.
  const canvasTurns = {
    enabled: sellerCanvas,
    shopId: business?.id ?? null,
    view: activeConversation,
    onPosted: (conversationId: string) => void loadConversationThread(conversationId)
  };
  useSellerTodayTurn(canvasTurns);
  useSellerJobTurns({ ...canvasTurns, jobs: agentJobs }); // Kazi's work, as turns
  function openSettingsFromMenu(section: "business" | "agent" | "security") {
    setIsMenuDrawerOpen(false);
    setAgentProfileInitialSection(section);
    openAgentProfile();
  }
  function openMessageHistory() {
    setIsMenuDrawerOpen(false);
    if (view !== "chat" && view !== "home") returnToChat();
    setIsMessagingInboxOpen(true);
  }

  const activeMerchantTab: MerchantTab =
    agentJobsView !== null
      ? "kazi"
      : isWorkspacePanelOpen
        ? "duka"
        : view === "agent"
          ? "mimi"
          : "leo";

  function closeAgentJobs() {
    setAgentJobsView(null);
    setAgentJobsRevision((revision) => revision + 1);
  }

  // What a voice call may open on request ("open my customers", "fungua bidhaa", "close this").
  const voiceNavigation = shellVoiceNavigation({
    seller: mode === "seller",
    hasShop: business !== null,
    merchantTabs: merchantShell,
    screenShown: view !== "chat" && view !== "home",
    jobsOpen: agentJobsView !== null,
    shopHubOpen: isWorkspacePanelOpen,
    selectMerchantTab,
    closeJobs: closeAgentJobs,
    closeShopHub,
    returnToChat,
    openScreen: navigateToView
  });
  // "fungua duka" / "fungua mipangilio" answer with a card in the conversation (seller-menu-turn).
  const canvasNavigation = sellerCanvasNavigation(
    voiceNavigation,
    sellerCanvas ? sellerHomeConversation(activeConversation, business?.id ?? null) : null,
    canvasTurns.onPosted
  );

  function selectMerchantTab(tab: MerchantTab) {
    setIsMenuDrawerOpen(false);
    if (tab !== "kazi" && agentJobsView !== null) closeAgentJobs();
    if (tab !== "duka" && isWorkspacePanelOpen) closeShopHub();
    if (tab === "mimi") {
      setAgentProfileInitialSection(null);
      openAgentProfile();
      return;
    }
    if (view !== "chat" && view !== "home") returnToChat();
    if (tab === "leo") setTodayTaps((taps) => taps + 1);
    if (tab === "leo") setLeoDashboard(true);
    else if (tab === "kazi") setAgentJobsView("list");
    else openShopHub();
  }

  return (
    <OwnerCoreProvider value={ownerCoreValue}>
      <Surface title="Grogoni">
        <div
          className={
            isAuthScreen
              ? "app-frame auth-frame"
              : `app-frame${isCapabilityTraceOpen ? " capability-trace-visible" : ""}`
          }
          data-shell-instance={shellInstanceIdRef.current}
          data-capability-profile={capabilitySettingsRef.current.profile}
          data-commerce-mode={mode === "seller" ? "sell" : "buy"}
          data-shell-view={view}
          data-seller-canvas={sellerCanvas ? "on" : undefined}
        >
          <header className={isAuthScreen ? "top-bar auth-top-bar" : "top-bar"}>
            {!isAuthScreen && !merchantShell ? (
              <button
                className="shell-menu-button"
                type="button"
                aria-label="Open menu"
                aria-expanded={isMenuDrawerOpen}
                onClick={() => setIsMenuDrawerOpen(true)}
              >
                <span aria-hidden="true" />
              </button>
            ) : null}
            {business === null ? (
              <div className="auth-brand-title">
                {isAuthScreen ? (
                  <AppIcon className="auth-header-icon" />
                ) : (
                  <span className="home-brand-mark" aria-hidden="true">
                    S
                  </span>
                )}
                <span>Grogoni</span>
              </div>
            ) : (
              <button
                className="brand-lockup"
                type="button"
                aria-label={`Grogoni home, ${business.name}`}
                onClick={() => selectMerchantTab("leo")}
              >
                <span className="home-brand-mark" aria-hidden="true">
                  S
                </span>
                <span>
                  <strong>Grogoni</strong>
                  <span>{business.name}</span>
                  <small>{shouldShowAuth ? "Saved workspace loaded" : agentSettings.name}</small>
                  <small>{commerceAddressFromGrogoniId(business.grogoniId)}</small>
                </span>
              </button>
            )}
            {isAuthScreen && installPrompt.canInstall ? (
              <button
                className="header-action-button workspace"
                type="button"
                data-testid="install-app-button"
                onClick={() => void installPrompt.installApp()}
              >
                Install app
              </button>
            ) : null}
            {!isAuthScreen ? (
              <>
                <button
                  className={`header-action-button shell-capability-trace-button${
                    isCapabilityTraceOpen ? " on" : ""
                  }`}
                  type="button"
                  aria-pressed={isCapabilityTraceOpen}
                  aria-label={
                    isCapabilityTraceOpen ? "Hide capability calls" : "Show capability calls"
                  }
                  onClick={() => setIsCapabilityTraceOpen((open) => !open)}
                >
                  <span className="capability-trace-icon" aria-hidden="true" />
                </button>
                {merchantShell ? null : (
                  <button
                    className={
                      business === null
                        ? "icon-button shell-agent-button shop-entry-button"
                        : "icon-button shell-agent-button"
                    }
                    type="button"
                    data-testid={business === null ? "shop-entry-button" : "agent-profile-link"}
                    onClick={() => {
                      if (business === null) {
                        switchMode("seller");
                      } else {
                        setAgentProfileInitialSection(null);
                        openAgentProfile();
                      }
                    }}
                    aria-label={business === null ? "Open your shop" : "Account and agent settings"}
                    onPointerEnter={() => prefetchOwnerView("agent", business?.id ?? null)}
                    onFocus={() => prefetchOwnerView("agent", business?.id ?? null)}
                  >
                    {business === null ? (
                      <span className="shop-entry-icon" aria-hidden="true" />
                    ) : (
                      <span aria-hidden="true">{userLabel.slice(0, 1).toUpperCase()}</span>
                    )}
                  </button>
                )}
              </>
            ) : null}
          </header>
          {/* One shell for buying and selling: the seller route renders the same home chrome
              (top bar, thread, suggestion chips, composer) as the marketplace, so sign-in sits
              here in both modes and there is no separate seller mode bar. */}
          {!isAuthScreen && showsSignInEntry ? (
            <nav className="customer-auth-actions" aria-label="Account access">
              <button
                className="header-auth-button secondary"
                type="button"
                data-testid="header-signup-button"
                onClick={() => openAuth("signup")}
              >
                Sign up
              </button>
              <button
                className="header-auth-button"
                type="button"
                data-testid="header-login-button"
                onClick={() => openAuth("login")}
              >
                Log in
              </button>
            </nav>
          ) : null}
          {!isAuthScreen && !merchantShell ? (
            <MenuDrawer
              open={isMenuDrawerOpen}
              hasBusiness={business !== null}
              signedOut={showsSignInEntry}
              onClose={() => setIsMenuDrawerOpen(false)}
              onBrowse={() => {
                setIsMenuDrawerOpen(false);
                browseShops();
              }}
              onMessageHistory={openMessageHistory}
              onGoToShop={() => {
                setIsMenuDrawerOpen(false);
                openShopHub();
              }}
              onShopSettings={() => openSettingsFromMenu("business")}
              onAgentSettings={() => openSettingsFromMenu("agent")}
              onAccountSettings={() => openSettingsFromMenu("security")}
              onSetUpShop={() => {
                setIsMenuDrawerOpen(false);
                switchMode("seller");
              }}
              onLogIn={() => {
                setIsMenuDrawerOpen(false);
                openAuth("login");
              }}
              onSignUp={() => {
                setIsMenuDrawerOpen(false);
                openAuth("signup");
              }}
            />
          ) : null}
          {!isAuthScreen && (
            <OfflineRuntimeNotice
              onReview={() => {
                setAgentProfileInitialSection(null);
                openAgentProfile();
              }}
            />
          )}

          <ShellNotices
            statusMessage={isAuthScreen ? "" : statusMessage}
            working={hasPending}
            accountId={isAuthScreen || authBootstrapPending ? null : (session?.account.id ?? null)}
            signedOut={!isAuthScreen && !authBootstrapPending && session === null}
            onJoinedShop={(shop) => joinStaffShop(shop, setActiveConversationId)}
          />
          {!isAuthScreen &&
          business?.role === "owner" &&
          session !== null &&
          session.account.identityLevel === "device" ? (
            <SecureShopPrompt
              businessId={business.id}
              shopName={business.name}
              onSecured={refreshSession}
            />
          ) : null}
          {!isAuthScreen && session?.account.primaryAuthChannel === "phone" ? (
            <TrustedDeviceApproval key={session.account.id} mode="prompt" />
          ) : null}
          {authBootstrapPending ? (
            <NativeLaunchScreen
              message={bootstrapProgressMessage(
                authBootstrapState,
                business !== null,
                agentSettings.name.trim().length > 0
              )}
            />
          ) : shouldShowAuth && authenticationView === "signup" ? (
            <PhoneSignup
              onAuthenticated={(response) => void completePhoneFirstAuthentication(response)}
              onLogIn={() => openAuth("login")}
              onCancel={browseAsGuest}
            />
          ) : shouldShowAuth ? (
            <PhoneFirstAuthentication
              key={authenticationView}
              remembered={rememberedAccount}
              onAuthenticated={(response) => void completePhoneFirstAuthentication(response)}
              onSignUp={() => openAuth("signup")}
              onForgetRemembered={forgetRememberedOwnerAuth}
              onCancel={browseAsGuest}
            />
          ) : isAccountRestorationOpen && session !== null ? (
            <Suspense fallback={<NativeLaunchScreen message="Opening account restoration…" />}>
              <AccountRestorationPanel
                onRestored={completeAccountRestoration}
                onCancel={() => {
                  setIsAccountRestorationOpen(false);
                  navigateToOwnerRoute({ mode: "marketplace", view: "chat" }, { replace: true });
                  setStatusMessage("Account restoration cancelled.");
                }}
              />
            </Suspense>
          ) : isBusinessSetupOpen && business === null ? (
            <LazyModuleErrorBoundary
              moduleKey={ownerModuleKeys.businessSetupPanel}
              label="Business setup"
            >
              <Suspense fallback={<NativeLaunchScreen message="Opening business setup…" />}>
                <BusinessSetupPanel
                  businessName={businessName}
                  language={language}
                  phoneCountryCode={shopPhoneCountryCode}
                  phoneNumber={shopPhoneNumber || (session?.user.phoneNumberE164 ?? "")}
                  statusMessage={statusMessage}
                  isPending={isPending("business-create") || isPending("owner-phone-save")}
                  onBusinessNameChange={setBusinessName}
                  onLanguageChange={setLanguage}
                  onPhoneCountryCodeChange={setShopPhoneCountryCode}
                  onPhoneNumberChange={setShopPhoneNumber}
                  onCancel={() => {
                    setIsBusinessSetupOpen(false);
                    setStatusMessage(
                      "Business setup cancelled. You can keep browsing the marketplace."
                    );
                  }}
                  onCreateBusiness={(phone) =>
                    void runAction("business-create", () => createBusiness(phone))
                  }
                />
              </Suspense>
            </LazyModuleErrorBoundary>
          ) : (
            <main className="chat-workspace-shell">
              <WhatsAppLinkedStartupGate
                accountId={session?.account.id}
                businessId={business?.id}
                shops={grogoniSessionContext?.shops}
              />
              <ChatSurface
                chatDraft={chatDraft}
                initialEmailSubject={
                  activeConversation?.messages
                    .slice()
                    .reverse()
                    .find((message) => message.provider === "email" && message.subject)?.subject ??
                  ""
                }
                invoices={invoices}
                messages={chatMessages}
                conversations={conversationInbox}
                activeConversationId={activeConversationId}
                participants={activeConversation?.participants ?? []}
                onParticipantsUpdated={(conversationId) => void loadMessagingInbox(conversationId)}
                isInboxOpen={isMessagingInboxOpen}
                isContactTyping={isContactTyping}
                isConfirming={isPending("runtime-confirm")}
                isSending={isPending("chat-send")}
                isBrowserGenerating={isBrowserGenerating}
                securityLabel={
                  isBrowserGenerating
                    ? "On-device · generating"
                    : session === null
                      ? "Sign in for end-to-end encrypted messaging"
                      : isHumanDirectConversation(activeConversation, session)
                        ? "End-to-end encrypted"
                        : activeConversation?.conversation.kind === "storefront"
                          ? "Customer from your shop link"
                          : mode === "seller"
                            ? "Shop assistant"
                            : "Marketplace assistant"
                }
                replyToMessageId={replyToMessageId}
                networkGraph={networkGraph}
                networkDevicePhonebook={devicePhonebook}
                networkInvites={networkInvites}
                onNetworkConnectionAction={runNetworkConnectionAction}
                oauthProviders={oauthProviders}
                oauthProvidersLoaded={oauthProvidersLoaded}
                pendingAttachments={pendingAttachments}
                productForm={productForm}
                productFields={productFields}
                productCount={products.length}
                products={products}
                publicStorefronts={publicStorefronts}
                publicStorefrontsLoading={publicStorefrontsLoading}
                shopPresenceStatus={shopPresenceStatus}
                workspaceOpen={isWorkspacePanelOpen}
                agentJobsView={agentJobsView}
                waitingJobs={waitingJobs}
                {...{ todayTaps, leoDashboard: showsMerchantTabs && leoDashboard }}
                canvas={sellerCanvas}
                agentJobs={agentJobs}
                sellerSettings={
                  business === null ? null : (
                    <HelperQuickSettings
                      business={business}
                      agent={agentSettings}
                      onAgentChange={setAgentSettings}
                    />
                  )
                }
                onOpenAgentJobs={(jobsView = "list") => setAgentJobsView(jobsView)}
                onCloseAgentJobs={closeAgentJobs}
                buyFeed={buyFeed}
                isSearchingBuyFeed={isPending("buy-search")}
                buyCart={buyCart}
                isCheckingOut={isPending("buy-checkout")}
                onAttachmentChange={handleChatAttachmentChange}
                onAddAttachmentFiles={(files) => void addAttachmentFiles(files)}
                onSellerPhotoCapture={(file) => void handleSellerPhotoCapture(file)}
                onStatusBroadcastPosted={handleStatusBroadcastPosted}
                onSearchBuyFeed={(query) => void handleSearchBuyFeed(query)}
                onAddToCart={handleAddToCart}
                onRemoveFromCart={handleRemoveFromCart}
                onCheckout={() => void handleCheckout()}
                onRefreshInvoices={() => {
                  if (business !== null) void loadInvoices(business.id);
                }}
                onBackToChat={returnToChat}
                voiceNavigation={canvasNavigation}
                onConfirm={(token) =>
                  void runAction("runtime-confirm", () => confirmRuntimeAction(token))
                }
                onReject={(token) =>
                  void runAction("runtime-confirm", () => rejectRuntimeAction(token))
                }
                onDraftChange={(draft) => void signalTyping(draft)}
                onSelectConversation={(conversationId) => {
                  setLeoDashboard(false);
                  void selectConversation(conversationId);
                }}
                onCreateConversation={createDirectConversation}
                onCreateAgentSession={(title) =>
                  void runAction("agent-session-create", () => createAgentSession(title))
                }
                onRequireSignIn={requireMessagingSignIn}
                onBrowseAsGuest={browseAsGuest}
                onSignUp={() => openAuth("signup")}
                onLogIn={() => openAuth("login")}
                recognizedDeviceLabel={recognizedDeviceLabel}
                onRefreshPublicStorefronts={(filter) => void loadPublicStorefronts(filter)}
                onConversationPreference={(conversationId, preference) =>
                  void runAction("conversation-preference", () =>
                    updateConversationPreference(conversationId, preference)
                  )
                }
                onRenameConversation={(conversationId, title) =>
                  void runAction("conversation-rename", () =>
                    renameConversation(conversationId, title)
                  )
                }
                recycleBin={recycleBin}
                onDeleteConversation={(conversationId) =>
                  void runAction("conversation-delete", () => deleteConversation(conversationId))
                }
                onRestoreConversation={(conversationId) =>
                  void runAction("conversation-restore", () => restoreConversation(conversationId))
                }
                onLoadRecycleBin={() => void runAction("recycle-bin-load", loadRecycleBin)}
                onEmptyRecycleBin={(conversationIds) =>
                  void runAction("recycle-bin-empty", () => emptyRecycleBin(conversationIds))
                }
                onEnableNotifications={() =>
                  void runAction("push-notifications", requestMessagingNotifications)
                }
                onInboxOpenChange={setIsMessagingInboxOpen}
                onReply={setReplyToMessageId}
                onCancelReply={() => setReplyToMessageId(null)}
                onEditMessage={(messageId, text) =>
                  void runAction("message-edit", () => updateMessageAction(messageId, { text }))
                }
                onDeleteMessage={(messageId) =>
                  void runAction("message-delete", () =>
                    updateMessageAction(messageId, { deleted: true })
                  )
                }
                onReactMessage={(messageId, reaction) =>
                  void runAction(`message-reaction-${messageId}`, () =>
                    updateMessageAction(messageId, { reaction })
                  )
                }
                onAgentFeedback={(messageId, correct) =>
                  void runAction(`agent-feedback-${messageId}`, () =>
                    submitAgentResponseFeedback(messageId, correct)
                  )
                }
                replyVersionDeps={replyVersionDeps}
                onForwardMessage={(messageId, conversationId) =>
                  void runAction("message-forward", () => forwardMessage(messageId, conversationId))
                }
                onRetryMessages={(clientMessageId) =>
                  void runAction("message-retry", () =>
                    retryQueuedMessages({ ...(clientMessageId ? { clientMessageId } : {}) })
                  )
                }
                queuedMessageCount={queuedMessageCount}
                onOpenShop={() => openShopOrBrowse(browseShops)}
                onCloseWorkspace={closeShopHub}
                onOpenWorkspace={openShopHub}
                onNavigate={navigateToView}
                onModeChange={switchMode}
                onProductEdit={(product) => {
                  setProductForm({
                    id: product.id,
                    name: product.name,
                    sku: product.sku ?? "",
                    unit: product.unit,
                    quantity: String(product.quantity),
                    buyingPrice: product.buyingPrice === null ? "" : String(product.buyingPrice),
                    sellingPrice: product.sellingPrice === null ? "" : String(product.sellingPrice),
                    fieldValues: product.fieldValues ?? {}
                  });
                  setStockProductId(product.id);
                  setStockQuantityAfter(String(product.quantity));
                }}
                onProductFieldsSave={(fields) =>
                  void runAction("product-fields-save", () => saveProductFieldStructure(fields))
                }
                onProductFormChange={setProductForm}
                onProductRemove={(productId) =>
                  void runAction("product-delete", () => deleteProduct(productId))
                }
                onProductReset={() => setProductForm(emptyProductForm)}
                onProductSave={async () => (await runAction("product-save", saveProduct)) ?? false}
                onProductsDuplicated={() => {
                  if (business !== null) void loadProducts(business.id);
                }}
                onNetworkDisconnectSource={(sourceId) =>
                  void runAction("network-disconnect", () => disconnectNetworkSource(sourceId))
                }
                onNetworkPhoneContactsSync={syncSelectedNetworkPhoneContacts}
                onNetworkInviteContacts={inviteNetworkContacts}
                onNetworkProviderOAuth={authenticateSocialProfile}
                onNetworkRefresh={() => void loadNetworkGraph({ fresh: true })}
                onRemoveAttachment={removePendingAttachment}
                onStatusChange={updateShopPresenceStatus}
                onOpenAgentProfile={() => openAgentProfile()}
                onCompleteMarketplaceIntro={() => void completeMarketplaceIntro()}
                marketplaceIntroComplete={isMarketplaceIntroComplete}
                marketplaceShortcutOpen={isMarketplaceShortcutOpen}
                onCloseMarketplace={() => setIsMarketplaceShortcutOpen(false)}
                onSend={(draft, provider, subject, invoiceId, options) => {
                  setLeoDashboard(false);
                  const send = () =>
                    void runAction("chat-send", () =>
                      sendChatDraft(draft, provider, subject, invoiceId, options)
                    );
                  // On the canvas, "fungua mipangilio" opens settings instead of being sent.
                  if (!sellerCanvas || pendingAttachments.length > 0) return send();
                  void openCanvasDestination(draft, canvasNavigation, [agentSettings.name]).then(
                    (opened) => opened || send()
                  );
                }}
                channelEndpoints={activeConversation?.channels ?? []}
                onCancelGeneration={() => cancelGeneration()}
                onSmsHandoff={recordSmsHandoff}
                onPlatformHandoff={recordPlatformHandoff}
              >
                {view === "agent" && business !== null ? (
                  <LazyModuleErrorBoundary
                    moduleKey={agentProfileModuleKeys.surface}
                    label="Account and agent settings"
                  >
                    <Suspense fallback={<NativeLaunchScreen message="Opening agent settings…" />}>
                      <AgentProfileSurface
                        initialOpenSection={agentProfileInitialSection}
                        onMessageHistory={merchantShell ? openMessageHistory : null}
                        onBrowseMarketplace={merchantShell ? browseShops : null}
                        onCallHelper={returnToChat}
                        conversationId={activeConversationId}
                        chatMessages={chatMessages}
                        agent={agentSettings}
                        accountId={session?.account.id ?? ""}
                        identityLevel={session?.account.identityLevel ?? "device"}
                        business={business}
                        oauthProviders={oauthProviders}
                        ownerLabel={userLabel}
                        ownerUser={session?.user ?? null}
                        registeredEmail={
                          session?.user.emailAddress ??
                          (session?.account.primaryAuthChannel === "email"
                            ? session.account.primaryAuthDestination
                            : null)
                        }
                        storefrontUrl={publicStorefrontUrl}
                        shops={grogoniSessionContext?.shops ?? []}
                        onSwitchBusiness={switchActiveBusiness}
                        onAgentChange={setAgentSettings}
                        onIdentityLevelChange={(identityLevel) =>
                          setSession((current) =>
                            current === null
                              ? current
                              : { ...current, account: { ...current.account, identityLevel } }
                          )
                        }
                        onAccountMerged={(response) => {
                          acceptAuthenticatedSession(response);
                          setStatusMessage("Accounts joined after identity verification.");
                        }}
                        onOwnerUserChange={(user) =>
                          setSession((current) =>
                            current === null ? current : { ...current, user }
                          )
                        }
                        onBack={returnToChat}
                        onEnableNotifications={requestMessagingNotifications}
                        onDisableNotifications={disableMessagingNotifications}
                        onLogout={() => void runAction("logout", logout)}
                        onLogoutAll={() => void runAction("logout-all", () => logout(true))}
                        onScheduleAccountDeletion={scheduleAccountDeletion}
                        isLoggingOut={isPending("logout") || isPending("logout-all")}
                      />
                    </Suspense>
                  </LazyModuleErrorBoundary>
                ) : view === "chat" || view === "home" || view === "agent" ? null : (
                  <LazyOwnerWorkspace {...ownerWorkspaceBindings} />
                )}
              </ChatSurface>
            </main>
          )}
          {merchantTabsVisible ? (
            <MerchantTabBar
              active={activeMerchantTab}
              waitingCount={waitingJobs}
              onSelect={selectMerchantTab}
            />
          ) : null}
          <footer className="app-credits">
            <span>Karibu Grogoni</span>
            <BuildIdentity />
          </footer>
        </div>
      </Surface>
    </OwnerCoreProvider>
  );
}
