import { compareConversationMessages } from "../messaging/message-order";
import { loadPhoneTools } from "../phone-tools-loader";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { currentOfflineScope, getOfflineState } from "../offline-runtime";
import { handoffChatMessages } from "../runtime-handoff";

import type {
  ConnectedMailboxSummary,
  ConversationInboxItem,
  ConversationMessageContent,
  ConversationMessageSummary,
  ConversationSummary,
  ConversationView,
  MessageHandoffStatus,
  RecycleBinStatusSummary
} from "@grogoni/shared-types";

import { deleteJson, fetchFreshJson, getJson, patchJson, postJson } from "../api-helpers";
import { applyThreadRead, forgetAcceptedSends, noteAcceptedSend } from "../messaging/recent-sends";
import { forgetReplyVersionRequests, type ReplyVersionDeps } from "../features/reply-versions";
import { conversationForNode, readNodeIdFromRecipient } from "../network-contact-conversations";
import {
  createInitialChatMessages,
  type ChatMessage,
  type ShellView,
  type GrogoniMode
} from "../app-shell";
import { navigateToOwnerRoute, readCurrentOwnerRoute } from "../browser-navigation";
import {
  forgetDeliveredDeviceOnlyMessages,
  keepDeviceOnlyMessages,
  readDeviceOnlyMessages,
  updateDeviceOnlyMessage
} from "../chat-device-only-messages";
import { withoutSettledApprovals } from "../messaging/settled-approvals";
import { chatMessagesEqual } from "../chat-messages-equal";
import {
  agentProcessingFailureMessage,
  base64UrlToBytes,
  chatAttachmentsToConversationAttachments,
  conversationMessageText,
  conversationTitle,
  createClientMessageId,
  getConversationEncryptionDevices,
  getErrorMessage,
  isHumanDirectConversation,
  mapConversationMessage,
  mergePersistedEncryptedMessage,
  showMessageNotification
} from "../chat-message-plumbing";
import {
  clearAgentReplyPlaceholders,
  showFailedAgentReply,
  isCancelledAgentTurn,
  showStoppedReply,
  showPendingAgentReply,
  waitForAgentTurn
} from "../messaging/agent-turn";
import { decryptDirectMessage, encryptDirectMessage, type E2eeIdentity } from "../e2ee";
import { isRetryableApiRequestError } from "../lib/api";
import {
  hydrateMessagingOutbox,
  leftByEarlierPage,
  refreshLiveOutboxPages,
  outboxEntryDue,
  type MessagingOutboxEntry,
  readMessagingOutbox,
  recordMessagingOutboxAttempt,
  queueMessagingOutbox,
  removeMessagingOutboxEntry
} from "../messaging/outbox";
import { useMessagingOutboxSaveFailure } from "../messaging/useMessagingOutboxSaveFailure";
import { replaceActorReaction, replaceMessageReactions } from "../optimistic-message-reactions";
import type {
  ActiveBusiness,
  ProcessedConversationMessageResponse,
  SessionResponse
} from "../grogoni-application-shared";

interface UseChatInboxStateDeps {
  business: ActiveBusiness | null;
  session: SessionResponse | null;
  e2eeIdentity: E2eeIdentity | null;
  mode: GrogoniMode;
  /** The assistant that answers this person now (ChatSurface shows the same name). */
  assistantName?: string;
  setStatusMessage: (message: string) => void;
  setView: (view: ShellView) => void;
  applySessionContextForConversation: (conversationId: string) => Promise<GrogoniMode | null>;
  requireMessagingSignIn: () => Promise<SessionResponse | null>;
  chatMessages: ChatMessage[];
  chatDraft: string;
  /**
   * Whether this tab's own send is running. Its agent turn holds the account's write lock on the
   * server, so a read marker sent meanwhile would wait for it and time out.
   */
  isSendInFlight?: () => boolean;
  setChatMessages: (messages: ChatMessage[] | ((current: ChatMessage[]) => ChatMessage[])) => void;
  setChatDraft: Dispatch<SetStateAction<string>>;
  setReplyToMessageId: (messageId: string | null) => void;
  registerReset: (domainKey: string, fn: () => void) => void;
}

/** Whether this account has messages from someone else it has not read, as the server counts it. */
export function hasUnreadForMe(view: ConversationView, session: SessionResponse): boolean {
  const me = view.participants.find(
    (participant) => participant.role === "account" && participant.accountId === session.account.id
  );
  const lastRead = me?.lastReadAt == null ? Number.NEGATIVE_INFINITY : Date.parse(me.lastReadAt);
  return view.messages.some(
    (message) =>
      message.authorId !== session.user.id &&
      message.deletedAt == null &&
      (!message.readAt || Date.parse(message.createdAt) > lastRead)
  );
}

type OutboxPass = "automatic" | "reconnect" | "load" | "manual";

