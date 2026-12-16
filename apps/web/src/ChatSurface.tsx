import { GuestTypingIndicator } from "./GuestTypingIndicator";
import { DiscussionMembersButton } from "./DiscussionMembersButton";
import { RegenerateMenuItem, ReplyVersionRow, useReplyVersions } from "./features/reply-versions";
import { useComposerHeightVariable } from "./hooks/useComposerHeightVariable";
import { useSwipeNavigation } from "./hooks/useSwipeNavigation";
import { chatSwipeEnabled } from "./swipe-navigation";
import { Fragment, Suspense, lazy, useEffect, useRef, useState } from "react";
import type { CountryCode } from "libphonenumber-js";
import type { Scope } from "@grogoni/offline-runtime";
import { permanentDaemonDisplayName } from "@grogoni/shared-types";
import { readStableDeviceId } from "./lib/api";
import { detectCapabilitySettings } from "./capability-profile";
import { useChatReadiness, useEscapeKey, useScrollThreadToEnd } from "./hooks/useChatThreadView";
import { AuthenticationActionMessage } from "./AuthenticationActionMessage";
import { RuntimeConfirmationButtons } from "./RuntimeConfirmationButtons";
import { useOwnerCore } from "./hooks/OwnerCoreContext";
import { useChatComposerState } from "./hooks/useChatComposerState";
import { useCompactViewport } from "./hooks/useCompactViewport";
import * as DeferredPanels from "./chat-deferred-panels";
import { conversationTitle, isAssistantConversation } from "./conversation-title";
import { ChatComposer } from "./ChatComposer";
import { readCurrentOwnerRoute } from "./browser-navigation";
import { ConversationAttachmentCard } from "./ConversationAttachmentCard";
import { ConversationListPanel } from "./ConversationListPanel";
import { NewMessageWindow } from "./NewMessageWindow";
import { useFocusComposerAfter, useNewMessage } from "./hooks/useNewMessage";
import { SmsHandoffDialog, SmsHandoffUnavailable } from "./grogoni-application-shared";
import { renderGeneratedSurface } from "./generated-surface-registry";
import {
  DaemonExecutionStatus,
  ConversationExecutionControls
} from "./ConversationExecutionControls";
import { viewLabel } from "./agent-command-engine";
import {
  MessageDeliveryMeta,
  WaitingMessagesButton,
  useDeliveryAttempts
} from "./MessageDeliveryMeta";
import { conversationMessageText, isRedundantAgentErrorMessage } from "./chat-message-plumbing";
import { ShopSign } from "./ShopSign";
import { KangaAvatar } from "./KangaAvatar";
import { counterpartShopId } from "./kanga-identity";
import { ShopHubEntryCard, ShopHubSkeleton } from "./ShopHubEntryCard";
import { LazyModuleErrorBoundary } from "./LazyModuleErrorBoundary";
import { loadLazyModuleWithRecovery, workspaceModuleKeys } from "./lazy-module-recovery";
import { shopHubCopy } from "./shop-hub-copy";
import type { ShopHubSurface } from "./shop-hub-surfaces";
import { workspaceModuleClassName, workspacePanelTitle } from "./workspace-panel-title";
import { StackedModule } from "./StackedModule";
import type { ChatSurfaceProps } from "./chat-surface-contracts";
import { useReadAloud } from "./hooks/useReadAloud";
import { useConversationVoice } from "./hooks/useConversationVoice";
import { ReadAloudButton } from "./ReadAloudButton";
import { AgentTitleRow } from "./AgentTitleRow";
import { VoiceCallSlot, VoiceCallTitle } from "./ChatVoiceCall";
import { useConversationWakeLock } from "./wake-lock/screen-wake-lock";
import { SellerWaitingStrip } from "./SellerWaitingStrip";
import { SellerToday } from "./SellerToday";
import { HomeWelcome, TodayInbox } from "./TodayInbox";
import { SellerHomeOpening } from "./SellerHomeOpening";
import { SellerTodayTurn } from "./seller-today-turn";
import { SellerJobTurn } from "./seller-job-turn";
import { SellerMenuTurn } from "./seller-menu-turn";
import { SellerStockStart } from "./SellerStockStart";
import { SellerHistoryTurn } from "./seller-history";
import { SellerSessionCard, useSellerSession } from "./seller-session";
import { ChatOrderSuggestion } from "./ChatOrderSuggestion";
import { AgentJobsModule } from "./AgentJobsModule";
import { ChatToolTrace } from "./ChatToolTrace";
import { RoomApprovals } from "./RoomApprovals";
export type { ChatSurfaceProps } from "./chat-surface-contracts";
const ShopHub = lazy(() =>
  loadLazyModuleWithRecovery(workspaceModuleKeys.shopHub, () => import("./ShopHub")).then(
    (module) => ({ default: module.ShopHub })
  )
);
// Opened only from the workspace: kept out of the owner route's first load (bundle budget).
const CatalogueNestedCard = lazy(() =>
  loadLazyModuleWithRecovery(
    workspaceModuleKeys.catalogue,
    () => import("./CatalogueNestedCard")
  ).then((module) => ({ default: module.CatalogueNestedCard }))
);

