import { HelpConversations } from "./HelpConversations";
import {
  conversationTitle,
  conversationTypeBadge,
  isAssistantConversation,
  marketplaceAssistantName
} from "./conversation-title";
import type { Dispatch, SetStateAction } from "react";

import type { ConversationInboxItem } from "@grogoni/shared-types";

import { conversationMessageText } from "./chat-message-plumbing";
import { formatMessageTime } from "./formatters";
import { contactLabelForConversation } from "./network-contact-conversations";
import type { DevicePhonebookContact } from "./phonebook-device-cache";
import { KangaAvatar } from "./KangaAvatar";
import { counterpartShopId } from "./kanga-identity";
import { conversationIntent, sortInboxByValue } from "./inbox-priority";
import { merchantCopy, merchantLanguage } from "./merchant-copy";
import { buildContactBook, type ContactEntry } from "./contact-book";
import { ContactBook } from "./ContactBook";
import { ShopRoomSetup } from "./ShopRoomSetup";
import { useState } from "react";

export interface ConversationListPanelProps {
  // False inside the compact-viewport StackedModule drawer, which already renders the
  // "Chats"/"Messages" title in its own heading bar (see ChatSurface).
  showHeading: boolean;
  pinnedAgent?: ConversationInboxItem | undefined;
  /** The assistant that answers this person now: their shop's, or the market's. */
  assistantName?: string;
  /** Opens ID, agent and model details for the permanent daemon conversation (the assistant). */
  onOpenAssistantDetails?: (conversationId: string) => void;
  isSessionListView: boolean;
  isAuthenticated: boolean;
  inboxSearch: string;
  setInboxSearch: Dispatch<SetStateAction<string>>;
  /** Starts a new message in the chat window, where its recipient is chosen (NewMessageWindow). */
  onNewMessage: () => void;
  isNewSessionOpen: boolean;
  setIsNewSessionOpen: Dispatch<SetStateAction<boolean>>;
  newSessionTitle: string;
  setNewSessionTitle: Dispatch<SetStateAction<string>>;
  visibleConversations: ConversationInboxItem[];
  /**
   * The owner's saved phonebook contact list. A chat started from Phone Contacts is shown under the
   * name saved on this device ("Mama Njeri"), not only the one the counterpart advertises.
   */
  devicePhonebook?: readonly DevicePhonebookContact[];
  activeConversationId: string | null;
  onCreateConversation: (recipient: string, title: string) => Promise<unknown>;
  onCreateAgentSession: (title?: string) => void;
  onRequireSignIn: () => void;
  onEnableNotifications: () => void;
  onSelectConversation: (conversationId: string) => void;
  onInboxOpenChange: (open: boolean) => void;
  onConversationPreference: (
    conversationId: string,
    preference: "archive" | "mute" | "pin"
  ) => void;
  onOpenRecycleBin: () => void;
  deletingConversationId: string | null;
  setDeletingConversationId: Dispatch<SetStateAction<string | null>>;
  onDeleteConversation: (conversationId: string) => void;
  /** The viewer's own shop, so its customer chats keep a person avatar, not the shop's kanga. */
  ownBusinessId?: string | null;
}

/** The seller's choice of inbox order, kept on this device. */
const inboxSortKey = "grogoni:inbox-sort";
function readInboxSort(): "important" | "newest" {
  try {
    return localStorage.getItem(inboxSortKey) === "newest" ? "newest" : "important";
  } catch {
    return "important";
  }
}

