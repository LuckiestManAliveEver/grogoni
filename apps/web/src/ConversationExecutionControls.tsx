import { useEffect, useState } from "react";
import type { ConversationExecutionSummary, ConversationSummary } from "@grogoni/shared-types";
import { apiCloudFetch } from "./lib/api";
import { daemonTaskUpdatedEvent } from "./daemon-chat";
import { daemonLaneWakeEvent } from "./hooks/useDaemonLane";
import { useScreenWakeLock } from "./wake-lock/screen-wake-lock";

const executionStatusText: Readonly<Record<ConversationExecutionSummary["status"], string>> = {
  queued: "waiting to start",
  running: "working on it",
  completed: "done",
  failed: "could not finish",
  cancelled: "stopped"
};

export function DaemonExecutionStatus({
  execution,
  label
}: {
  execution: ConversationExecutionSummary;
  /** Who ran it: "My Assistant" in the permanent conversation, a neutral word elsewhere. */
  label: string;
}) {
  // A background task still working keeps the screen awake while its status is on screen.
  useScreenWakeLock("agent-task", execution.status === "queued" || execution.status === "running");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function retry() {
    setBusy(true);
    setError("");
    try {
      await apiCloudFetch(`/v1/daemon/tasks/${encodeURIComponent(execution.taskId)}/retry`, {
        method: "POST",
        body: {}
      });
      window.dispatchEvent(new Event(daemonTaskUpdatedEvent));
      window.dispatchEvent(new Event("grogoni:conversation-updated"));
      window.dispatchEvent(new Event(daemonLaneWakeEvent));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Retry failed.");
    } finally {
      setBusy(false);
    }
  }
  // A finished task is the reply itself: "Background task: completed" under every answer is
  // internal bookkeeping, not something the person needs to read. Waiting, failed and cancelled
  // tasks stay visible (with Retry where it can help).
  if (execution.status === "completed") return null;
  return (
    <div className="conversation-execution" role="status">
      <small
        // The raw error code is for diagnostics (hover, accessibility tree, screenshots shared
        // with support), never part of the sentence the person reads.
        title={execution.errorCode ?? undefined}
      >
        {label}: {executionStatusText[execution.status]}
      </small>
      {execution.retryable ? (
        <button type="button" disabled={busy} onClick={() => void retry()}>
          {busy ? "Retrying…" : "Retry task"}
        </button>
      ) : null}
      {error ? <small role="alert">{error}</small> : null}
    </div>
  );
}
export function BusinessAgentControls({
  conversationId,
  businessId,
  enabled
}: {
  conversationId: string;
  businessId: string;
  enabled: boolean;
}) {
  const [agentEnabled, setAgentEnabled] = useState(enabled);
  useEffect(() => setAgentEnabled(enabled), [enabled]);
  const [question, setQuestion] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  async function configure() {
    setBusy(true);
    try {
      await apiCloudFetch(`/v1/conversations/${conversationId}`, {
        method: "PATCH",
        body: { agentEnabled: !agentEnabled }
      });
      setAgentEnabled(!agentEnabled);
      setStatus(agentEnabled ? "Business agent disabled." : "Business agent enabled.");
      window.dispatchEvent(new Event(daemonTaskUpdatedEvent));
      window.dispatchEvent(new Event("grogoni:conversation-updated"));
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Configuration failed.");
    } finally {
      setBusy(false);
    }
  }
  async function ask() {
    setBusy(true);
    setStatus("Business agent is working…");
    try {
      await apiCloudFetch("/v1/messages", {
        method: "POST",
        body: {
          conversationId,
          clientMessageId: `business-agent-${crypto.randomUUID()}`,
          content: { type: "text", text: question },
          agent: { businessId, message: question }
        }
      });
      setQuestion("");
      setStatus("Business agent replied.");
      window.dispatchEvent(new Event(daemonTaskUpdatedEvent));
      window.dispatchEvent(new Event("grogoni:conversation-updated"));
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Business agent failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="business-agent-controls">
      <button type="button" onClick={() => void configure()} disabled={busy}>
        {agentEnabled ? "Disable business agent" : "Enable business agent"}
      </button>
      {agentEnabled ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void ask();
          }}
        >
          <label>
            Ask business agent
            <input
              required
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || !question.trim()}>
            Ask agent
          </button>
        </form>
      ) : null}
      {status ? <small role="status">{status}</small> : null}
    </div>
  );
}

export function ConversationExecutionControls({
  conversation,
  businessId
}: {
  conversation: ConversationSummary | undefined;
  businessId: string | null;
}) {
  if (conversation?.conversationType === "DAEMON") return null;
  if (
    conversation?.conversationType === "BUSINESS" &&
    businessId &&
    conversation.activeShopId === businessId
  )
    return (
      <BusinessAgentControls
        key={conversation.id}
        conversationId={conversation.id}
        businessId={businessId}
        enabled={conversation.businessAgentEnabled !== false}
      />
    );
  return null;
}