export function ChatSurface({
  activeConversationId,
  participants = [],
  chatDraft,
  initialEmailSubject,
  channelEndpoints,
  children,
  conversations,
  invoices,
  messages,
  isInboxOpen,
  isContactTyping,
  isConfirming,
  isSending,
  isBrowserGenerating,
  securityLabel,
  replyToMessageId,
  marketplaceIntroComplete,
  marketplaceShortcutOpen,
  networkGraph,
  networkDevicePhonebook,
  networkInvites,
  oauthProviders,
  oauthProvidersLoaded,
  pendingAttachments,
  productForm,
  productFields,
  productCount,
  products,
  publicStorefronts,
  publicStorefrontsLoading,
  shopPresenceStatus,
  workspaceOpen,
  agentJobsView = null,
  waitingJobs = 0,
  leoDashboard = false,
  todayTaps = 0,
  canvas = false,
  agentJobs = [],
  sellerSettings = null,
  onOpenAgentJobs,
  onCloseAgentJobs,
  buyFeed,
  isSearchingBuyFeed,
  buyCart,
  isCheckingOut,
  onAttachmentChange,
  onAddAttachmentFiles,
  onSellerPhotoCapture,
  onStatusBroadcastPosted,
  onSearchBuyFeed,
  onAddToCart,
  onRemoveFromCart,
  onCheckout,
  onRefreshInvoices,
  onBackToChat,
  voiceNavigation,
  onCloseMarketplace,
  onCloseWorkspace,
  onDraftChange,
  onSelectConversation,
  onCreateConversation,
  onCreateAgentSession,
  onParticipantsUpdated,
  onRequireSignIn,
  onSignUp,
  onLogIn,
  recognizedDeviceLabel,
  onRefreshPublicStorefronts,
  onConversationPreference,
  onRenameConversation,
  recycleBin,
  onDeleteConversation,
  onRestoreConversation,
  onLoadRecycleBin,
  onEmptyRecycleBin,
  onEnableNotifications,
  onInboxOpenChange,
  onReply,
  onCancelReply,
  onEditMessage,
  replyVersionDeps,
  onDeleteMessage,
  onReactMessage,
  onAgentFeedback,
  onForwardMessage,
  onRetryMessages,
  queuedMessageCount,
  onNavigate,
  onOpenShop,
  onOpenWorkspace,
  onModeChange,
  onOpenAgentProfile,
  onCompleteMarketplaceIntro,
  onProductEdit,
  onProductFieldsSave,
  onProductFormChange,
  onProductRemove,
  onProductReset,
  onProductSave,
  onProductsDuplicated,
  onNetworkDisconnectSource,
  onNetworkPhoneContactsSync,
  onNetworkInviteContacts,
  onNetworkConnectionAction,
  onNetworkProviderOAuth,
  onNetworkRefresh,
  onRemoveAttachment,
  onStatusChange,
  onConfirm,
  onReject,
  onSend,
  onCancelGeneration,
  onSmsHandoff,
  onPlatformHandoff
}: ChatSurfaceProps) {
  // Domain surfaces share this owner context; passing it through OwnerApp would duplicate it.
  const { session, business, agentSettings, setAgentSettings, view, mode } = useOwnerCore();
  const activeView = view;
  const agent = agentSettings;
  const businessId = business?.id ?? null;
  const businessName = business?.name ?? "Your shop";
  const hasBusiness = business !== null;
  const isAuthenticated = session !== null;
  const grogoniId = business?.grogoniId ?? "Not set up yet";
  const smsDefaultCountry = (session?.user.phoneCountryCode as CountryCode | undefined) ?? "KE";
  // Bluetooth "Send via" only makes sense for a business's own device pairing (see
  // peer-messaging.ts) - a signed-out or business-less session never surfaces the option.
  const nearbyScope: Scope | null =
    session !== null && business !== null
      ? { accountId: session.account.id, storeId: business.id, deviceId: readStableDeviceId() }
      : null;

  const isCompactViewport = useCompactViewport();
  // A new message takes the chat window: the open chat's thread and composer step aside until a
  // recipient is chosen.
  const newMessage = useNewMessage({
    canShow: isAuthenticated && activeView === "chat",
    activeConversationId,
    todayTaps,
    onCreateConversation,
    onSelectConversation,
    clearComposer: () => {
      composer.commitDraft("");
      onCancelReply();
      for (const attachment of pendingAttachments) onRemoveAttachment(attachment.id);
    }
  });
  const isNewMessageOpen = newMessage.open;
  const surfaceRef = useComposerHeightVariable(!isNewMessageOpen);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const defaultMessageWindow = useRef(detectCapabilitySettings().messageWindowSize).current;
  const [messageWindowSize, setMessageWindowSize] = useState(defaultMessageWindow);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [assistantDetailsId, setAssistantDetailsId] = useState<string | null>(null);
  // The details belong to the chat they were opened from: close them on navigation or sign-out.
  useEffect(() => setAssistantDetailsId(null), [activeConversationId, isAuthenticated]);
  const [inboxSearch, setInboxSearch] = useState("");
  const [editingTopic, setEditingTopic] = useState<string | null>(null);
  const [isNewSessionOpen, setIsNewSessionOpen] = useState(false);
  const [newSessionTitle, setNewSessionTitle] = useState("");
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [activeMessageMenuId, setActiveMessageMenuId] = useState<string | null>(null);
  const deliveryAttempts = useDeliveryAttempts(activeConversationId);
  const [forwardingMessageId, setForwardingMessageId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const replyVersions = useReplyVersions(replyVersionDeps);
  const readAloud = useReadAloud(undefined, messages, activeConversationId, isSending);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [workspaceCardView, setWorkspaceCardView] = useState<
    | "cards"
    | "catalogue"
    | "addProduct"
    | "editProduct"
    | "deleteProduct"
    | "manageFields"
    | "networkSync"
    | "storefrontPreview"
  >("cards");
  function openShopHubSurface(surface: ShopHubSurface) {
    if (surface.kind === "view") {
      // Close first: leaving /sell/shop restores the plain seller route, and the view change must
      // land after that restore rather than be reset by it.
      onCloseWorkspace();
      onNavigate(surface.view);
    } else {
      setWorkspaceCardView(surface.view);
      if (!workspaceOpen) onOpenWorkspace(); // from a canvas card, the drawer is not open yet
    }
  }
  const showMessageThread = true;
  const activeModuleView = activeView === "chat" || activeView === "home" ? null : activeView;
  const isSessionListView = activeView === "home";
  const showBlankSessionState = isSessionListView && activeConversationId === null;
  const selectedConversation = conversations.find(
    (conversation) => conversation.id === activeConversationId
  );
  const selectedTitle = conversationTitle(selectedConversation);
  // Design D: the other shop's kanga avatar in a customer's shop chat, and the owner's own shop sign
  // in their shop's customer chats. A customer never sees another shop's live presence here: the
  // presence route is members-only (CP2Store.getShopPresence).
  const threadShopId = counterpartShopId(selectedConversation, businessId);
  const ownShopSignVisible =
    mode === "seller" &&
    businessId !== null &&
    selectedConversation?.conversationType === "BUSINESS" &&
    selectedConversation.activeShopId === businessId;
  const isAssistantSelected = isAssistantConversation(selectedConversation);
  // Replies in the permanent daemon conversation come from "My Assistant", not the shop agent.
  const threadAgentName = isAssistantSelected ? permanentDaemonDisplayName : agent.name;
  const isHumanConversation =
    selectedConversation !== undefined &&
    (selectedConversation.hasHumanRecipient ||
      selectedConversation.conversationType === "DIRECT" ||
      selectedConversation.conversationType === "BUSINESS" ||
      selectedConversation.kind !== "personal");
  const replying = isSending || isBrowserGenerating;
  useConversationWakeLock(selectedConversation !== undefined, isHumanConversation, replying);
  const selectedEmailCustomerId = channelEndpoints.find(
    (endpoint) => endpoint.provider === "email"
  )?.customerId;
  const composer = useChatComposerState({
    activeConversationId,
    channelEndpoints,
    chatDraft,
    initialEmailSubject,
    nearbyScope,
    smsDefaultCountry,
    ...(selectedConversation?.hasHumanRecipient
      ? {
          smsFallbackRecipient: {
            recipient: selectedConversation.title ?? "",
            label: selectedConversation.title ?? "SMS recipient"
          }
        }
      : {}),
    onDraftChange,
    onPlatformHandoff,
    onSend
  });
  const {
    commitDraft,
    liveDraft,
    openSmsHandoff,
    dismissSmsHandoffFailure,
    setSmsHandoffRequest,
    smsHandoffFailed,
    smsHandoffRequest
  } = composer;
  const voiceCallOffered =
    isAuthenticated &&
    !isHumanConversation &&
    !!selectedConversation &&
    !selectedConversation.helpTopic;
  // A running call needs only the chat (a failed send refills the composer); starting needs it empty.
  const conversationVoiceAvailable =
    voiceCallOffered &&
    !isNewMessageOpen &&
    activeConversationId !== null &&
    !composer.sendViaBluetooth &&
    (composer.selectedProvider === null || composer.selectedProvider === "grogoni");
  const conversationVoice = useConversationVoice({
    conversationId: activeConversationId,
    accountId: session?.account.id ?? null,
    available: conversationVoiceAvailable,
    busy: isSending || isBrowserGenerating,
    messages,
    send: (text, options) => onSend(text, "grogoni", undefined, undefined, options),
    agentNames: [threadAgentName, agent.name],
    ...(voiceNavigation ? { navigation: voiceNavigation } : {}),
    stopOtherPlayback: () => {
      if (readAloud.speakingId) readAloud.toggle(readAloud.speakingId, "");
    }
  });
  // A shop session (PR 7) is this call with a length; its clock lives here, beside the call.
  const sellerSession = useSellerSession(conversationVoice);
  const visibleConversations = showMessageThread
    ? conversations.filter((conversation) => {
        const query = inboxSearch.trim().toLowerCase();
        if (!query || conversation.helpTopic) return true;
        return (
          (conversationTitle(conversation) ?? "Grogoni agent").toLowerCase().includes(query) ||
          (conversation.lastMessage === null
            ? false
            : conversationMessageText(conversation.lastMessage).toLowerCase().includes(query))
        );
      })
    : [];
  const visibleMessages = showMessageThread
    ? messages.filter((message) => !isRedundantAgentErrorMessage(message.body))
    : [];
  const hiddenMessageCount = Math.max(0, visibleMessages.length - messageWindowSize);
  const windowedMessages = visibleMessages.slice(hiddenMessageCount);

  useEffect(() => {
    if (!workspaceOpen) {
      setWorkspaceCardView("cards");
    }
  }, [workspaceOpen]);

  useEffect(() => setWorkspaceCardView("cards"), [mode]);

  useEffect(() => {
    setMessageWindowSize(defaultMessageWindow);
  }, [activeConversationId, defaultMessageWindow]);

  useEffect(() => setEditingTopic(null), [activeConversationId]);

  useChatReadiness(messages.length);

  useEscapeKey(() => {
    setActiveMessageMenuId(null);
    setForwardingMessageId(null);
    setEditingMessageId(null);
    setDeletingMessageId(null);
    setDeletingConversationId(null);
  });

  const threadChange = `${activeConversationId} ${messages.length} ${workspaceCardView} ${isNewMessageOpen}`;
  useScrollThreadToEnd(messageListRef, showMessageThread, threadChange);

  useFocusComposerAfter(isNewMessageOpen, surfaceRef);
  function startNewMessage() {
    if (readAloud.speakingId) readAloud.toggle(readAloud.speakingId, "");
    setParticipantsOpen(false);
    setAssistantDetailsId(null);
    if (marketplaceSheetOpen) onCloseMarketplace();
    if (workspaceOpen) onCloseWorkspace();
    // On a phone the contact list covers the chat window.
    if (isCompactViewport) onInboxOpenChange(false);
    newMessage.start();
  }

  const conversationListPanelProps = {
    ownBusinessId: businessId,
    onOpenAssistantDetails: setAssistantDetailsId,
    pinnedAgent:
      conversations.find((conversation) => isAssistantConversation(conversation)) ??
      conversations.find(
        (conversation) => !conversation.hasHumanRecipient && !conversation.helpTopic
      ),
    isSessionListView,
    isAuthenticated,
    // Lets the inbox name a chat started from Phone Contacts by the owner's saved contact name.
    devicePhonebook: networkDevicePhonebook,
    inboxSearch,
    setInboxSearch,
    onNewMessage: startNewMessage,
    isNewSessionOpen,
    setIsNewSessionOpen,
    newSessionTitle,
    setNewSessionTitle,
    visibleConversations,
    activeConversationId,
    onCreateAgentSession,
    onRequireSignIn,
    onEnableNotifications,
    ...newMessage.listActions,
    onInboxOpenChange,
    onConversationPreference,
    onOpenRecycleBin: () => {
      setIsRecycleBinOpen(true);
      onLoadRecycleBin();
    },
    deletingConversationId,
    setDeletingConversationId,
    onDeleteConversation
  };

  // Buying and selling share one home surface: an agent chat with nothing in it yet shows the
  // same welcome and suggestion chips whichever mode the route is in.
  const isHomeConversation = activeModuleView === null;
  const isHomeEmpty =
    isHomeConversation &&
    !isHumanConversation &&
    visibleMessages.every((message) => message.id === "welcome");

  // Leo: a shop owner's empty home opens on today's answers (SellerToday) instead of the welcome.
  const sellerHome = mode === "seller" && hasBusiness;
  const showSellerToday =
    sellerHome && isHomeConversation && !isHumanConversation && (isHomeEmpty || leoDashboard);
  // Leo's numbers come from the invoices, and invoices only refresh themselves on the pos/invoices/
  // payments/logistics views: reload them each time Leo opens so an order placed by a buyer
  // elsewhere shows up without visiting one of those first (audit A27/A28).
  useEffect(() => {
    if (showSellerToday) onRefreshInvoices();
    // Only on opening Leo; the callback's identity changes every render.
  }, [showSellerToday]);

  // An empty shop's canvas opens on adding stock first (SellerStockStart), then today's numbers.
  const sellerToday = (
    <>
      {canvas && businessId !== null ? (
        <SellerStockStart businessId={businessId} onSay={commitDraft} />
      ) : null}
      <SellerToday
        businessName={businessName}
        businessId={businessId}
        invoices={invoices}
        products={products}
        waitingJobs={waitingJobs}
        onOpenJobs={() => onOpenAgentJobs?.("list")}
        onOpenInvoices={() => onNavigate("invoices")}
        onOpenCatalogue={() => {
          setWorkspaceCardView("catalogue");
          onOpenWorkspace();
        }}
        onOpenReports={() => onNavigate("reports")}
        onSell={() => onNavigate("pos")}
        onProductPhoto={onSellerPhotoCapture}
      />
    </>
  );

  const todayInboxProps = {
    conversations,
    homeConversationId: activeConversationId,
    devicePhonebook: networkDevicePhonebook,
    ownBusinessId: businessId,
    onSelectConversation,
    onCreateConversation: newMessage.listActions.onCreateConversation,
    onNewMessage: startNewMessage,
    onOpenContactBook: () => onNavigate("network"),
    onOpenAllMessages: () => onInboxOpenChange(true)
  };

  const homeMessages = windowedMessages.filter(
    (message) => (!isHomeConversation && !isHumanConversation) || message.id !== "welcome"
  );

  const marketplaceSheetOpen =
    activeModuleView === null && mode === "marketplace" && marketplaceShortcutOpen;
  // Left opens the contact book, right opens the shop; only from the bare chat (see
  // swipe-navigation.ts and docs/frontend/frontend.md "Chat gestures").
  useSwipeNavigation(surfaceRef, {
    enabled: chatSwipeEnabled({
      moduleOpen: activeModuleView !== null || agentJobsView !== null,
      workspaceOpen,
      inboxCoversChat: isCompactViewport && showMessageThread && isInboxOpen,
      overlays: [
        marketplaceSheetOpen,
        isRecycleBinOpen,
        isNewMessageOpen,
        isNewSessionOpen,
        smsHandoffRequest !== null,
        forwardingMessageId !== null,
        activeMessageMenuId !== null,
        editingMessageId !== null,
        participantsOpen,
        assistantDetailsId !== null
      ]
    }),
    onSwipeLeft: () => onNavigate("network"),
    onSwipeRight: onOpenShop
  });

  const storefrontPreview = (onDone: () => void) => (
    <DeferredPanels.StorefrontPreviewCard
      businessName={businessName}
      grogoniId={grogoniId}
      onBack={() => setWorkspaceCardView("cards")}
      onDraft={commitDraft}
      onDone={onDone}
    />
  );

  return (
    <div
      ref={surfaceRef}
      className={`chat-surface ${showMessageThread && isInboxOpen ? "inbox-open" : ""}`}
    >
      {showMessageThread ? (
        isCompactViewport ? (
          <StackedModule
            embedded
            moduleId="messenger-inbox"
            className={`messenger-inbox-module ${isSessionListView ? "sessions-view" : ""}`}
            open={isInboxOpen}
            title="Messages"
            onClose={() => onInboxOpenChange(false)}
          >
            <ConversationListPanel showHeading={false} {...conversationListPanelProps} />
          </StackedModule>
        ) : (
          <aside
            className={`messenger-inbox ${isInboxOpen ? "open" : ""} ${
              isSessionListView ? "sessions-view" : ""
            }`}
            aria-label="Conversations"
          >
            <ConversationListPanel showHeading={true} {...conversationListPanelProps} />
          </aside>
        )
      ) : null}
      <section
        className="messenger-thread"
        aria-label={showBlankSessionState ? "New chat" : (selectedTitle ?? "Chat")}
      >
        {isNewMessageOpen ? (
          <NewMessageWindow
            contacts={networkDevicePhonebook}
            recent={conversations}
            onChoose={newMessage.choose}
            onOpen={newMessage.select}
            onSms={(recipient, label) => openSmsHandoff(recipient, label, "")}
            onClose={newMessage.close}
          />
        ) : showMessageThread && !isHomeEmpty && isHumanConversation ? (
          <header className="messenger-thread-header">
            {threadShopId !== null ? (
              <KangaAvatar
                className="thread-avatar"
                shopId={threadShopId}
                name={selectedTitle ?? agent.name}
              />
            ) : (
              <span
                className={`thread-avatar ${mode === "seller" ? "sell" : "buy"}`}
                aria-hidden="true"
              >
                {(showBlankSessionState ? "New chat" : (selectedTitle ?? agent.name))
                  .trim()
                  .slice(0, 1)
                  .toUpperCase()}
              </span>
            )}
            <div>
              {editingTopic !== null ? (
                <form
                  className="thread-topic-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (activeConversationId !== null) {
                      onRenameConversation(activeConversationId, editingTopic);
                    }
                    setEditingTopic(null);
                  }}
                >
                  <label>
                    <span className="visually-hidden">Conversation topic</span>
                    <input
                      autoFocus
                      value={editingTopic}
                      onChange={(event) => setEditingTopic(event.target.value)}
                    />
                  </label>
                  <button type="submit" disabled={editingTopic.trim().length === 0}>
                    Save
                  </button>
                  <button type="button" onClick={() => setEditingTopic(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="thread-topic-button"
                  disabled={selectedConversation === undefined || !!selectedConversation.helpTopic}
                  aria-label={
                    isAssistantSelected
                      ? "Open My Assistant details"
                      : selectedConversation?.helpTopic
                        ? "Help topic"
                        : "Edit conversation topic"
                  }
                  onClick={() =>
                    isAssistantSelected && activeConversationId !== null
                      ? setAssistantDetailsId(activeConversationId)
                      : setEditingTopic(selectedTitle ?? agent.name)
                  }
                >
                  <strong>{selectedTitle ?? agent.name}</strong>
                </button>
              )}
              <DiscussionMembersButton
                participants={participants}
                onOpen={() => setParticipantsOpen(true)}
              />
              <small>
                {selectedConversation?.helpTopic
                  ? "Help · Ask your agent"
                  : showBlankSessionState
                    ? "Not started yet"
                    : isContactTyping
                      ? "typing…"
                      : securityLabel}
              </small>
            </div>
            {ownShopSignVisible ? (
              <span className="thread-shop-sign">
                <ShopSign status={shopPresenceStatus} onChange={onStatusChange} />
              </span>
            ) : null}
            {!showBlankSessionState ? (
              <WaitingMessagesButton count={queuedMessageCount} onSend={onRetryMessages} />
            ) : null}
            <ConversationExecutionControls
              conversation={selectedConversation}
              businessId={hasBusiness ? businessId : null}
            />
          </header>
        ) : !isHumanConversation && !showBlankSessionState ? (
          // Agent chats keep the home layout (no thread header), so waiting messages surface here.
          <WaitingMessagesButton count={queuedMessageCount} onSend={onRetryMessages} />
        ) : null}
        <div
          className={`message-list${isHomeEmpty ? " home-empty-messages" : ""}`}
          aria-live="polite"
          ref={messageListRef}
          hidden={isNewMessageOpen}
        >
          {voiceCallOffered ? (
            <VoiceCallTitle
              voice={conversationVoice}
              available={
                conversationVoiceAvailable &&
                replyToMessageId === null &&
                pendingAttachments.length === 0 &&
                liveDraft.trim() === ""
              }
              agentName={threadAgentName}
            />
          ) : null}
          {/* An owner sees waiting orders and customers on home in either mode. */}
          {hasBusiness &&
          isHomeConversation &&
          !isHumanConversation &&
          !showSellerToday &&
          !canvas ? (
            <SellerWaitingStrip
              invoices={invoices}
              conversations={conversations}
              onOpenOrders={() => onNavigate("invoices")}
              onOpenChats={() => onInboxOpenChange(true)}
            />
          ) : null}
          {showSellerToday ? (
            <SellerHomeOpening>{sellerToday}</SellerHomeOpening>
          ) : isHomeEmpty ? (
            <HomeWelcome inbox={isAuthenticated ? todayInboxProps : null} />
          ) : null}
          {mode === "marketplace" &&
          activeModuleView === null &&
          recognizedDeviceLabel !== null &&
          visibleMessages.filter((message) => message.id !== "welcome").length === 0 ? (
            <button className="recognized-device-pill" type="button" onClick={onLogIn}>
              <span className="recognized-device-dot" aria-hidden="true" />
              <span>{recognizedDeviceLabel}</span>
            </button>
          ) : null}
          {showBlankSessionState && !isHomeEmpty ? (
            <div className="blank-session-state" role="status">
              <h3>Start a new chat</h3>
              <p>Ask your Grogoni agent anything, or pick a chat from the list.</p>
              <button
                type="button"
                onClick={() => (isAuthenticated ? onCreateAgentSession() : onRequireSignIn())}
              >
                New chat
              </button>
            </div>
          ) : null}
          {hiddenMessageCount > 0 ? (
            <button
              className="load-older-messages"
              type="button"
              onClick={() => setMessageWindowSize((size) => size + defaultMessageWindow)}
            >
              Load {Math.min(hiddenMessageCount, defaultMessageWindow)} older messages
            </button>
          ) : null}
          {(showSellerToday ? [] : homeMessages).map((message) =>
            message.system ? (
              // Server-authored notes (a voice call's record, a member added) belong to no one.
              <p className="message-system" role="note" key={message.id}>
                {message.body}
              </p>
            ) : (
              <Fragment key={message.id}>
                <article
                  className={`message ${message.author}`}
                  data-testid={message.id === "welcome" ? "welcome-message" : undefined}
                >
                  <span className="message-author">
                    {message.author === "merchant" ? (
                      "You"
                    ) : message.author === "contact" ? (
                      (message.authorLabel ?? "Contact")
                    ) : (
                      <AgentTitleRow
                        assistantName={isAssistantSelected ? permanentDaemonDisplayName : null}
                        agentName={agent.name}
                        hasBusiness={hasBusiness}
                        onOpenAssistant={() => setAssistantDetailsId(activeConversationId)}
                        onOpenAgentProfile={onOpenAgentProfile}
                        presence={mode === "seller" && hasBusiness ? shopPresenceStatus : null}
                        onPresenceChange={onStatusChange}
                      />
                    )}
                  </span>
                  {message.replyToMessageId ? (
                    <small className="message-context">Reply</small>
                  ) : null}
                  {message.forwardedFromMessageId ? (
                    <small className="message-context">Forwarded</small>
                  ) : null}
                  <p className={message.deletedAt ? "deleted-message" : undefined}>
                    {message.author === "grogoniclaw" ? (
                      <AuthenticationActionMessage message={message.body} />
                    ) : (
                      message.body
                    )}
                  </p>
                  {message.execution ? (
                    <DaemonExecutionStatus
                      execution={message.execution}
                      label={isAssistantSelected ? permanentDaemonDisplayName : "Background task"}
                    />
                  ) : null}
                  {message.author === "grogoniclaw" ? (
                    <ChatToolTrace content={message.content} />
                  ) : null}
                  {message.content?.type === "seller-today" &&
                  message.content.shopId === businessId ? (
                    <SellerTodayTurn day={message.content.day} onShown={onRefreshInvoices}>
                      {sellerToday}
                    </SellerTodayTurn>
                  ) : null}
                  {message.content?.type === "seller-job" &&
                  message.content.shopId === businessId ? (
                    <SellerJobTurn
                      businessId={businessId}
                      turnId={message.content.turnId}
                      jobs={agentJobs}
                    />
                  ) : null}
                  {message.content?.type === "seller-history" &&
                  message.content.shopId === businessId ? (
                    <SellerHistoryTurn
                      businessId={businessId}
                      name={message.content.name}
                      since={message.content.since}
                      conversations={conversations}
                      devicePhonebook={networkDevicePhonebook}
                      onSelectConversation={onSelectConversation}
                    />
                  ) : null}
                  {message.content?.type === "seller-menu" &&
                  message.content.shopId === businessId ? (
                    <SellerMenuTurn
                      menu={message.content.menu}
                      settings={sellerSettings}
                      session={
                        <SellerSessionCard
                          session={sellerSession}
                          available={conversationVoiceAvailable && liveDraft.trim() === ""}
                        />
                      }
                      messages={
                        <TodayInbox {...todayInboxProps} role="seller">
                          {null}
                        </TodayInbox>
                      }
                      onOpenSurface={openShopHubSurface}
                      onOpenShopHub={onOpenWorkspace}
                      onOpenSettings={onOpenAgentProfile}
                    />
                  ) : null}
                  {message.content?.type === "owner-controls" &&
                  message.content.shopId === businessId ? (
                    <ShopHubEntryCard onOpen={onOpenWorkspace} />
                  ) : null}
                  {renderGeneratedSurface(message.content, {
                    businessId,
                    onStatusBroadcastPosted
                  })}
                  {message.attachments !== undefined && message.attachments.length > 0 ? (
                    <div className="message-attachments" aria-label="Message attachments">
                      {message.attachments.map((attachment) => (
                        <ConversationAttachmentCard attachment={attachment} key={attachment.id} />
                      ))}
                    </div>
                  ) : null}
                  <MessageDeliveryMeta
                    message={message}
                    attempts={deliveryAttempts}
                    onRetry={() => onRetryMessages(message.clientMessageId ?? message.id)}
                  />
                  {message.reactions?.length ? (
                    <div className="message-reactions" aria-label="Reactions">
                      {message.reactions.map((reaction) => (
                        <span key={`${reaction.actorId}-${reaction.emoji}`}>{reaction.emoji}</span>
                      ))}
                    </div>
                  ) : null}
                  <ReplyVersionRow message={message} thread={messages} controls={replyVersions} />
                  {!message.deletedAt &&
                  !conversationVoice.enabled &&
                  message.deviceOnlyIn === undefined &&
                  !message.id.startsWith("welcome") ? (
                    <div className="message-actions">
                      <button type="button" onClick={() => onReply(message.id)}>
                        Reply
                      </button>
                      {message.author === "grogoniclaw" && !conversationVoice.enabled ? (
                        <ReadAloudButton
                          readAloud={readAloud}
                          messageId={message.id}
                          text={message.body}
                        />
                      ) : null}
                      <button
                        type="button"
                        aria-expanded={activeMessageMenuId === message.id}
                        aria-haspopup="menu"
                        onClick={() =>
                          setActiveMessageMenuId(
                            activeMessageMenuId === message.id ? null : message.id
                          )
                        }
                      >
                        More
                      </button>
                      {activeMessageMenuId === message.id ? (
                        <div className="message-action-menu" role="menu">
                          {message.author === "grogoniclaw" ? (
                            <>
                              <button
                                type="button"
                                aria-label="Mark agent response correct"
                                onClick={() => {
                                  setActiveMessageMenuId(null);
                                  onAgentFeedback(message.id, true);
                                }}
                              >
                                Correct
                              </button>
                              <button
                                type="button"
                                aria-label="Flag agent response as incorrect"
                                onClick={() => {
                                  setActiveMessageMenuId(null);
                                  onAgentFeedback(message.id, false);
                                }}
                              >
                                Incorrect
                              </button>
                            </>
                          ) : null}
                          <RegenerateMenuItem
                            controls={replyVersions}
                            message={message}
                            thread={messages}
                            onChosen={() => setActiveMessageMenuId(null)}
                          />
                          {["👍", "❤️", "😂", "😮", "🙏"].map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              aria-label={`React ${emoji}`}
                              onClick={() => {
                                setActiveMessageMenuId(null);
                                onReactMessage(message.id, emoji);
                              }}
                            >
                              {emoji}
                            </button>
                          ))}
                          {message.author === "merchant" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessageId(message.id);
                                setEditingMessageText(message.body);
                                setActiveMessageMenuId(null);
                              }}
                            >
                              Edit
                            </button>
                          ) : null}
                          {message.author === "merchant" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingMessageId(message.id);
                                setActiveMessageMenuId(null);
                              }}
                            >
                              Delete
                            </button>
                          ) : null}
                          <button type="button" onClick={() => setForwardingMessageId(message.id)}>
                            Forward
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {editingMessageId === message.id ? (
                    <form
                      className="message-inline-action"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const text = editingMessageText.trim();
                        if (text.length === 0) return;
                        onEditMessage(message.id, text);
                        setEditingMessageId(null);
                      }}
                    >
                      <label>
                        Edit message
                        <input
                          autoFocus
                          value={editingMessageText}
                          onChange={(event) => setEditingMessageText(event.target.value)}
                        />
                      </label>
                      <button type="submit" disabled={editingMessageText.trim().length === 0}>
                        Save edit
                      </button>
                      <button type="button" onClick={() => setEditingMessageId(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : null}
                  {deletingMessageId === message.id ? (
                    <div
                      className="message-inline-action"
                      role="alertdialog"
                      aria-label="Delete message?"
                    >
                      <span>Delete this message?</span>
                      <button
                        className="danger"
                        type="button"
                        onClick={() => {
                          onDeleteMessage(message.id);
                          setDeletingMessageId(null);
                        }}
                      >
                        Delete message
                      </button>
                      <button type="button" onClick={() => setDeletingMessageId(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : null}
                  {forwardingMessageId === message.id ? (
                    <div className="forward-picker">
                      <span>Forward to:</span>
                      {conversations
                        .filter((conversation) => conversation.id !== activeConversationId)
                        .map((conversation) => (
                          <button
                            type="button"
                            key={conversation.id}
                            onClick={() => {
                              onForwardMessage(message.id, conversation.id);
                              setForwardingMessageId(null);
                            }}
                          >
                            {conversationTitle(conversation) ?? "Grogoni agent"}
                          </button>
                        ))}
                      <button type="button" onClick={() => setForwardingMessageId(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : null}
                  {message.confirmationToken !== undefined ? (
                    <RuntimeConfirmationButtons
                      token={message.confirmationToken}
                      pending={isConfirming}
                      onConfirm={onConfirm}
                      onReject={onReject}
                    />
                  ) : null}
                </article>
              </Fragment>
            )
          )}
          <GuestTypingIndicator thread={activeConversationId} name={threadAgentName} />
        </div>
        <StackedModule
          moduleId="owner-management"
          className={mode === "seller" ? "sell-module" : "buy-module"}
          open={activeModuleView !== null}
          title={activeModuleView === null ? "Grogoni" : viewLabel(activeModuleView)}
          onClose={onBackToChat}
        >
          {children}
        </StackedModule>
        <StackedModule
          embedded={isCompactViewport}
          moduleId="marketplace"
          className="buy-module"
          open={marketplaceSheetOpen}
          title="Marketplace"
          onClose={onCloseMarketplace}
        >
          {workspaceCardView === "storefrontPreview" ? (
            storefrontPreview(onCloseMarketplace)
          ) : (
            <DeferredPanels.MarketplaceModeCard
              businessId={businessId}
              onProductsDuplicated={onProductsDuplicated}
              businessName={businessName}
              hasBusiness={hasBusiness}
              isAuthenticated={isAuthenticated}
              isIntro={!marketplaceIntroComplete}
              isLoadingStorefronts={publicStorefrontsLoading}
              productCount={productCount}
              publicStorefronts={publicStorefronts}
              grogoniId={grogoniId}
              buyFeed={buyFeed}
              isSearchingBuyFeed={isSearchingBuyFeed}
              buyCart={buyCart}
              isCheckingOut={isCheckingOut}
              onCompleteIntro={onCompleteMarketplaceIntro}
              onOpenStore={() => setWorkspaceCardView("storefrontPreview")}
              onPrompt={commitDraft}
              onRefreshStorefronts={onRefreshPublicStorefronts}
              onSell={() => onModeChange("seller")}
              onSearchBuyFeed={onSearchBuyFeed}
              onAddToCart={onAddToCart}
              onRemoveFromCart={onRemoveFromCart}
              onCheckout={onCheckout}
              onSignUp={onSignUp}
            />
          )}
        </StackedModule>
        <StackedModule
          embedded={isCompactViewport}
          moduleId="workspace"
          className={workspaceModuleClassName(workspaceCardView, mode)}
          open={workspaceOpen}
          title={workspacePanelTitle(workspaceCardView)}
          onClose={onCloseWorkspace}
        >
          {workspaceCardView === "cards" ? (
            businessId !== null ? (
              <LazyModuleErrorBoundary
                moduleKey={workspaceModuleKeys.shopHub}
                label={shopHubCopy().title}
              >
                <Suspense fallback={<ShopHubSkeleton label={shopHubCopy().loading} />}>
                  <ShopHub
                    businessId={businessId}
                    businessName={businessName}
                    grogoniId={grogoniId}
                    onOpenSurface={openShopHubSurface}
                    onAskAgent={(draft) => {
                      commitDraft(draft);
                      onCloseWorkspace();
                    }}
                  />
                </Suspense>
              </LazyModuleErrorBoundary>
            ) : (
              <div className="record-form">
                <p>No shop yet.</p>
                <button type="button" onClick={() => onModeChange("seller")}>
                  Set up your shop
                </button>
              </div>
            )
          ) : workspaceCardView === "networkSync" ? (
            <DeferredPanels.NetworkSyncNestedCard
              onMessageContact={(nodeId, name) => {
                void onCreateConversation(`network-node:${nodeId}`, name);
                onCloseWorkspace();
              }}
              graph={networkGraph}
              devicePhonebook={networkDevicePhonebook}
              networkInvites={networkInvites}
              onConnectionAction={onNetworkConnectionAction}
              oauthProviders={oauthProviders}
              oauthProvidersLoaded={oauthProvidersLoaded}
              onBack={() => setWorkspaceCardView("cards")}
              onDisconnectSource={onNetworkDisconnectSource}
              onOAuthProvider={onNetworkProviderOAuth}
              onPhoneContactsSync={onNetworkPhoneContactsSync}
              onInviteContacts={onNetworkInviteContacts}
              onRefresh={onNetworkRefresh}
            />
          ) : workspaceCardView === "storefrontPreview" ? (
            storefrontPreview(onCloseWorkspace)
          ) : (
            <LazyModuleErrorBoundary moduleKey={workspaceModuleKeys.catalogue} label="Catalogue">
              <Suspense fallback={<p className="record-form">Opening catalogue…</p>}>
                <CatalogueNestedCard
                  businessId={businessId}
                  form={productForm}
                  fields={productFields}
                  products={products}
                  view={workspaceCardView}
                  onBack={() =>
                    setWorkspaceCardView(workspaceCardView === "catalogue" ? "cards" : "catalogue")
                  }
                  onChangeForm={onProductFormChange}
                  onDeleteProduct={onProductRemove}
                  onEditProduct={onProductEdit}
                  onProductsDuplicated={onProductsDuplicated}
                  onOpenAdd={() => {
                    onProductReset();
                    setWorkspaceCardView("addProduct");
                  }}
                  onOpenDelete={() => setWorkspaceCardView("deleteProduct")}
                  onOpenEdit={() => {
                    if (products[0] !== undefined) onProductEdit(products[0]);
                    setWorkspaceCardView("editProduct");
                  }}
                  onOpenFields={() => setWorkspaceCardView("manageFields")}
                  onOpenProduct={(product) => {
                    onProductEdit(product);
                    setWorkspaceCardView("editProduct");
                  }}
                  onSaveFields={onProductFieldsSave}
                  onSaveProduct={async () => {
                    if (await onProductSave()) setWorkspaceCardView("catalogue");
                  }}
                />
              </Suspense>
            </LazyModuleErrorBoundary>
          )}
        </StackedModule>
        {business !== null ? (
          <AgentJobsModule
            view={agentJobsView}
            embedded={isCompactViewport}
            business={business}
            agent={agentSettings}
            onAgentChange={setAgentSettings}
            onClose={() => onCloseAgentJobs?.()}
            onOpenConversation={onSelectConversation}
          />
        ) : null}
        {isRecycleBinOpen ? (
          <DeferredPanels.ChatRecycleBinPanel
            mode={mode}
            isRecycleBinOpen={isRecycleBinOpen}
            setIsRecycleBinOpen={setIsRecycleBinOpen}
            recycleBin={recycleBin}
            onRestoreConversation={onRestoreConversation}
            onEmptyRecycleBin={onEmptyRecycleBin}
          />
        ) : null}
        {activeModuleView === null &&
        !isNewMessageOpen &&
        !isHumanConversation &&
        visibleMessages.filter((message) => message.id !== "welcome").length === 0 ? (
          <DeferredPanels.MarketplaceHome
            signedIn={isAuthenticated}
            hasBusiness={hasBusiness}
            mode={mode}
            onCreateShop={() => onModeChange("seller")}
            onPrompt={commitDraft}
            feed={buyFeed}
            isSearching={isSearchingBuyFeed}
            cart={buyCart}
            isCheckingOut={isCheckingOut}
            onSearch={onSearchBuyFeed}
            onAddToCart={onAddToCart}
            onRemoveFromCart={onRemoveFromCart}
            onCheckout={onCheckout}
          />
        ) : null}
        {assistantDetailsId !== null ? (
          <DeferredPanels.AssistantDetailsPanel
            key={assistantDetailsId}
            conversationId={assistantDetailsId}
            onClose={() => setAssistantDetailsId(null)}
          />
        ) : null}
        {participantsOpen ? (
          <DeferredPanels.ChatParticipantsPanel
            key={activeConversationId}
            conversationId={activeConversationId}
            contacts={networkDevicePhonebook}
            onClose={() => setParticipantsOpen(false)}
            onUpdated={onParticipantsUpdated ?? onSelectConversation}
          />
        ) : null}
        <VoiceCallSlot
          hidden={isNewMessageOpen}
          voice={conversationVoice}
          agentName={threadAgentName}
        >
          <ChatOrderSuggestion
            {...{
              sellerHome,
              isHumanConversation,
              businessId,
              threadShopId,
              products,
              onAddToCart
            }}
            messages={visibleMessages}
            onUseReply={composer.updateLiveDraft}
          />
          {isHumanConversation ? (
            <RoomApprovals businessId={businessId} conversationId={activeConversationId} />
          ) : null}
          <ChatComposer
            onAddParticipants={() =>
              isAuthenticated ? setParticipantsOpen(true) : onRequireSignIn()
            }
            agentControlsAvailable={!isHumanConversation}
            audienceLabel={
              isHumanConversation
                ? selectedConversation?.conversationType === "BUSINESS"
                  ? "Business conversation · messages go to people"
                  : "Discussion · messages go to participants"
                : undefined
            }
            activeAgentName={agent.name}
            agent={agentSettings}
            business={business}
            channelEndpoints={channelEndpoints}
            composer={composer}
            invoices={invoices}
            isAuthenticated={isAuthenticated}
            isBrowserGenerating={isBrowserGenerating}
            isSending={isSending}
            isOpening={
              activeConversationId === null && readCurrentOwnerRoute()?.conversationId != null
            }
            activeConversationId={activeConversationId}
            mode={mode}
            pendingAttachments={pendingAttachments}
            replyToMessageId={replyToMessageId}
            selectedConversationTitle={selectedTitle ?? ""}
            selectedEmailCustomerId={selectedEmailCustomerId}
            onAgentChange={setAgentSettings}
            onAttachmentChange={onAttachmentChange}
            onAddAttachmentFiles={onAddAttachmentFiles}
            onCancelGeneration={onCancelGeneration}
            onCancelReply={onCancelReply}
            onOpenAgentProfile={onOpenAgentProfile}
            onRemoveAttachment={onRemoveAttachment}
            onRequireSignIn={onRequireSignIn}
            onSellerPhotoCapture={onSellerPhotoCapture}
          />
        </VoiceCallSlot>
        {smsHandoffRequest !== null ? (
          <Suspense fallback={null}>
            <SmsHandoffDialog
              key={`${smsHandoffRequest.recipient}:${smsHandoffRequest.body}`}
              {...smsHandoffRequest}
              defaultCountry={smsDefaultCountry}
              hasAttachments={!isNewMessageOpen && pendingAttachments.length > 0}
              onClose={() => setSmsHandoffRequest(null)}
              onRecord={onSmsHandoff}
            />
          </Suspense>
        ) : null}
        <SmsHandoffUnavailable open={smsHandoffFailed} onClose={dismissSmsHandoffFailure} />
      </section>
    </div>
  );
}
