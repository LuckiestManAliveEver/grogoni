import type { CallNavigation } from "./messaging/conversation-voice";
import type { ShopDirectoryFilter } from "./shop-directory";
import type { ChangeEvent, ReactNode } from "react";

import type {
  AgentJobSummary,
  BuyFeedSummary,
  BuyResultSummary,
  ChannelEndpointSummary,
  ChannelProvider,
  ConversationInboxItem,
  ConversationParticipantSummary,
  MessageHandoffStatus,
  NetworkInviteSummary,
  ProductFieldDefinition,
  RecycleBinStatusSummary
} from "@grogoni/shared-types";

import type { ChatAttachment, ChatMessage, ShellView, GrogoniMode } from "./app-shell";
import type { NetworkConnectionAction } from "./hooks/useNetworkState";
import type { ReplyVersionDeps } from "./features/reply-versions";
import type { DevicePhonebookContact } from "./phonebook-directory";
import type { InviteOutcome } from "./phonebook-sync";
import type {
  BuyCartItem,
  ContactPickerContact,
  InvoiceSummary,
  NetworkGraphSummary,
  OAuthProviderSummary,
  ProductFieldDraft,
  ProductFormState,
  ProductSummary,
  PublicStorefrontSummary,
  ShopPresenceStatus,
  SocialSignupProvider
} from "./grogoni-application-shared";

