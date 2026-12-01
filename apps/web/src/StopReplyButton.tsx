import { useState } from "react";

import type { ChatMessage } from "./app-shell";
import { getErrorMessage } from "./chat-message-plumbing";
import { agentTurnPendingPrefix, canStopAgentReply, stopAgentReply } from "./messaging/agent-turn";

/**
 * "Stop reply" under the placeholder of an agent reply that is still running. Stopping is safe at
 * any point: the server records the turn as cancelled and the reply is never saved, while anything
 * the agent already committed (an approved action) stays as it is. When the reply finished first,
 * it simply arrives.
 */
export function StopReplyButton({
  message,
  stop = stopAgentReply,
  running = canStopAgentReply
}: {
  message: ChatMessage;
  stop?: typeof stopAgentReply;
  /** Whether this page is waiting on that reply (a placeholder restored after a reload is not). */
  running?: (messageId: string) => boolean;
}) {
  const [state, setState] = useState<"idle" | "stopping" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  const answered = message.deviceOnlyAfter;
  if (!message.id.startsWith(agentTurnPendingPrefix) || answered === undefined || answered === null)
    return null;
  if (state === "idle" && !running(answered)) return null;
  return (
    <>
      <button
        type="button"
        className="message-stop-reply"
        disabled={state === "stopping"}
        onClick={() => {
          setState("stopping");
          setError(null);
          stop(answered).then(
            () => setState("idle"),
            (caught: unknown) => {
              setState("failed");
              setError(`Could not stop the reply: ${getErrorMessage(caught)}`);
            }
          );
        }}
      >
        {state === "stopping" ? "Stopping…" : "Stop reply"}
      </button>
      {error !== null ? <span className="message-status-failed">{error}</span> : null}
    </>
  );
}
