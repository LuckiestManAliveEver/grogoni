import { useState, type ReactNode } from "react";

import { permanentDaemonDisplayName, type ConversationInboxItem } from "@grogoni/shared-types";

import { conversationMessageText } from "./chat-message-plumbing";
import { ConversationAvatar, conversationDisplayTitle } from "./ConversationListPanel";
import { formatMessageTime } from "./formatters";
import { merchantCopy, merchantLanguage, type MerchantLanguage } from "./merchant-copy";
import type { DevicePhonebookContact } from "./phonebook-device-cache";

/** Whether message previews (and Today's numbers) show on this device. Hidden by default. */
export const todayPreviewsKey = "grogoni:today-previews";
const peopleLimit = 8;
const rowLimit = 12;

function readPreviewsShown(): boolean {
  try {
    return localStorage.getItem(todayPreviewsKey) === "shown";
  } catch {
    return false;
  }
}

/** The chats Today lists: people and shops, not the owner's own agent sessions or help topics. */
export function todayConversations(
  conversations: readonly ConversationInboxItem[],
  homeConversationId: string | null
): ConversationInboxItem[] {
  return conversations.filter(
    (conversation) =>
      conversation.hasHumanRecipient &&
      !conversation.helpTopic &&
      !conversation.isPermanentDaemon &&
      conversation.id !== homeConversationId
  );
}

export interface TodayInboxProps {
  /** The assistant's first message: Leo for a shop owner, the welcome for a buyer. */
  children: ReactNode;
  role: "seller" | "buyer";
  conversations: readonly ConversationInboxItem[];
  /** The home chat itself (My Assistant), which is never listed below its own message. */
  homeConversationId: string | null;
  devicePhonebook?: readonly DevicePhonebookContact[];
  ownBusinessId?: string | null;
  onSelectConversation: (conversationId: string) => void;
  onNewMessage: () => void;
  onOpenContactBook: () => void;
  onOpenAllMessages: () => void;
  language?: MerchantLanguage;
}

/**
 * Today: the home reads like the phone's contact book and messages in one. The people and shops
 * the viewer talks to sit in a strip on top; the first message is always the assistant's (Leo's
 * numbers and jobs for a shop owner, the welcome for a buyer) with a way to start a new message;
 * the other chats follow. Previews and Today's numbers stay blurred until the eye button shows
 * them, so a customer at the counter cannot read the screen. The choice is kept on the device.
 * See docs/frontend/frontend.md, "Today: contact book and messages".
 */
export function TodayInbox({
  children,
  role,
  conversations,
  homeConversationId,
  devicePhonebook = [],
  ownBusinessId = null,
  onSelectConversation,
  onNewMessage,
  onOpenContactBook,
  onOpenAllMessages,
  language = merchantLanguage()
}: TodayInboxProps) {
  const copy = merchantCopy(language).today;
  const [previewsShown, setPreviewsShown] = useState(readPreviewsShown);
  const togglePreviews = () => {
    const next = !previewsShown;
    setPreviewsShown(next);
    try {
      localStorage.setItem(todayPreviewsKey, next ? "shown" : "hidden");
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  };
  const listed = todayConversations(conversations, homeConversationId);
  const people = listed.slice(0, peopleLimit);
  const rows = listed.slice(0, rowLimit);
  const titleOf = (conversation: ConversationInboxItem) =>
    conversationDisplayTitle(conversation, devicePhonebook);

  return (
    <section
      className="today-inbox"
      data-previews={previewsShown ? "shown" : "hidden"}
      data-testid="today-inbox"
      lang={language}
    >
      <nav className="today-people" aria-label={copy.people}>
        {people.map((conversation) => (
          <button
            key={conversation.id}
            type="button"
            className="today-person"
            onClick={() => onSelectConversation(conversation.id)}
          >
            <ConversationAvatar
              conversation={conversation}
              ownBusinessId={ownBusinessId}
              title={titleOf(conversation)}
            />
            <span>{titleOf(conversation)}</span>
          </button>
        ))}
        <button
          type="button"
          className="today-person today-contact-book"
          onClick={onOpenContactBook}
        >
          <span className="conversation-avatar today-contact-book-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span>{copy.contactBook}</span>
        </button>
      </nav>

      <div className="today-messages-heading">
        <h2>{copy.messages}</h2>
        <button
          type="button"
          className="today-previews-toggle"
          aria-pressed={previewsShown}
          aria-label={previewsShown ? copy.hidePreviews : copy.showPreviews}
          onClick={togglePreviews}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {previewsShown ? (
              <>
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
              </>
            ) : (
              <>
                <path d="M3 3l18 18" />
                <path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1" />
                <path d="M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6" />
              </>
            )}
          </svg>
          <span>{previewsShown ? copy.previewsShown : copy.previewsHidden}</span>
        </button>
      </div>

      <article className="today-assistant-message" aria-label={permanentDaemonDisplayName}>
        <header className="today-assistant-header">
          <span className="conversation-avatar" data-conversation-type="DAEMON" aria-hidden="true">
            {permanentDaemonDisplayName.slice(0, 1)}
          </span>
          <span>
            <strong>{permanentDaemonDisplayName}</strong>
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
      {listed.length > rowLimit ? (
        <button type="button" className="today-all-messages" onClick={onOpenAllMessages}>
          {copy.allMessages(listed.length)}
        </button>
      ) : null}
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