export function ConversationListPanel({
  showHeading,
  pinnedAgent,
  assistantName = marketplaceAssistantName,
  onOpenAssistantDetails,
  isSessionListView,
  isAuthenticated,
  inboxSearch,
  setInboxSearch,
  onNewMessage,
  isNewSessionOpen,
  setIsNewSessionOpen,
  newSessionTitle,
  setNewSessionTitle,
  visibleConversations,
  devicePhonebook = [],
  activeConversationId,
  onCreateConversation,
  onCreateAgentSession,
  onRequireSignIn,
  onEnableNotifications,
  onSelectConversation,
  onInboxOpenChange,
  onConversationPreference,
  onOpenRecycleBin,
  deletingConversationId,
  setDeletingConversationId,
  onDeleteConversation,
  ownBusinessId = null
}: ConversationListPanelProps) {
  // Before sign-in (no pinned chat yet) the row is the way to the assistant. A fallback agent
  // chat (the permanent one missing from the inbox) keeps its own name.
  // Wateja sorted by money (inbox-priority.ts): only for a seller's message list.
  const valueSortAvailable = ownBusinessId !== null && !isSessionListView;
  const [sortMode, setSortMode] = useState(readInboxSort);
  const inboxCopy = merchantCopy().inbox;
  const [contactsOpen, setContactsOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const chooseSort = (mode: "important" | "newest") => {
    setSortMode(mode);
    try {
      localStorage.setItem(inboxSortKey, mode);
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  };
  const listedConversations = visibleConversations.filter(
    (conversation) => !conversation.helpTopic && conversation.id !== pinnedAgent?.id
  );
  const orderedConversations =
    valueSortAvailable && sortMode === "important"
      ? sortInboxByValue(listedConversations)
      : listedConversations;
  const pinnedTitle =
    pinnedAgent === undefined || isAssistantConversation(pinnedAgent)
      ? assistantName
      : conversationDisplayTitle(pinnedAgent, devicePhonebook ?? []);
  const openAssistant = () => {
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    if (pinnedAgent) onSelectConversation(pinnedAgent.id);
    else onCreateAgentSession();
    onInboxOpenChange(false);
  };
  if (contactsOpen && !isSessionListView) {
    const language = merchantLanguage();
    const openContact = (entry: ContactEntry) => {
      const action = entry.action;
      if (action.type === "helper") {
        openAssistant();
        return;
      }
      if (!isAuthenticated) {
        onRequireSignIn();
        return;
      }
      if (action.type === "conversation") onSelectConversation(action.conversationId);
      else void onCreateConversation(action.recipient, action.name);
      setContactsOpen(false);
      onInboxOpenChange(false);
    };
    const entries = buildContactBook({
      conversations: visibleConversations,
      phonebook: devicePhonebook,
      ownBusinessId,
      titleOf: (conversation) => conversationDisplayTitle(conversation, devicePhonebook)
    });
    if (roomOpen && ownBusinessId !== null)
      return (
        <ShopRoomSetup
          candidates={entries.flatMap((entry) =>
            entry.action.type === "conversation"
              ? [{ name: entry.name, recipient: `conversation:${entry.action.conversationId}` }]
              : entry.action.type === "phonebook"
                ? [{ name: entry.name, recipient: entry.action.recipient }]
                : []
          )}
          copy={merchantCopy(language)}
          language={language}
          onBack={() => setRoomOpen(false)}
          onOpenRoom={(conversationId) => {
            setRoomOpen(false);
            setContactsOpen(false);
            onSelectConversation(conversationId);
            onInboxOpenChange(false);
          }}
        />
      );
    return (
      <ContactBook
        entries={entries}
        copy={merchantCopy(language)}
        language={language}
        onOpen={openContact}
        onBack={() => setContactsOpen(false)}
        onStartRoom={
          ownBusinessId === null
            ? undefined
            : () => (isAuthenticated ? setRoomOpen(true) : onRequireSignIn())
        }
      />
    );
  }
  return (
    <>
      <div className="messenger-inbox-heading">
        {showHeading ? <h2>{isSessionListView ? "Chats" : "Messages"}</h2> : null}
        <button
          type="button"
          className="secondary"
          aria-label="Recycle bin"
          onClick={onOpenRecycleBin}
        >
          Recycle bin
        </button>
        <button
          type="button"
          className="inbox-icon-button"
          aria-label="Notifications"
          onClick={isAuthenticated ? onEnableNotifications : onRequireSignIn}
        >
          <span aria-hidden="true" />
        </button>
      </div>
      <div className="messenger-inbox-tools">
        <label className="inbox-search-field">
          <span className="visually-hidden">Search conversations</span>
          <span className="inbox-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={inboxSearch}
            onChange={(event) => setInboxSearch(event.target.value)}
            placeholder={isSessionListView ? "Search chats" : "Search messages"}
          />
        </label>
        {isSessionListView ? null : (
          <button
            type="button"
            className="soko-contacts-open"
            onClick={() => setContactsOpen(true)}
          >
            {merchantCopy().contacts.open}
          </button>
        )}
        {isSessionListView ? null : (
          <button
            type="button"
            className="new-direct-message-link"
            onClick={() => (isAuthenticated ? onNewMessage() : onRequireSignIn())}
          >
            Message a phone number or email
          </button>
        )}
      </div>
      {isNewSessionOpen && isSessionListView ? (
        <form
          className="new-session-form"
          onSubmit={(event) => {
            event.preventDefault();
            onCreateAgentSession(newSessionTitle.trim() || undefined);
            setNewSessionTitle("");
            setIsNewSessionOpen(false);
          }}
        >
          <label>
            Name
            <input
              value={newSessionTitle}
              onChange={(event) => setNewSessionTitle(event.target.value)}
              placeholder="e.g. Restock maize"
            />
          </label>
          <div className="new-conversation-actions">
            <button type="submit">Start session</button>
          </div>
        </form>
      ) : null}
      <div className="conversation-list">
        <article
          data-conversation-id={pinnedAgent?.id}
          className={`conversation-item pinned-agent ${pinnedAgent?.id === activeConversationId ? "active" : ""}`}
        >
          <button type="button" className="conversation-select" onClick={openAssistant}>
            <span
              className="conversation-avatar chat"
              data-conversation-type="DAEMON"
              aria-hidden="true"
            >
              {pinnedTitle.slice(0, 1)}
            </span>
            <span className="conversation-copy">
              <strong>{pinnedTitle}</strong>
              <small>Pinned</small>
              {pinnedAgent ? <span className="session-badge">ASSISTANT</span> : null}
            </span>
          </button>
          {pinnedAgent && isAssistantConversation(pinnedAgent) && onOpenAssistantDetails ? (
            <div
              className="conversation-actions"
              role="group"
              aria-label={`${pinnedTitle} actions`}
            >
              <button type="button" onClick={() => onOpenAssistantDetails(pinnedAgent.id)}>
                Details
              </button>
            </div>
          ) : null}
        </article>
        {valueSortAvailable ? (
          <div className="inbox-sort" role="group" aria-label={inboxCopy.sortLabel}>
            <button
              type="button"
              aria-pressed={sortMode === "important"}
              onClick={() => chooseSort("important")}
            >
              {inboxCopy.importantFirst}
            </button>
            <button
              type="button"
              aria-pressed={sortMode === "newest"}
              onClick={() => chooseSort("newest")}
            >
              {inboxCopy.newestFirst}
            </button>
          </div>
        ) : null}
        {orderedConversations.map((conversation) => (
          <article
            className={`conversation-item ${conversation.id === activeConversationId ? "active" : ""}`}
            key={conversation.id}
            data-conversation-id={conversation.id}
          >
            <button
              className="conversation-select"
              type="button"
              onClick={() => {
                onSelectConversation(conversation.id);
                onInboxOpenChange(false);
              }}
            >
              <ConversationAvatar
                conversation={conversation}
                ownBusinessId={ownBusinessId}
                title={conversationDisplayTitle(conversation, devicePhonebook ?? [])}
              />
              <span className="conversation-copy">
                <span className="conversation-title-line">
                  <strong>{conversationDisplayTitle(conversation, devicePhonebook ?? [])}</strong>
                  <time dateTime={conversation.updatedAt}>
                    {formatMessageTime(conversation.updatedAt)}
                  </time>
                </span>
                <small>
                  {valueSortAvailable && inboxCopy.intent[conversationIntent(conversation)] ? (
                    <em className={`inbox-intent ${conversationIntent(conversation)}`}>
                      {inboxCopy.intent[conversationIntent(conversation)]}
                      {/* Keeps the label apart from the preview: "Wants to buy · add rice". */}
                      {" · "}
                    </em>
                  ) : null}
                  {conversation.lastMessage === null
                    ? "No messages yet"
                    : conversationMessageText(conversation.lastMessage)}
                </small>
              </span>
              <span
                className={`session-badge ${
                  conversation.kind === "personal"
                    ? conversation.activeShopId === null
                      ? "buy"
                      : "sell"
                    : "chat"
                }`}
              >
                {conversationTypeBadge(conversation.conversationType) ??
                  (conversation.kind === "personal" ? "ASSISTANT" : "BUSINESS")}
              </span>
              {conversation.unreadCount > 0 ? (
                <b aria-label={`${conversation.unreadCount} unread`}>{conversation.unreadCount}</b>
              ) : null}
            </button>
            <div className="conversation-actions" aria-label="Conversation actions">
              <button
                type="button"
                onClick={() => onConversationPreference(conversation.id, "pin")}
              >
                {conversation.participant.pinnedAt ? "Unpin" : "Pin"}
              </button>
              <button
                type="button"
                onClick={() => onConversationPreference(conversation.id, "mute")}
              >
                {conversation.participant.mutedUntil ? "Unmute" : "Mute"}
              </button>
              <button
                type="button"
                onClick={() => onConversationPreference(conversation.id, "archive")}
              >
                Archive
              </button>
              <button type="button" onClick={() => setDeletingConversationId(conversation.id)}>
                Delete
              </button>
            </div>
            {deletingConversationId === conversation.id ? (
              <div className="message-inline-action" role="alertdialog" aria-label="Delete chat?">
                <span>
                  Move this chat to the recycle bin? Deleting requires admin privileges and keeps it
                  recoverable for 14 days.
                </span>
                <button
                  className="danger"
                  type="button"
                  onClick={() => {
                    onDeleteConversation(conversation.id);
                    setDeletingConversationId(null);
                  }}
                >
                  Delete chat
                </button>
                <button type="button" onClick={() => setDeletingConversationId(null)}>
                  Cancel
                </button>
              </div>
            ) : null}
          </article>
        ))}
        {/* Help comes after the chats, so a shop's customers are not pushed below it. */}
        {visibleConversations
          .filter((conversation) => conversation.helpTopic === "home")
          .map((root) => (
            <HelpConversations
              key={root.id}
              root={root}
              topics={visibleConversations.filter(
                (topic) => topic.helpParentConversationId === root.id
              )}
              activeId={activeConversationId}
              onSelect={(id) => {
                onSelectConversation(id);
                onInboxOpenChange(false);
              }}
            />
          ))}
        {!isSessionListView && devicePhonebook.length > 0 ? (
          <div className="phonebook-chat-contacts" aria-label="Saved contacts">
            <h3>Contacts</h3>
            {devicePhonebook
              .filter((contact) =>
                contact.name.toLowerCase().includes(inboxSearch.trim().toLowerCase())
              )
              .map((contact, index) => {
                const recipient = contact.nodeId
                  ? `network-node:${contact.nodeId}`
                  : (contact.phone ?? contact.email);
                return recipient ? (
                  <button
                    key={index}
                    type="button"
                    className="conversation-select"
                    onClick={() => {
                      if (!isAuthenticated) {
                        onRequireSignIn();
                        return;
                      }
                      void onCreateConversation(recipient, contact.name);
                      onInboxOpenChange(false);
                    }}
                  >
                    {contact.name}
                  </button>
                ) : null;
              })}
          </div>
        ) : null}
        {visibleConversations.length === 0 ? (
          <p>
            {isSessionListView
              ? "No sessions yet. Start one to talk with your agent."
              : "No matching conversations."}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className="new-chat-fab"
        onClick={() => {
          if (!isAuthenticated) {
            onRequireSignIn();
            return;
          }
          if (isSessionListView) {
            setIsNewSessionOpen((open) => !open);
            return;
          }
          onNewMessage();
        }}
      >
        <span aria-hidden="true">+</span>
        {isSessionListView ? "New chat" : "New message"}
      </button>
    </>
  );
}

/**
 * How a conversation is named in the inbox. A chat started from Phone Contacts takes the name the
 * owner saved for that person ("Mama Njeri") ahead of the one the counterpart advertises; every
 * other conversation keeps its own title, or the agent default.
 */
export function conversationDisplayTitle(
  conversation: ConversationInboxItem,
  devicePhonebook: readonly DevicePhonebookContact[]
): string {
  const savedName = conversation.hasHumanRecipient
    ? contactLabelForConversation(conversation, devicePhonebook)
    : null;
  return (
    savedName ??
    conversationTitle(conversation) ??
    (conversation.hasHumanRecipient ? "Contact" : "Grogoni agent")
  );
}

// Design D5: a shop on the other side of the chat gets its kanga avatar; people and the viewer's
// own sessions keep the initial-letter avatar.
export function ConversationAvatar(props: {
  conversation: ConversationInboxItem;
  ownBusinessId: string | null;
  title: string;
}) {
  const shopId = counterpartShopId(props.conversation, props.ownBusinessId);
  if (shopId !== null) {
    return <KangaAvatar className="conversation-avatar" shopId={shopId} name={props.title} />;
  }
  const tone =
    props.conversation.kind === "personal"
      ? props.conversation.activeShopId === null
        ? "buy"
        : "sell"
      : "chat";
  return (
    <span
      className={`conversation-avatar ${tone}`}
      data-conversation-type={props.conversation.conversationType}
      aria-hidden="true"
    >
      {props.title.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}
