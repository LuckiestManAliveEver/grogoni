import { useEffect, useRef } from "react";
import type { PublicStorefrontMessageSummary } from "@grogoni/shared-types";

import { apiFetch } from "../lib/api";
import type { StorefrontChatMessage } from "../grogoni-application-shared";

/** How often an open shop-link page checks for replies from the shop's people. */
export const storefrontReplyPollMs = 5_000;

type SetMessages = (update: (current: StorefrontChatMessage[]) => StorefrontChatMessage[]) => void;

function toChatMessage(message: PublicStorefrontMessageSummary): StorefrontChatMessage {
  return { id: message.id, author: message.author, body: message.body };
}

/**
 * Keeps the shop-link page in step with the guest's stored conversation:
 *
 * - When the session starts, the stored conversation is shown, so a guest who comes back (or
 *   reloads) sees what was said, including any reply the shop wrote while they were away.
 * - While the page is visible, it asks every few seconds for anything newer and adds what the
 *   shop's people wrote from their inbox. The guest's own messages and the assistant's answers are
 *   already on the page when they happen, so only "shop" messages are added then.
 */
export function useStorefrontConversation(input: {
  agentId: string;
  capabilityToken: string;
  setMessages: SetMessages;
}) {
  const { agentId, capabilityToken, setMessages } = input;
  const newestRef = useRef<string | null>(null);

  useEffect(() => {
    if (capabilityToken.length === 0) return;
    let active = true;
    let busy = false;
    let loaded = false;
    newestRef.current = null;
    const path = `/public/storefronts/${encodeURIComponent(agentId)}/conversation`;

    const check = async () => {
      if (!active || busy) return;
      if (loaded && document.visibilityState !== "visible") return;
      busy = true;
      try {
        const after = newestRef.current;
        const url = after === null ? path : `${path}?after=${encodeURIComponent(after)}`;
        const { messages } = await apiFetch<{ messages: PublicStorefrontMessageSummary[] }>(url, {
          headers: { "x-grogoni-storefront-capability": capabilityToken }
        });
        if (!active) return;
        const newest = messages.at(-1)?.createdAt;
        if (newest !== undefined) newestRef.current = newest;
        const firstLoad = !loaded;
        loaded = true;
        const incoming = firstLoad
          ? messages
          : messages.filter((message) => message.author === "shop");
        if (incoming.length === 0) return;
        setMessages((current) => {
          const seen = new Set(current.map((message) => message.id));
          const fresh = incoming.filter((message) => !seen.has(message.id)).map(toChatMessage);
          if (fresh.length === 0) return current;
          // The stored conversation goes before anything the page added while it loaded.
          return firstLoad ? [...fresh, ...current] : [...current, ...fresh];
        });
      } catch {
        // A missed check is retried on the next tick; the guest's own sending is unaffected.
      } finally {
        busy = false;
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), storefrontReplyPollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [agentId, capabilityToken, setMessages]);
}
