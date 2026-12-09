import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * A new message in the chat window (NewMessageWindow): started, its recipient chosen, its chat
 * opened. `open` holds only where it can show; everything that leads elsewhere ends it.
 */
export function useNewMessage(input: {
  canShow: boolean;
  activeConversationId: string | null;
  todayTaps: number;
  onCreateConversation: (
    recipient: string,
    title: string,
    beforeOpen?: (conversationId: string) => boolean
  ) => Promise<string | null | undefined>;
  onSelectConversation: (conversationId: string) => void;
  /** Empties the composer: what was being written to the last chat is not for the next person. */
  clearComposer: () => void;
}) {
  const { canShow, activeConversationId, todayTaps } = input;
  const [requested, setRequested] = useState(false);
  // Each new message has a number; closing it retires the number, and with it a chat still opening.
  const attempt = useRef(0);
  const opening = useRef(false);
  const latest = useRef(input);
  latest.current = input;

  function close() {
    attempt.current += 1;
    opening.current = false;
    setRequested(false);
  }

  // Going to another chat (a notification, Back) ends it. Not the first chat of the session
  // arriving under it, and not the chosen chat, which closes the window itself once it is ready.
  const shownWith = useRef(activeConversationId);
  useEffect(() => {
    const before = shownWith.current;
    shownWith.current = activeConversationId;
    if (before !== null && !opening.current) close();
  }, [activeConversationId]);
  useEffect(close, [todayTaps]);
  useEffect(() => {
    if (!canShow) close();
  }, [canShow]);

  return {
    open: requested && canShow,
    start: () => setRequested(true),
    close,
    /** The contact list's ways to a chat, each of which ends an unfinished new message. */
    listActions: {
      onSelectConversation(conversationId: string) {
        close();
        input.onSelectConversation(conversationId);
      },
      onCreateConversation(recipient: string, title: string) {
        close();
        return input.onCreateConversation(recipient, title);
      }
    },
    /** Opens the chat with this person. False: it did not open, and the window stays. */
    async choose(recipient: string, name: string): Promise<boolean> {
      const mine = attempt.current;
      const opened = await latest.current.onCreateConversation(recipient, name, (id) => {
        if (attempt.current !== mine) return false;
        opening.current = true;
        // At the moment the chat changes, whatever happens after: nothing carries over.
        if (id !== latest.current.activeConversationId) latest.current.clearComposer();
        return true;
      });
      if (attempt.current === mine) opening.current = false;
      return Boolean(opened);
    },
    /** Opens one of the person's chats. */
    select(conversationId: string) {
      if (conversationId !== activeConversationId) input.clearComposer();
      close();
      input.onSelectConversation(conversationId);
    }
  };
}

/** When the window closes, its focused field goes with it: the message field takes the focus. */
export function useFocusComposerAfter(open: boolean, surface: RefObject<HTMLElement | null>) {
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (closed && (document.activeElement === null || document.activeElement === document.body))
      surface.current?.querySelector<HTMLElement>(".composer textarea")?.focus();
  }, [open, surface]);
}
