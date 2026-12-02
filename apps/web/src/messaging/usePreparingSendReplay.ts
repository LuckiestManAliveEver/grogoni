import { useEffect, useRef } from "react";
import type { ChannelProvider } from "@grogoni/shared-types";
import { readCurrentOwnerRoute } from "../browser-navigation";
import type { SendOptions } from "../chat-surface-contracts";
import { loadLazyModuleWithRecovery, ownerModuleKeys } from "../lazy-module-recovery";
import { refreshLiveOutboxPages } from "./outbox";

type Send = (
  text: string,
  preferredProvider: ChannelProvider | undefined,
  emailSubject: string | undefined,
  emailInvoiceId: string | undefined,
  options: SendOptions
) => Promise<void>;

/**
 * A send an earlier page left before its first side effect (closed or reloaded right after
 * sending; messaging/preparing-sends.ts) goes again, through the whole send pipeline, once its
 * conversation is open here. Only once the thread the URL names is open: a load can show another
 * one first, and a replay there would put the message in the wrong thread.
 */
export function usePreparingSendReplay(input: {
  accountId: string | null;
  activeConversationId: string | null;
  loadedConversationId: string | null | undefined;
  currentConversationId: () => string | null;
  send: Send;
}): void {
  const send = useRef(input.send);
  send.current = input.send;
  const current = useRef(input.currentConversationId);
  current.current = input.currentConversationId;
  const routed = readCurrentOwnerRoute()?.conversationId;
  const open =
    input.activeConversationId !== null &&
    input.loadedConversationId === input.activeConversationId &&
    (routed === undefined || routed === input.activeConversationId)
      ? input.activeConversationId
      : null;
  const { accountId } = input;
  useEffect(() => {
    if (accountId === null || open === null) return;
    let live = true;
    // Loaded here, not with the chat: only a page that opens a chat ever takes what was left.
    void Promise.all([
      refreshLiveOutboxPages(),
      loadLazyModuleWithRecovery(
        ownerModuleKeys.preparingSendsTake,
        () => import("./preparing-sends-take")
      )
    ])
      .then(([, take]) => {
        if (!live || current.current() !== open) return;
        for (const left of take.takeLeftPreparingSends(accountId, open))
          void send.current(
            left.text,
            left.preferredProvider as ChannelProvider | undefined,
            left.emailSubject,
            left.emailInvoiceId,
            { keepDraft: true }
          );
      })
      .catch(() => {
        // Not loaded (offline): the records stay, and the next time the chat opens takes them.
      });
    return () => {
      live = false;
    };
  }, [accountId, open]);
}
