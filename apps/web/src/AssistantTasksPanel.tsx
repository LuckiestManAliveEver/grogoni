import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicDaemonTask } from "@grogoni/shared-types";
import { daemonTaskUpdatedEvent } from "./daemon-chat";
import { apiCloudFetch } from "./lib/api";

const statuses: Record<PublicDaemonTask["status"], string> = {
  queued: "Waiting to start",
  running: "Working",
  completed: "Done",
  failed: "Could not finish",
  cancelled: "Stopped"
};

/** Account-owned tasks for this assistant conversation, not tasks from other chats. */
export function AssistantTasksPanel({ conversationId }: { conversationId: string }) {
  const [tasks, setTasks] = useState<PublicDaemonTask[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++requestSequence.current;
    try {
      const result = await apiCloudFetch<{ tasks: PublicDaemonTask[] }>("/v1/daemon/tasks");
      if (request !== requestSequence.current) return;
      setTasks(
        result.tasks
          .filter(
            (task) =>
              task.payload.kind === "agent" && task.payload.conversation?.id === conversationId
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      );
      setError("");
    } catch {
      if (request !== requestSequence.current) return;
      setError("Could not load assistant work. Try again.");
    }
  }, [conversationId]);
  useEffect(() => {
    void refresh();
    const onUpdate = () => void refresh();
    window.addEventListener(daemonTaskUpdatedEvent, onUpdate);
    const timer = window.setInterval(onUpdate, 15_000);
    return () => {
      requestSequence.current++;
      window.removeEventListener(daemonTaskUpdatedEvent, onUpdate);
      window.clearInterval(timer);
    };
  }, [refresh]);
  async function act(task: PublicDaemonTask) {
    setBusy(task.id);
    setError("");
    try {
      const active = task.status === "queued" || task.status === "running";
      await apiCloudFetch(
        `/v1/daemon/tasks/${encodeURIComponent(task.id)}${active ? "" : "/retry"}`,
        {
          method: active ? "DELETE" : "POST",
          ...(active ? {} : { body: {} })
        }
      );
      window.dispatchEvent(new Event(daemonTaskUpdatedEvent));
    } catch {
      setError("Could not update this task. Try again.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <section aria-label="Assistant work">
      <h3>Assistant work</h3>
      {tasks === null && !error ? <p>Loading work…</p> : null}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      ) : null}
      {tasks?.length === 0 && !error ? <p>No assistant work yet.</p> : null}
      {tasks && tasks.length > 0 ? (
        <ul>
          {tasks.map((task) => (
            <li key={task.id}>
              <span>{task.payload.kind === "agent" ? task.payload.message : "Task"}</span>
              {" — "}
              <span>{statuses[task.status]}</span>
              {task.status !== "completed" ? (
                <button type="button" disabled={busy !== null} onClick={() => void act(task)}>
                  {task.status === "queued" || task.status === "running" ? "Stop" : "Retry"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
