import { useEffect, useRef, type RefObject } from "react";

import { recordReadiness } from "../performance";

/** Shows the newest message whenever `changeKey` changes. */
export function useScrollThreadToEnd(
  list: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  changeKey: string
) {
  useEffect(() => {
    if (!enabled) return;
    const frameId = window.requestAnimationFrame(() => {
      list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "auto" });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [list, enabled, changeKey]);
}

export function useEscapeKey(onEscape: (event: KeyboardEvent) => void) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") latest.current(event);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** Startup timings: the composer is up, and the first messages are in. */
export function useChatReadiness(messageCount: number) {
  useEffect(() => recordReadiness("composer"), []);
  useEffect(() => {
    if (messageCount > 0) recordReadiness("chat-first-message");
  }, [messageCount]);
}
