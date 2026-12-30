import { marketplaceAssistantName } from "./conversation-title";
import type { ReactNode } from "react";

import type { ConversationInboxItem } from "@grogoni/shared-types";

import { conversationMessageText } from "./chat-message-plumbing";
import { buildContactBook } from "./contact-book";
import { ConversationAvatar, conversationDisplayTitle } from "./ConversationListPanel";
import { formatMessageTime } from "./formatters";
import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import type { DevicePhonebookContact } from "./phonebook-device-cache";

const peopleLimit = 8;
const rowLimit = 12;

/**
 * The chats Today lists: people and shops, not the owner's own agent sessions or help topics.
 * A customer writing through the shop link has no account behind the chat, so it is a "storefront"
 * chat without a human recipient; it is still a person waiting for the shop and is listed.
 */
export function todayConversations(
  conversations: readonly ConversationInboxItem[],
  homeConversationId: string | null
): ConversationInboxItem[] {
  return conversations.filter(
    (conversation) =>
      (conversation.hasHumanRecipient || conversation.kind === "storefront") &&
      !conversation.helpTopic &&
      !conversation.isPermanentDaemon &&
      conversation.id !== homeConversationId
  );
}

export interface TodayInboxProps {
  /** The assistant's first message: Leo for a shop owner, the welcome for a buyer. */
  children: ReactNode;
  role: "seller" | "buyer";
  assistantName?: string;
  conversations: readonly ConversationInboxItem[];
  /** The home chat itself (the assistant's), which is never listed below its own message. */
  homeConversationId: string | null;
  devicePhonebook?: readonly DevicePhonebookContact[];
  ownBusinessId?: string | null;
  onSelectConversation: (conversationId: string) => void;
  /** Starts a chat with a saved phone contact who has none yet. */
  onCreateConversation: (recipient: string, title: string) => unknown;
  onNewMessage: () => void;
  onOpenContactBook: () => void;
  onOpenAllMessages: () => void;
  language?: MerchantLanguage;
}

/**
 * Today: the home reads like the phone's contact book and messages in one. People saved on the
 * phone sit in a strip on top; the first message is always the assistant's (Leo's
 * numbers and jobs for a shop owner, the welcome for a buyer) with a way to start a new message;
 * the other chats follow. The strip holds only saved phone contacts with no chat yet, so nobody
 * shows twice: everyone with a chat is in the list below.
 * See docs/frontend/frontend.md, "Today: contact book and messages".
 */
export function TodayInbox({
  children,
  role,
  assistantName = marketplaceAssistantName,
  conversations,
  homeConversationId,
  devicePhonebook = [],
  ownBusinessId = null,
  onSelectConversation,
  onCreateConversation,
  onNewMessage,
  onOpenContactBook,
  onOpenAllMessages,
  language = merchantLanguage()
}: TodayInboxProps) {
  const copy = merchantCopy(language).today;
  const listed = todayConversations(conversations, homeConversationId);
  const rows = listed.slice(0, rowLimit);
  const titleOf = (conversation: ConversationInboxItem) =>
    conversationDisplayTitle(conversation, devicePhonebook);
  const people = buildContactBook({
    conversations,
    phonebook: devicePhonebook,
    ownBusinessId,
    titleOf
  })
    .flatMap((entry) => (entry.action.type === "phonebook" ? [entry.action] : []))
    .slice(0, peopleLimit);

  return (
    <section className="today-inbox" data-testid="today-inbox" lang={language}>
      {people.length > 0 ? (
        <nav className="today-people" aria-label={copy.people}>
          {people.map((person) => (
            <button
              key={person.recipient}
              type="button"
              className="today-person"
              onClick={() => void onCreateConversation(person.recipient, person.name)}
            >
              <span className="conversation-avatar" aria-hidden="true">
                {person.name.trim().slice(0, 1).toUpperCase()}
              </span>
              <span>{person.name}</span>
            </button>
          ))}
        </nav>
      ) : null}

      <div className="today-messages-heading">
        <h2>{copy.messages}</h2>
        <button type="button" className="today-contact-book" onClick={onOpenContactBook}>
          {copy.contactBook}
        </button>
      </div>

      <article className="today-assistant-message" aria-label={assistantName}>
        <header className="today-assistant-header">
          <span className="conversation-avatar" data-conversation-type="DAEMON" aria-hidden="true">
            {assistantName.slice(0, 1)}
          </span>
          <span>
            <strong>{assistantName}</strong>
            <small>{role === "seller" ? copy.assistantRole : copy.buyerAssistantRole}</small>
          </span>
        </header>
        {children}
        <button type="button" className="today-new-message" onClick={onNewMessage}>
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
          </svg>
          {copy.newMessage}
        </button>
      </article>

      {rows.length > 0 ? (
        <ul className="today-rows">
          {rows.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className="today-row"
                data-conversation-id={conversation.id}
                onClick={() => onSelectConversation(conversation.id)}
              >
                <ConversationAvatar
                  conversation={conversation}
                  ownBusinessId={ownBusinessId}
                  title={titleOf(conversation)}
                />
                <span className="today-row-copy">
                  <span className="today-row-title">
                    <strong>{titleOf(conversation)}</strong>
                    <time dateTime={conversation.updatedAt}>
                      {formatMessageTime(conversation.updatedAt)}
                    </time>
                  </span>
                  <span className="today-row-preview">
                    <small className="today-preview">
                      {conversation.lastMessage === null
                        ? copy.noMessages
                        : conversationMessageText(conversation.lastMessage)}
                    </small>
                    {conversation.unreadCount > 0 ? (
                      <b aria-label={copy.unread(conversation.unreadCount)}>
                        {conversation.unreadCount}
                      </b>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {/* Always there: search, archived chats and the recycle bin live in the full list. */}
      <button type="button" className="today-all-messages" onClick={onOpenAllMessages}>
        {listed.length > rowLimit ? copy.allMessages(listed.length) : copy.openAllMessages}
      </button>
    </section>
  );
}

/**
 * The buyer's empty home. Signed in, the welcome is the assistant's first message in Today; a
 * visitor has no chats yet and keeps the plain welcome.
 */
export function HomeWelcome({
  inbox
}: {
  inbox: Omit<TodayInboxProps, "children" | "role"> | null;
}) {
  const welcome = (
    <div className="home-welcome" data-testid="home-welcome">
      <h1>Karibu. What do you need?</h1>
      <p>Find products, shops, services, deliveries — or just ask.</p>
    </div>
  );
  return inbox === null ? (
    welcome
  ) : (
    <TodayInbox {...inbox} role="buyer">
      {welcome}
    </TodayInbox>
  );
}