export interface ChatSurfaceProps {
  activeConversationId: string | null;
  participants?: ConversationParticipantSummary[];
  chatDraft: string;
  initialEmailSubject: string;
  channelEndpoints: ChannelEndpointSummary[];
  children: ReactNode;
  conversations: ConversationInboxItem[];
  invoices: InvoiceSummary[];
  messages: ChatMessage[];
  isInboxOpen: boolean;
  isContactTyping: boolean;
  isConfirming: boolean;
  isSending: boolean;
  isBrowserGenerating: boolean;
  securityLabel: string;
  replyToMessageId: string | null;
  marketplaceIntroComplete: boolean;
  marketplaceShortcutOpen: boolean;
  networkGraph: NetworkGraphSummary | null;
  networkDevicePhonebook: DevicePhonebookContact[];
  networkInvites: NetworkInviteSummary[];
  oauthProviders: OAuthProviderSummary[];
  oauthProvidersLoaded: boolean;
  pendingAttachments: ChatAttachment[];
  productForm: ProductFormState;
  productFields: ProductFieldDefinition[];
  productCount: number;
  products: ProductSummary[];
  publicStorefronts: PublicStorefrontSummary[];
  publicStorefrontsLoading: boolean;
  shopPresenceStatus: ShopPresenceStatus;
  workspaceOpen: boolean;
  /** Kazi, the helpers' jobs module (docs/agents/agent-jobs.md); null while closed. */
  agentJobsView?: "list" | "hire" | null;
  /** Jobs waiting for the owner's Allow/Refuse, for the seller home. */
  waitingJobs?: number;
  /** Leo was chosen from the bottom bar: show today's screen even over an existing chat. */
  leoDashboard?: boolean;
  /** Changes each time Today is tapped in the bottom bar. */
  todayTaps?: number;
  /**
   * The one-canvas seller home (docs/frontend/frontend.md, "Seller canvas"): today's summary is
   * the assistant's opening turn in the conversation, with no contact list or waiting strip
   * around it.
   */
  canvas?: boolean;
  /** The shop's helper jobs, for the canvas's job turns (seller-job messages). */
  agentJobs?: readonly AgentJobSummary[];
  /** The owner's quick settings, for the canvas's settings card (seller-menu messages). */
  sellerSettings?: ReactNode;
  onOpenAgentJobs?: (view?: "list" | "hire") => void;
  onCloseAgentJobs?: () => void;
  buyFeed: BuyFeedSummary | null;
  isSearchingBuyFeed: boolean;
  buyCart: BuyCartItem[];
  isCheckingOut: boolean;
  onAttachmentChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** Adds files as pending attachments (a recorded voice note). */
  onAddAttachmentFiles?: (files: File[]) => void;
  onSellerPhotoCapture: (file: File) => void;
  onStatusBroadcastPosted: (statusBroadcastId: string) => void;
  onSearchBuyFeed: (query: string) => void;
  onAddToCart: (result: BuyResultSummary, quantity?: number) => void;
  onRemoveFromCart: (cartItemId: string) => void;
  onCheckout: () => void;
  onRefreshInvoices: () => void;
  onBackToChat: () => void;
  /** Screens a voice call can open on request ("open my customers"); none when omitted. */
  voiceNavigation?: CallNavigation;
  onCloseMarketplace: () => void;
  onCloseWorkspace: () => void;
  onDraftChange: (draft: string) => void;
  onSelectConversation: (conversationId: string) => void;
  /** Opens the chat with this person; resolves to its id, or nothing if it was not opened. */
  onCreateConversation: (
    recipient: string,
    title: string,
    beforeOpen?: (conversationId: string) => boolean
  ) => Promise<string | null | undefined>;
  onCreateAgentSession: (title?: string) => void;
  onParticipantsUpdated?: (conversationId: string) => void;
  onRequireSignIn: () => void;
  onBrowseAsGuest: () => void;
  onSignUp: () => void;
  onLogIn: () => void;
  recognizedDeviceLabel: string | null;
  /** Loads the shop directory, filtered by category and place when given. */
  onRefreshPublicStorefronts: (filter?: ShopDirectoryFilter) => void;
  onConversationPreference: (
    conversationId: string,
    preference: "archive" | "mute" | "pin"
  ) => void;
  onRenameConversation: (conversationId: string, title: string) => void;
  recycleBin: RecycleBinStatusSummary | null;
  onDeleteConversation: (conversationId: string) => void;
  onRestoreConversation: (conversationId: string) => void;
  onLoadRecycleBin: () => void;
  onEmptyRecycleBin: (conversationIds?: string[]) => void;
  onEnableNotifications: () => void;
  onInboxOpenChange: (open: boolean) => void;
  onReply: (messageId: string) => void;
  onCancelReply: () => void;
  onEditMessage: (messageId: string, text: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onReactMessage: (messageId: string, reaction: string | null) => void;
  onAgentFeedback: (messageId: string, correct: boolean) => void;
  /** Regenerating an agent reply and moving between its versions. */
  replyVersionDeps: ReplyVersionDeps;
  onForwardMessage: (messageId: string, conversationId: string) => void;
  onRetryMessages: (clientMessageId?: string) => void;
  /** Messages waiting in the outbox; the retry control shows only when this is above zero. */
  queuedMessageCount: number;
  /**
   * "The shop": the Shop Hub for an owner, the marketplace sheet of shops for someone without
   * one, or a wait for the account's shops when that is not known yet.
   */
  onOpenShop: () => void;
  onNavigate: (view: ShellView) => void;
  onOpenWorkspace: () => void;
  onModeChange: (mode: GrogoniMode) => void;
  onOpenAgentProfile: () => void;
  onCompleteMarketplaceIntro: () => void;
  onProductEdit: (product: ProductSummary) => void;
  onProductFieldsSave: (fields: ProductFieldDraft[]) => void;
  onProductFormChange: (form: ProductFormState) => void;
  onProductRemove: (productId: string) => void;
  onProductReset: () => void;
  onProductSave: () => Promise<boolean>;
  onProductsDuplicated: () => void;
  onNetworkDisconnectSource: (sourceId: string) => void;
  onNetworkPhoneContactsSync: (
    selectedContacts: ContactPickerContact[]
  ) => Promise<NetworkGraphSummary | null>;
  onNetworkInviteContacts: (contacts: DevicePhonebookContact[]) => Promise<InviteOutcome>;
  onNetworkConnectionAction: (
    action: NetworkConnectionAction
  ) => Promise<{ ok: boolean; message: string }>;
  onNetworkProviderOAuth: (provider: SocialSignupProvider) => Promise<void>;
  onNetworkRefresh: () => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onStatusChange: (status: ShopPresenceStatus) => void;
  onConfirm: (confirmationToken: string) => void;
  onReject?: (confirmationToken: string) => void;
  onSend: (
    draft: string,
    provider?: ChannelProvider,
    subject?: string,
    invoiceId?: string,
    options?: SendOptions
  ) => void;
  onCancelGeneration: () => void;
  onSmsHandoff: (status: MessageHandoffStatus, normalizedErrorCode: string | null) => void;
  onPlatformHandoff: (status: MessageHandoffStatus, normalizedErrorCode: string | null) => void;
}

/**
 * `voiceCall`: said in a voice call. The call's words must be stored as text on the server, so the
 * turns this device otherwise answers by itself go to the server agent instead: a buy phrase or a
 * buyer's first question (the agent searches the marketplace server-side) and chat shop
 * registration (which creates a shop only from what was typed, never from a transcription).
 */
export interface SendOptions {
  voiceCall?: boolean;
  /** The call's id: the message is marked as spoken (content.interaction voice_live). */
  voiceSessionId?: string;
  /** Leave the composer as it is (a send replayed after a reload, not typed now). */
  keepDraft?: boolean;
}
