import type { Dispatch, SetStateAction } from "react";
import type { ChatMessage } from "../app-shell";
import { livePreviewBubble } from "../inference/agent-turn-preview";
import { apiFetch } from "../lib/api";

/** Longest a finished call reply's live bubble waits for its saved reply before it goes anyway. */
const streamedReplyHoldMs = 30_000;

type Bubble = { remove(): void };

/**
 * Live bubbles of call replies that finished streaming, by the utterance's clientMessageId: each
 * goes once its saved reply is loaded (or after streamedReplyHoldMs, whichever comes first).
 */
export function createStreamedReplyHold() {
  const bubbles = new Map<string, Bubble>();
  const release = (clientMessageId: string | undefined) => {
    if (clientMessageId === undefined) return;
    bubbles.get(clientMessageId)?.remove();
    bubbles.delete(clientMessageId);
  };
  const hold = (clientMessageId: string, bubble: Bubble) => {
    release(clientMessageId);
    bubbles.set(clientMessageId, bubble);
    setTimeout(() => {
      if (bubbles.get(clientMessageId) === bubble) release(clientMessageId);
    }, streamedReplyHoldMs);
  };
  return { hold, release };
}

export type StreamedReplyHold = ReturnType<typeof createStreamedReplyHold>;

export interface CallReplyStream {
  onReplyText(text: string): void;
  onAccepted(taskId: string): void;
}

/**
 * Runs one agent reply, streamed into a live bubble when `stream` is set. `abandon()` is for a call
 * whose message's save failed: its live bubble and text stop, and the task is cancelled (the server
 * then leaves no note, as its message never arrived).
 */
export function daemonReplyRunner(input: {
  stream: boolean;
  clientMessageId: string;
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  held: StreamedReplyHold;
  submit(stream: CallReplyStream | null): Promise<unknown>;
}) {
  let abandoned = false;
  let taskId: string | null = null;
  const cancel = () => {
    if (taskId === null) return;
    void apiFetch(`/v1/daemon/tasks/${encodeURIComponent(taskId)}`, {
      method: "DELETE",
      urgent: true
    }).catch(() => {});
  };
  const run = async () => {
    const streamed = input.stream ? livePreviewBubble(input.setChatMessages) : null;
    let streamedText = "";
    try {
      await input.submit(
        streamed
          ? {
              onReplyText: (text) => {
                if (abandoned) return;
                streamedText = text;
                streamed.show(text);
              },
              onAccepted: (id) => {
                taskId = id;
                if (abandoned) cancel();
              }
            }
          : null
      );
    } catch (error) {
      streamed?.remove();
      throw error;
    }
    if (abandoned) {
      streamed?.remove();
      return;
    }
    if (streamed?.shown) {
      // The reply is complete: a trailing space ends its last sentence, so the call says it now
      // instead of when the saved reply arrives (StreamedSpeech drops the separator).
      streamed.show(`${streamedText} `);
      input.held.hold(input.clientMessageId, streamed);
    }
  };
  const abandon = () => {
    abandoned = true;
    cancel();
  };
  return { run, abandon };
}