export function useChatInboxState(deps: UseChatInboxStateDeps) {
  const outboxRetryRunning = useRef(false);
  const [isMessagingInboxOpen, setIsMessagingInboxOpen] = useState(
    () => window.matchMedia("(min-width: 760px)").matches
  );
  useEffect(() => {
    const viewport = window.matchMedia("(min-width: 760px)");
    const change = (event: MediaQueryListEvent) => setIsMessagingInboxOpen(event.matches);
    viewport.addEventListener("change", change);
    return () => viewport.removeEventListener("change", change);
  }, []);
  const sessionRef = useRef(deps.session);
  sessionRef.current = deps.session;
  const currentAccountId = useRef(deps.session?.account.id ?? null);
  currentAccountId.current = deps.session?.account.id ?? null;
  const helpInitializedForAccount = useRef<string | null>(null);
  const [conversationInbox, setConversationInbox] = useState<ConversationInboxItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeConversation, setActiveConversation] = useState<ConversationView | null>(null);
  // Current values for work that outlives the render that started it (the outbox resend).
  const activeConversationRef = useRef(activeConversation);
  activeConversationRef.current = activeConversation;
  const threadLoadGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const startedConversation = useRef<ConversationInboxItem | null>(null);
  const activeConversationIdRef = useRef(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const chatMessagesRef = useRef(deps.chatMessages);
  chatMessagesRef.current = deps.chatMessages;
  const chatDraftRef = useRef(deps.chatDraft);
  chatDraftRef.current = deps.chatDraft;
  const [isContactTyping, setIsContactTyping] = useState(false);
  const [recycleBin, setRecycleBin] = useState<RecycleBinStatusSummary | null>(null);

  const {
    business,
    session,
    e2eeIdentity,
    mode,
    setStatusMessage,
    setView,
    applySessionContextForConversation,
    requireMessagingSignIn,
    chatMessages,
    setChatMessages,
    setChatDraft,
    setReplyToMessageId
  } = deps;
  useMessagingOutboxSaveFailure(session?.account.id ?? null, setStatusMessage);
  useEffect(() => {
    void hydrateMessagingOutbox().catch(() =>
      setStatusMessage("Waiting messages could not be loaded from device storage.")
    );
  }, [setStatusMessage]);

  useEffect(() => {
    const refresh = () => {
      void loadMessagingInbox(activeConversationId);
    };
    window.addEventListener("grogoni:conversation-updated", refresh);
    return () => window.removeEventListener("grogoni:conversation-updated", refresh);
  });

  // The server owns daemon identity; open that durable thread on initial launch.
  async function loadMessagingInbox(preferredConversationId: string | null = activeConversationId) {
    const session = sessionRef.current;
    if (session === null) return;
    const offlineScope = currentOfflineScope();
    if (offlineScope) {
      const local = (await getOfflineState(offlineScope)).runtimeHandoffSession;
      if (local) {
        setActiveConversationId(local.handoff.conversationId);
        setChatMessages(handoffChatMessages(local.messages));
      }
      return;
    }
    try {
      const answer = await getJson<{ conversations: ConversationInboxItem[] }>(
        "/v1/conversations",
        (refreshed) => {
          if (currentAccountId.current === session.account.id)
            setConversationInbox(
              withStartedConversation(refreshed.conversations).filter(
                (item) => !item.taskParentConversationId
              )
            );
        }
      );
      if (currentAccountId.current !== session.account.id) return;
      const response = { conversations: withStartedConversation(answer.conversations) };
      setConversationInbox(response.conversations.filter((item) => !item.taskParentConversationId));
      // Help initialization must not hold the primary inbox behind a separate request.
      if (helpInitializedForAccount.current !== session.account.id) {
        helpInitializedForAccount.current = session.account.id;
        void postJson("/v1/help", {}).catch(() => {
          helpInitializedForAccount.current = null;
          setStatusMessage("Help is temporarily unavailable.");
        });
      }
      const selectedId =
        preferredConversationId !== null &&
        response.conversations.some((conversation) => conversation.id === preferredConversationId)
          ? preferredConversationId
          : (response.conversations.find(
              (conversation) =>
                conversation.isPermanentDaemon &&
                !conversation.helpTopic &&
                !conversation.taskParentConversationId &&
                conversation.activeShopId === null
            )?.id ?? null);
      if (selectedId !== null) {
        setActiveConversationId(selectedId);
        await loadConversationThread(selectedId);
      } else {
        // The URL names a conversation this account cannot open (deleted, or someone else's):
        // leave it, or the chat would show "Opening this chat…" with Send held forever.
        const routed = readCurrentOwnerRoute();
        if (
          routed?.conversationId !== undefined &&
          routed.conversationId === preferredConversationId
        )
          navigateToOwnerRoute({ mode: routed.mode, view: "chat" }, { replace: true });
        if (activeConversationId !== null) setActiveConversationId(null);
        if (activeConversation !== null) setActiveConversation(null);
        // Only a *requested* conversation that turned out to be unopenable drops the messages; a
        // plain inbox refresh (no requested conversation) keeps local assistant replies in place.
        if (preferredConversationId !== null) {
          const stored = readDeviceOnlyMessages(session.account.id);
          setChatMessages((current) => {
            const kept = keepDeviceOnlyMessages(current, [], null, stored);
            return chatMessagesEqual(current, kept) ? current : kept;
          });
        }
      }
    } catch (error) {
      if (navigator.onLine) setStatusMessage(getErrorMessage(error));
    }
  }

  async function loadConversationThread(conversationId: string) {
    const session = sessionRef.current;
    if (session === null) return;
    const offlineScope = currentOfflineScope();
    if (offlineScope) {
      const local = (await getOfflineState(offlineScope)).runtimeHandoffSession;
      if (local?.handoff.conversationId !== conversationId) {
        setStatusMessage("This conversation is unavailable on this device. Go online to open it.");
        return;
      }
      setChatMessages(handoffChatMessages(local.messages));
      return;
    }
    const requestedAt = ++threadLoadGeneration.current;
    const cached =
      activeConversationRef.current?.conversation.id === conversationId
        ? activeConversationRef.current
        : null;
    const cursor = cached?.messageCursor;
    // A delta read (cursor) is always asked of the server: through the 30 s response cache a
    // refresh after a "changed" hint repeated the same ?since= URL and got the stale copy, so a
    // message that had just arrived stayed invisible until a reload (measured live, 2026-11-20).
    // A full read may answer from the device copy and is redrawn when the server's answer arrives.
    const path = `/v1/conversations/${conversationId}${cursor ? `?since=${encodeURIComponent(cursor)}` : ""}`;
    const response = cursor
      ? await fetchFreshJson<ConversationView>(path)
      : await getJson<ConversationView>(path, () => {
          if (activeConversationIdRef.current === conversationId)
            void loadConversationThread(conversationId).catch(() => undefined);
        });
    const merged = new Map(
      (response.isDelta && cached ? cached.messages : []).map((message) => [message.id, message])
    );
    for (const message of response.messages) {
      const previous = merged.get(message.id);
      merged.set(message.id, {
        ...message,
        ...(message.serverSequence === undefined && previous?.serverSequence !== undefined
          ? { serverSequence: previous.serverSequence }
          : {})
      });
    }
    const view = { ...response, messages: [...merged.values()].sort(compareConversationMessages) };

    if (
      currentAccountId.current !== session.account.id ||
      requestedAt !== threadLoadGeneration.current
    )
      return;
    setActiveConversation(view);
    setIsContactTyping((view.typing ?? []).some((typing) => typing.actorId !== session.user.id));
    const mapped = await Promise.all(
      view.messages.map(async (message) => {
        if (message.content.type !== "encrypted") {
          return mapConversationMessage(message, view.participants, session);
        }
        if (e2eeIdentity === null) {
          return mapConversationMessage(message, view.participants, session, null);
        }
        try {
          const decrypted = await decryptDirectMessage({
            conversationId,
            content: message.content,
            identity: e2eeIdentity
          });
          return mapConversationMessage(message, view.participants, session, decrypted);
        } catch {
          return mapConversationMessage(message, view.participants, session, null);
        }
      })
    );
    if (requestedAt !== threadLoadGeneration.current) return;
    const nextMessages =
      mapped.length > 0
        ? withoutSettledApprovals(mapped)
        : createInitialChatMessages(
            conversationTitle(view, session.account.id, deps.assistantName)
          );
    const known = readDeviceOnlyMessages(session.account.id);
    const waiting = readMessagingOutbox(session.account.id);
    forgetDeliveredDeviceOnlyMessages(session.account.id, nextMessages);
    const apply = applyThreadRead({ conversationId, serverMessages: nextMessages, known, waiting });
    setChatMessages((current) => {
      const merged = apply(current);
      return chatMessagesEqual(current, merged) ? current : merged;
    });
    if (document.visibilityState === "visible") {
      // Only when this account has not read up to the newest message from someone else (the
      // server's per-participant unread rule): this runs on every 4-second refresh, and a write
      // each time contends with the conversation's real writes.
      if (hasUnreadForMe(view, session) && !deps.isSendInFlight?.())
        await patchJson<ConversationView>(`/v1/conversations/${conversationId}`, { read: true });
    } else {
      const newest = view.messages.at(-1);
      if (
        newest !== undefined &&
        newest.authorId !== session.user.id &&
        Notification.permission === "granted"
      ) {
        void showMessageNotification({
          title: conversationTitle(view, session.account.id, deps.assistantName),
          body: conversationMessageText(newest),
          tag: `grogoni-message-${newest.id}`,
          conversationId
        });
      }
    }
  }

  async function selectConversation(conversationId: string) {
    const selection = ++selectionGeneration.current;
    threadLoadGeneration.current += 1;
    activeConversationIdRef.current = conversationId;
    const offlineScope = currentOfflineScope();
    if (offlineScope) {
      const local = (await getOfflineState(offlineScope)).runtimeHandoffSession;
      if (local?.handoff.conversationId !== conversationId) {
        setStatusMessage("Go online to open a conversation that has not moved to this device.");
        return;
      }
      setActiveConversationId(conversationId);
      setReplyToMessageId(null);
      setView("chat");
      setChatMessages(handoffChatMessages(local.messages));
      navigateToOwnerRoute({ mode, view: "chat", conversationId });
      return;
    }
    setActiveConversationId(conversationId);
    setReplyToMessageId(null);
    setView("chat");
    const restoredMode = await applySessionContextForConversation(conversationId);
    if (selection !== selectionGeneration.current) return;
    navigateToOwnerRoute({ mode: restoredMode ?? mode, view: "chat", conversationId });
    await loadConversationThread(conversationId);
  }

  // Creates a genuinely new personal agent session (not the ensurePersonalAccountConversation
  // singleton used at login) and switches to it, so the account can hold several independently
  // moded conversations with its own agent. See docs/frontend/frontend.md Phase 3.
  async function createAgentSession(title?: string) {
    const targetId = activeConversationIdRef.current;
    const origin =
      activeConversationRef.current?.conversation.id === targetId
        ? activeConversationRef.current.conversation
        : conversationInbox.find((item) => item.id === targetId);
    if (targetId !== null && origin === undefined)
      throw new Error("Wait for this conversation to open before creating a session.");
    if (sessionRef.current === null) {
      const continued = await requireMessagingSignIn();
      if (continued === null) return;
      sessionRef.current = continued;
    }
    const created = await postJson<ConversationView>("/v1/conversations", {
      kind: "personal",
      activeShopId: origin ? origin.activeShopId : (business?.id ?? null),
      ...(origin?.runtimeBindingId ? { runtimeBindingId: origin.runtimeBindingId } : {}),
      ...(title?.trim() ? { title: title.trim() } : {})
    });
    if (activeConversationIdRef.current !== targetId) return;
    await loadMessagingInbox(created.conversation.id);
    await selectConversation(created.conversation.id);
  }

  /**
   * Returns the id of the chat it opened, or null when the person moved to another chat first.
   * `beforeOpen` runs at the last moment before the chat changes; it can call the change off. A
   * caller that gives it shows a failure itself; for any other, the failure is told here.
   */
  async function createDirectConversation(
    recipient: string,
    title: string,
    beforeOpen?: (conversationId: string) => boolean
  ): Promise<string | null> {
    if (beforeOpen) return startDirectConversation(recipient, title, beforeOpen);
    return startDirectConversation(recipient, title, () => true).catch((error: unknown) => {
      setStatusMessage(getErrorMessage(error));
      return null;
    });
  }

  async function startDirectConversation(
    recipient: string,
    title: string,
    beforeOpen: (conversationId: string) => boolean
  ): Promise<string | null> {
    if (!recipient.startsWith("network-node:")) {
      const normalized = (await loadPhoneTools()).normalizedRecipient(recipient);
      if (!normalized) throw new Error("Enter a valid phone number or email.");
      recipient = normalized;
    }
    if (sessionRef.current === null) {
      const continued = await requireMessagingSignIn();
      if (continued === null) return null;
      sessionRef.current = continued;
    }
    const origin = activeConversationIdRef.current;
    const originSelection = selectionGeneration.current;
    // The person opened another chat while this one was being created: leave them there.
    // (From no chat at all, the first inbox load picks one itself: that is not a move.)
    const movedOn = () =>
      (origin !== null && activeConversationIdRef.current !== origin) ||
      selectionGeneration.current !== originSelection;
    const open = (id: string, known?: ConversationInboxItem) =>
      openDirectConversation(id, () => !movedOn() && beforeOpen(id), known);
    // Phone Contacts opens a chat by phonebook node id. The server already reuses the one
    // conversation between the two accounts, and so does this: the same guard against a second
    // chat for the same two people that a number or email recipient gets. A chat archived on this
    // side is still the right one to reopen, so the inbox is read with archived included.
    const nodeId = readNodeIdFromRecipient(recipient);
    if (nodeId !== null) {
      let existing: ConversationInboxItem | null = null;
      try {
        existing = conversationForNode(
          (
            await getJson<{ conversations: ConversationInboxItem[] }>(
              "/v1/conversations?includeArchived=true"
            )
          ).conversations,
          nodeId
        );
      } catch {
        // Fall through to creating: the server's own pair reuse is the authority, and a failed
        // lookup must not block starting a chat.
      }
      if (existing !== null) {
        return (await open(existing.id, existing)) ? existing.id : null;
      }
    }
    let created: ConversationView;
    if (business !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(recipient.trim())) {
      const response = await getJson<{ mailboxes: ConnectedMailboxSummary[] }>(
        `/businesses/${business.id}/mailboxes`
      );
      const eligible = response.mailboxes.filter(
        (mailbox) => mailbox.status === "connected" && mailbox.canSend
      );
      const mailbox = eligible.find((candidate) => candidate.isDefault) ?? eligible[0];
      if (mailbox === undefined) {
        throw new Error(
          "Connect an authorized Gmail or Outlook mailbox in Agent settings before starting email."
        );
      }
      created = await postJson<ConversationView>(
        `/businesses/${business.id}/mailboxes/${encodeURIComponent(mailbox.id)}/conversations`,
        {
          recipientAddress: recipient.trim(),
          ...(title.trim().length === 0 ? {} : { displayName: title.trim() })
        }
      );
    } else {
      created = await postJson<ConversationView>("/v1/conversations", {
        kind: "personal",
        activeShopId: null,
        recipient,
        title
      });
    }
    if (!(await open(created.conversation.id))) return null;
    setStatusMessage(
      created.channels?.some((channel) => channel.provider === "email") === true
        ? "Email draft ready. Add a subject and message."
        : "Conversation created"
    );
    return created.conversation.id;
  }

  /**
   * Opens a chat just started with a person, and keeps it in the inbox until the list has it:
   * loadMessagingInbox opens the permanent daemon in place of a chat its list does not hold (a
   * device copy read before the chat existed), and what is typed next must go to this person.
   */
  async function openDirectConversation(
    conversationId: string,
    mayOpen: () => boolean,
    known = conversationInbox.find((item) => item.id === conversationId)
  ) {
    const accountId = currentAccountId.current;
    const readInbox = async () =>
      (await fetchFreshJson<{ conversations: ConversationInboxItem[] }>("/v1/conversations"))
        .conversations;
    // Offline, a chat this device already knows still opens, from its own copy.
    const knownList = () =>
      known ? [known, ...conversationInbox.filter((item) => item.id !== known.id)] : null;
    let list = await readInbox().catch((error: unknown) => {
      const copy = knownList();
      if (copy === null) throw error;
      return copy;
    });
    if (!list.some((item) => item.id === conversationId)) {
      // Archived on this side: the server reuses the chat without bringing it back.
      await patchJson(`/v1/conversations/${conversationId}`, { archived: false });
      list = await readInbox();
    }
    const item = list.find((candidate) => candidate.id === conversationId);
    if (item === undefined) throw new Error("That chat could not be opened. Try again.");
    if (currentAccountId.current !== accountId || !mayOpen()) return false;
    startedConversation.current = item;
    setConversationInbox(list.filter((candidate) => !candidate.taskParentConversationId));
    // The route first: a refresh landing meanwhile opens the chat the route names.
    navigateToOwnerRoute({ mode, view: "chat", conversationId });
    if (activeConversationIdRef.current !== conversationId) setChatMessages([]);
    // From here the person is in the new chat. Its messages failing to load is told, and retried
    // by the inbox refresh.
    await selectConversation(conversationId).catch((error: unknown) =>
      setStatusMessage(getErrorMessage(error))
    );
    return true;
  }

  function withStartedConversation(list: ConversationInboxItem[]): ConversationInboxItem[] {
    const started = startedConversation.current;
    if (started === null) return list;
    if (!list.some((item) => item.id === started.id)) return [started, ...list];
    startedConversation.current = null;
    return list;
  }

  async function updateConversationPreference(
    conversationId: string,
    preference: "archive" | "mute" | "pin"
  ) {
    const item = conversationInbox.find((conversation) => conversation.id === conversationId);
    if (!item) return;
    if (startedConversation.current?.id === conversationId) startedConversation.current = null;
    const body =
      preference === "archive"
        ? { archived: true }
        : preference === "pin"
          ? { pinned: !item.participant.pinnedAt }
          : {
              mutedUntil: item.participant.mutedUntil
                ? null
                : new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString()
            };
    await patchJson<ConversationView>(`/v1/conversations/${conversationId}`, body);
    // Archiving the conversation you're currently viewing goes back to the blank chat window
    // (loadMessagingInbox no longer auto-jumps to another chat); archiving a different one leaves
    // your current view untouched.
    await loadMessagingInbox(
      preference === "archive"
        ? activeConversationId === conversationId
          ? null
          : activeConversationId
        : conversationId
    );
  }

  // Deleting requires admin privileges server-side (the shop owner, or - for a personal chat with
  // no shop - an account that owns no business yet or owns one); a non-admin sees the server's
  // "ask an admin" message as a status banner. A full recycle bin (RECYCLE_BIN_CAPACITY_BYTES on
  // the API) surfaces the same way, pointing the user at emptying it.
  async function deleteConversation(conversationId: string) {
    if (startedConversation.current?.id === conversationId) startedConversation.current = null;
    try {
      await deleteJson<ConversationSummary>(`/v1/conversations/${conversationId}`);
      setStatusMessage("Chat moved to the recycle bin. It will be deleted for good in 14 days.");
      await loadMessagingInbox(
        activeConversationId === conversationId ? null : activeConversationId
      );
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
    }
  }

  async function restoreConversation(conversationId: string) {
    try {
      await postJson<ConversationSummary>(`/v1/conversations/${conversationId}/restore`, {});
      setStatusMessage("Chat restored.");
      await loadRecycleBin();
      await loadMessagingInbox(activeConversationId);
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
    }
  }

  async function loadRecycleBin() {
    try {
      setRecycleBin(await getJson<RecycleBinStatusSummary>("/v1/conversations/recycle-bin"));
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
    }
  }

  async function emptyRecycleBin(conversationIds?: string[]) {
    try {
      const result = await postJson<{ purged: number }>("/v1/conversations/recycle-bin/empty", {
        ...(conversationIds === undefined ? {} : { conversationIds })
      });
      setStatusMessage(
        result.purged === 1
          ? "Deleted 1 chat for good."
          : `Deleted ${result.purged} chats for good.`
      );
      await loadRecycleBin();
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
    }
  }

  async function renameConversation(conversationId: string, title: string) {
    const trimmed = title.trim();
    if (trimmed.length === 0) return;
    await patchJson<ConversationView>(`/v1/conversations/${conversationId}`, { title: trimmed });
    await loadMessagingInbox(conversationId);
  }

  async function updateMessageAction(
    messageId: string,
    action: { text?: string; deleted?: boolean; reaction?: string | null }
  ) {
    if (activeConversationId === null) return;
    if (action.reaction !== undefined && session !== null) {
      const previousReactions =
        chatMessages.find((message) => message.id === messageId)?.reactions ?? [];
      setChatMessages((messages) =>
        replaceActorReaction(messages, messageId, session.user.id, action.reaction ?? null)
      );
      try {
        const updated = await patchJson<ConversationMessageSummary>(
          `/v1/conversations/${activeConversationId}/messages/${messageId}`,
          action
        );
        const confirmedReactions = (updated.reactions ?? []).map(({ actorId, emoji }) => ({
          actorId,
          emoji
        }));
        setChatMessages((messages) =>
          replaceMessageReactions(messages, messageId, confirmedReactions)
        );
        setActiveConversation((conversation) =>
          conversation === null
            ? conversation
            : {
                ...conversation,
                messages: conversation.messages.map((message) =>
                  message.id === updated.id ? updated : message
                )
              }
        );
      } catch (error) {
        setChatMessages((messages) =>
          replaceMessageReactions(messages, messageId, previousReactions)
        );
        throw error;
      }
      return;
    }
    let request: typeof action | { content: ConversationMessageContent } = action;
    if (action.text !== undefined && isHumanDirectConversation(activeConversation, session)) {
      const current = chatMessages.find((message) => message.id === messageId);
      const devices = await getConversationEncryptionDevices(activeConversationId);
      request = {
        content: await encryptDirectMessage({
          conversationId: activeConversationId,
          devices,
          message: {
            text: action.text,
            attachments: chatAttachmentsToConversationAttachments(current?.attachments ?? [])
          }
        })
      };
    }
    await patchJson<ConversationMessageSummary>(
      `/v1/conversations/${activeConversationId}/messages/${messageId}`,
      request
    );
    await loadConversationThread(activeConversationId);
  }

  /** Replaces one message of the open thread with the server's copy of it. */
  function applyServerMessage(conversationId: string, updated: ConversationMessageSummary) {
    const view = activeConversationRef.current;
    const activeSession = sessionRef.current;
    if (activeConversationIdRef.current !== conversationId || activeSession === null) return;
    if (view !== null && view.conversation.id === conversationId) {
      const mapped = mapConversationMessage(updated, view.participants, activeSession);
      setChatMessages((messages) =>
        messages.map((message) => (message.id === updated.id ? mapped : message))
      );
    }
    setActiveConversation((conversation) =>
      conversation === null || conversation.conversation.id !== conversationId
        ? conversation
        : {
            ...conversation,
            messages: conversation.messages.map((message) =>
              message.id === updated.id ? updated : message
            )
          }
    );
  }

  /** For the chat surface's reply-version controls (features/reply-versions). */
  const replyVersionDeps: ReplyVersionDeps = {
    accountId: session?.account.id ?? null,
    conversationId: activeConversationId,
    // Only a member's own shop: a customer in a storefront thread is never offered Regenerate.
    businessId:
      business !== null &&
      (activeConversation?.conversation.activeShopId ?? business.id) === business.id
        ? business.id
        : null,
    setStatusMessage,
    applyServerMessage
  };

  async function forwardMessage(messageId: string, targetConversationId: string) {
    if (activeConversation === null || session === null) return;
    const source = activeConversation.messages.find((message) => message.id === messageId);
    const rendered = chatMessages.find((message) => message.id === messageId);
    if (!source || !rendered) return;
    const target = await getJson<ConversationView>(`/v1/conversations/${targetConversationId}`);
    let content: ConversationMessageContent = {
      type: "text",
      text: rendered.body,
      attachments: chatAttachmentsToConversationAttachments(rendered.attachments ?? [])
    };
    if (isHumanDirectConversation(target, session)) {
      const devices = await getConversationEncryptionDevices(targetConversationId);
      content = await encryptDirectMessage({
        conversationId: targetConversationId,
        devices,
        message: {
          text: rendered.body,
          attachments: chatAttachmentsToConversationAttachments(rendered.attachments ?? [])
        }
      });
    }
    await postJson<ConversationMessageSummary>("/v1/messages", {
      conversationId: targetConversationId,
      clientMessageId: createClientMessageId("forward"),
      content,
      forwardedFromMessageId: source.id,
      clientTimestamp: new Date().toISOString()
    });
    setStatusMessage("Message forwarded");
  }

  async function requestMessagingNotifications() {
    if (!("Notification" in window)) {
      setStatusMessage("This browser does not support message notifications");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatusMessage("This browser does not support background push notifications");
      return;
    }
    const config = await getJson<{ enabled: boolean; publicKey: string | null }>("/v1/push/config");
    if (!config.enabled || !config.publicKey) {
      setStatusMessage("Background notifications are not configured on this deployment");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setStatusMessage("Notifications were not enabled");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(config.publicKey)
      }));
    const subscriptionJson = subscription.toJSON();
    await postJson("/v1/push/subscriptions", {
      endpoint: subscriptionJson.endpoint,
      expirationTime: subscriptionJson.expirationTime,
      keys: subscriptionJson.keys
    });
    setStatusMessage("Background message notifications enabled");
  }

  async function disableMessagingNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatusMessage("This browser does not support background push notifications");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription === null) {
      setStatusMessage("Background message notifications are already disabled");
      return;
    }
    await deleteJson("/v1/push/subscriptions", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
    setStatusMessage("Background message notifications disabled on this device");
  }

  async function signalTyping(draft: string) {
    setChatDraft(draft);
    if (activeConversationId === null || session === null) return;
    await postJson<{ typing: unknown[] }>(`/v1/conversations/${activeConversationId}/typing`, {
      typing: draft.trim().length > 0
    }).catch(() => undefined);
  }

  function recordMessageHandoff(
    channel: "sms_external_app" | "platform_share_sheet",
    status: MessageHandoffStatus,
    normalizedErrorCode: string | null
  ) {
    if (session === null) return;
    void postJson("/v1/message-handoffs", {
      businessId: business?.id ?? null,
      conversationId: activeConversationId,
      channel,
      status,
      normalizedErrorCode
    }).catch(() => {
      // External handoffs must not be blocked by optional telemetry.
    });
  }

  function recordSmsHandoff(status: MessageHandoffStatus, normalizedErrorCode: string | null) {
    recordMessageHandoff("sms_external_app", status, normalizedErrorCode);
  }

  function recordPlatformHandoff(status: MessageHandoffStatus, normalizedErrorCode: string | null) {
    recordMessageHandoff("platform_share_sheet", status, normalizedErrorCode);
  }

  /**
   * Resends the outbox, each conversation's messages in order. `automatic` (the foreground
   * refresh) sends only messages due under their own backoff (outboxEntryDue: 15 s, 1 min, 4 min,
   * then they stop), so a failing message is not rerun as a paid model turn forever; a message
   * that stopped holds back only later messages in its own conversation. `reconnect` ignores the
   * wait but still stops at the cap. A tap on the resend control sends everything at once. Never
   * two passes at the same time, in this tab or across tabs (a Web Lock where the browser has
   * one): a message would post twice.
   */
  async function retryQueuedMessages(
    options: {
      automatic?: boolean;
      reconnect?: boolean;
      clientMessageId?: string;
      /** Page load: only what an earlier page left (this page's sends may be in flight). */
      leftByEarlierPage?: boolean;
    } = {}
  ): Promise<boolean> {
    // true: the pass ran (or nothing was due); false: it could not run now (offline, another pass
    // in this tab, or another tab holding the lock), so a one-off pass must be tried again.
    const mode: OutboxPass = options.leftByEarlierPage
      ? "load"
      : options.reconnect
        ? "reconnect"
        : options.automatic
          ? "automatic"
          : "manual";
    if (!navigator.onLine || session === null) return false;
    if (outboxRetryRunning.current) {
      if (mode === "manual") setStatusMessage("Already sending your waiting messages.");
      return false;
    }
    const accountId = session.account.id;
    await hydrateMessagingOutbox();
    if (mode === "load") await refreshLiveOutboxPages();
    const queued = readMessagingOutbox(accountId);
    if (queued.length === 0 || (mode !== "manual" && !queued.some((entry) => dueFor(entry, mode))))
      return true;
    outboxRetryRunning.current = true;
    let ran = true;
    try {
      if (navigator.locks)
        await navigator.locks.request(
          `grogoni-outbox-resend:${accountId}`,
          { ifAvailable: true },
          async (lock) => {
            if (lock) await resendQueuedMessages(accountId, mode, options.clientMessageId);
            else {
              ran = false;
              if (mode === "manual")
                setStatusMessage("Your waiting messages are being sent from another tab.");
            }
          }
        );
      else await resendQueuedMessages(accountId, mode, options.clientMessageId);
    } finally {
      outboxRetryRunning.current = false;
    }
    return ran;
  }

  function dueFor(entry: MessagingOutboxEntry, mode: OutboxPass): boolean {
    if (mode === "manual") return true;
    if (mode === "load" && !leftByEarlierPage(entry)) return false;
    // Reconnect and page load skip the wait (no earlier send of theirs is still running), never
    // the attempt cap.
    return outboxEntryDue(entry, mode === "automatic" ? Date.now() : Number.POSITIVE_INFINITY);
  }

  function markQueuedMessage(
    accountId: string,
    clientMessageId: string,
    patch: Partial<ChatMessage>
  ) {
    updateDeviceOnlyMessage(accountId, clientMessageId, patch);
    setChatMessages((messages) =>
      messages.map((message) =>
        message.id === clientMessageId ? { ...message, ...patch } : message
      )
    );
  }

  async function resendQueuedMessages(
    accountId: string,
    mode: OutboxPass,
    clientMessageId?: string
  ) {
    // Conversations whose earlier message is still waiting: their later ones wait too.
    const held = new Set<unknown>();
    // Read under the lock: another tab may have sent some of these meanwhile.
    for (const entry of readMessagingOutbox(accountId)) {
      const conversationId = entry.payload.conversationId;
      if (held.has(conversationId)) continue;
      if ((clientMessageId && entry.clientMessageId !== clientMessageId) || !dueFor(entry, mode)) {
        held.add(conversationId);
        continue;
      }
      try {
        const accepted = await postJson<ProcessedConversationMessageResponse>(
          "/v1/messages",
          entry.payload
        );
        removeMessagingOutboxEntry(accountId, entry.clientMessageId);
        reconcileResent(entry, accepted);
        const resent = chatMessagesRef.current.find(
          (message) =>
            message.id === entry.clientMessageId ||
            message.clientMessageId === entry.clientMessageId
        );
        if (resent)
          noteAcceptedSend(String(conversationId), {
            ...resent,
            id: accepted.id,
            clientMessageId: entry.clientMessageId,
            status: "sent"
          });
        forgetDeliveredDeviceOnlyMessages(accountId, [
          { id: accepted.id, clientMessageId: entry.clientMessageId, author: "merchant", body: "" }
        ]);
        // The lock protects transport acceptance only. Reply processing belongs to the server;
        // following it must not block another message or another tab.
        void followResentReply(entry, accepted);
      } catch (error) {
        if (isRetryableApiRequestError(error)) {
          noteFailedResend(accountId, entry.clientMessageId);
          // The server or the connection is struggling: the rest waits for the next pass.
          break;
        }
        // Refused for good. Its text goes back to the composer when that is clean (this thread
        // is open, nothing else is being typed, no attachments to lose); otherwise it stays in
        // the thread marked "Not sent", where it can still be read and copied.
        removeMessagingOutboxEntry(accountId, entry.clientMessageId);
        const refused = chatMessagesRef.current.find(
          (message) => message.id === entry.clientMessageId
        );
        if (
          refused !== undefined &&
          conversationId === activeConversationIdRef.current &&
          (refused.attachments?.length ?? 0) === 0 &&
          chatDraftRef.current.trim().length === 0
        ) {
          forgetDeliveredDeviceOnlyMessages(accountId, [
            { id: entry.clientMessageId, author: "merchant", body: "" }
          ]);
          setChatMessages((messages) =>
            messages.filter((message) => message.id !== entry.clientMessageId)
          );
          setChatDraft(refused.body);
          setStatusMessage(
            `Message not sent: ${getErrorMessage(error)} Its text is back in the message box.`
          );
        } else {
          markQueuedMessage(accountId, entry.clientMessageId, { outboxState: "rejected" });
          setStatusMessage(`Message not sent: ${getErrorMessage(error)}`);
        }
      }
    }
  }

  async function followResentReply(
    entry: MessagingOutboxEntry,
    accepted: ProcessedConversationMessageResponse
  ) {
    const conversationId = entry.payload.conversationId;
    try {
      const sent = await waitForAgentTurn(accepted, {
        onPending: () => {
          if (conversationId === activeConversationIdRef.current)
            showPendingAgentReply(setChatMessages, String(conversationId), accepted.id);
        }
      });
      if (conversationId === activeConversationIdRef.current)
        clearAgentReplyPlaceholders(setChatMessages, accepted.id);
      reconcileResent(entry, sent);
      const stopped = isCancelledAgentTurn(sent.processing);
      if (stopped && conversationId === activeConversationIdRef.current)
        showStoppedReply(setChatMessages, conversationId, { ...sent, id: accepted.id });
      else if (!stopped && sent.processing?.status === "failed") {
        queueMessagingOutbox({ ...entry, retryKind: "agent-turn" });
        noteFailedResend(entry.accountId, entry.clientMessageId);
        if (conversationId === activeConversationIdRef.current) {
          showFailedAgentReply(
            setChatMessages,
            String(conversationId),
            accepted.id,
            agentProcessingFailureMessage(sent.processing.errorCode)
          );
          setStatusMessage(agentProcessingFailureMessage(sent.processing.errorCode));
        }
      }
    } catch (error) {
      // Acceptance already succeeded. A failed status read must not replay the model turn.
      if (conversationId === activeConversationIdRef.current)
        setStatusMessage(getErrorMessage(error));
    }
  }

  /**
   * Puts a resent message's server copy (and the agent's reply) on screen, only when its own
   * conversation is the one open now. Read from refs: this runs from a 4-second interval created
   * in an earlier render, whose closure still holds the conversation open back then.
   */
  function reconcileResent(
    entry: MessagingOutboxEntry,
    sent: ProcessedConversationMessageResponse
  ) {
    const open = activeConversationRef.current;
    if (
      session === null ||
      open === null ||
      entry.payload.conversationId !== activeConversationIdRef.current ||
      entry.payload.conversationId !== open.conversation.id
    )
      return;
    setChatMessages((messages) => {
      const reconciled = messages.map((message) =>
        message.id === entry.clientMessageId || message.id === sent.id
          ? sent.content.type === "encrypted"
            ? mergePersistedEncryptedMessage(message, sent)
            : mapConversationMessage(sent, open.participants, session)
          : message
      );
      if (
        sent.agentMessage === undefined ||
        reconciled.some((message) => message.id === sent.agentMessage?.id)
      ) {
        return reconciled;
      }
      // The reply goes right after the message it answers, not below later queued messages.
      const reply = mapConversationMessage(sent.agentMessage, open.participants, session);
      const answered = reconciled.findIndex((message) => message.id === sent.id);
      return answered === -1
        ? [...reconciled, reply]
        : [...reconciled.slice(0, answered + 1), reply, ...reconciled.slice(answered + 1)];
    });
  }

  function noteFailedResend(accountId: string, clientMessageId: string) {
    const entry = recordMessagingOutboxAttempt(accountId, clientMessageId);
    if (entry !== null && !outboxEntryDue(entry, Number.POSITIVE_INFINITY))
      markQueuedMessage(accountId, clientMessageId, { outboxState: "stopped" });
  }

  async function submitAgentResponseFeedback(messageId: string, correct: boolean) {
    if (business === null) return;
    await postJson(`/businesses/${business.id}/agent-runtime/feedback`, {
      messageId,
      correct
    });
    setStatusMessage(
      correct ? "Agent response marked correct." : "Agent response flagged for review."
    );
  }

  deps.registerReset("chat-inbox", () => {
    forgetReplyVersionRequests();
    forgetAcceptedSends();
    startedConversation.current = null;
    selectionGeneration.current += 1;
    setConversationInbox([]);
    setActiveConversationId(null);
    setActiveConversation(null);
    setIsContactTyping(false);
    setRecycleBin(null);
    setIsMessagingInboxOpen(window.matchMedia("(min-width: 760px)").matches);
  });

  return {
    isMessagingInboxOpen,
    setIsMessagingInboxOpen,
    conversationInbox,
    setConversationInbox,
    activeConversationId,
    setActiveConversationId,
    activeConversation,
    setActiveConversation,
    isContactTyping,
    recycleBin,
    loadMessagingInbox,
    loadConversationThread,
    selectConversation,
    createAgentSession,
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
    submitAgentResponseFeedback
  };
}
