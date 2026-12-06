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
