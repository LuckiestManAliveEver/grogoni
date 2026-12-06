// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("../apps/web/src/lib/api", () => ({ apiCloudFetch: api }));
import { AssistantTasksPanel } from "../apps/web/src/AssistantTasksPanel";

it("shows only this conversation's tasks and stops active work", async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const task = (id: string, conversationId: string, message: string) => ({
    id,
    status: "running",
    updatedAt: "2026-12-06T09:00:00Z",
    payload: { kind: "agent", message, conversation: { id: conversationId } }
  });
  api.mockImplementation(async (path: string) =>
    path === "/v1/daemon/tasks"
      ? {
          tasks: [task("mine", "assistant", "My work"), task("other", "elsewhere", "Private work")]
        }
      : {}
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<AssistantTasksPanel conversationId="assistant" />));
    expect(host.textContent).toContain("My work");
    expect(host.textContent).not.toContain("Private work");
    await act(async () => host.querySelector("button")!.click());
    expect(api).toHaveBeenCalledWith("/v1/daemon/tasks/mine", { method: "DELETE" });
  } finally {
    act(() => root.unmount());
    host.remove();
    api.mockReset();
  }
});

it("does not overwrite a newer task update with an older response", async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  let resolveOld!: (value: unknown) => void;
  api.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      })
  );
  api.mockResolvedValueOnce({
    tasks: [
      {
        id: "new",
        status: "running",
        updatedAt: "2026-12-06",
        payload: { kind: "agent", message: "New work", conversation: { id: "assistant" } }
      }
    ]
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<AssistantTasksPanel conversationId="assistant" />));
    await act(async () => window.dispatchEvent(new Event("grogoni:daemon-task-updated")));
    expect(host.textContent).toContain("New work");
    await act(async () => resolveOld({ tasks: [] }));
    expect(host.textContent).toContain("New work");
  } finally {
    act(() => root.unmount());
    host.remove();
    api.mockReset();
  }
});
