// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";

import type { ChatMessage } from "../apps/web/src/app-shell";
import { agentProcessingFailureMessage } from "../apps/web/src/chat-message-plumbing";
import {
  agentTurnPendingPrefix,
  canStopAgentReply,
  isCancelledAgentTurn,
  stopAgentReply,
  waitForAgentTurn
} from "../apps/web/src/messaging/agent-turn";
import { StopReplyButton } from "../apps/web/src/StopReplyButton";

/** Stopping a running agent reply from the chat (docs/performance/agent-execution.md). */

const pending = (messageId: string, turnId: string) => ({
  id: messageId,
  processing: {
    correlationId: messageId,
    status: "pending" as const,
    errorCode: null,
    retryable: false,
    turnId
  }
});
const cancelledAnswer = (turnId: string) => ({
  processing: {
    correlationId: "m",
    status: "failed" as const,
    errorCode: "AGENT_TURN_CANCELLED",
    retryable: false,
    turnId
  }
});
/** A long poll that never answers on its own. */
const hangingPoll = () => new Promise<never>(() => {});

describe("stopping an agent reply", () => {
  it("ends the wait at once with the server's cancelled answer, without another poll", async () => {
    const poll = vi.fn(hangingPoll);
    const wait = waitForAgentTurn(pending("m-stop", "t-stop"), { poll });
    await Promise.resolve();
    expect(canStopAgentReply("m-stop")).toBe(true);
    const request = vi.fn(async () => cancelledAnswer("t-stop"));
    expect(await stopAgentReply("m-stop", request)).toBe("stopped");
    expect(request).toHaveBeenCalledWith("/v1/agent-turns/t-stop/cancel");
    const result = await wait;
    expect(isCancelledAgentTurn(result.processing)).toBe(true);
    expect(poll).toHaveBeenCalledTimes(1);
    // The wait is over: nothing is left to stop.
    expect(canStopAgentReply("m-stop")).toBe(false);
    expect(await stopAgentReply("m-stop", request)).toBe("not_running");
  });

  it("returns the finished reply when the stop came too late", async () => {
    const wait = waitForAgentTurn(pending("m-late", "t-late"), { poll: hangingPoll });
    await Promise.resolve();
    const finished = {
      agentMessage: { id: "r1" },
      processing: {
        ...cancelledAnswer("t-late").processing,
        status: "completed" as const,
        errorCode: null
      }
    };
    expect(await stopAgentReply("m-late", async () => finished)).toBe("finished");
    const result = (await wait) as typeof finished;
    expect(result.agentMessage).toEqual({ id: "r1" });
    expect(result.processing.status).toBe("completed");
  });

  it("keeps waiting when the stop could not reach the server", async () => {
    let answer!: (value: unknown) => void;
    const wait = waitForAgentTurn(pending("m-offline", "t-offline"), {
      poll: () => new Promise((resolve) => (answer = resolve as (value: unknown) => void))
    });
    await Promise.resolve();
    await expect(
      stopAgentReply("m-offline", async () => {
        throw new TypeError("Failed to fetch");
      })
    ).rejects.toThrow("Failed to fetch");
    expect(canStopAgentReply("m-offline")).toBe(true);
    answer({
      agentMessage: { id: "r2" },
      processing: { ...pending("m-offline", "t-offline").processing, status: "completed" }
    });
    expect((await wait).processing?.status).toBe("completed");
  });

  it("says a stopped reply was stopped, and a busy shop that it will be asked again", () => {
    expect(agentProcessingFailureMessage("AGENT_TURN_CANCELLED")).toBe("You stopped this reply.");
    expect(agentProcessingFailureMessage("AGENT_TURNS_BUSY")).toMatch(/busy.*saved/u);
  });
});

describe("Stop reply button", () => {
  function render(message: ChatMessage, props: Partial<Parameters<typeof StopReplyButton>[0]>) {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<StopReplyButton message={message} {...props} />));
    return { container, root };
  }
  const placeholder: ChatMessage = {
    id: `${agentTurnPendingPrefix}m9`,
    author: "grogoniclaw",
    body: "Working on a reply…",
    status: "sending",
    deviceOnlyAfter: "m9"
  };

  it("shows under a running reply's placeholder and stops that reply", async () => {
    const stop = vi.fn(async () => "stopped" as const);
    const { container, root } = render(placeholder, { stop, running: () => true });
    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Stop reply");
    await act(async () => button.click());
    expect(stop).toHaveBeenCalledWith("m9");
    act(() => root.unmount());
  });

  it("is absent under other messages and under a placeholder this page is not waiting on", () => {
    const other = render({ ...placeholder, id: "r1" }, { running: () => true });
    expect(other.container.querySelector("button")).toBeNull();
    const restored = render(placeholder, { running: () => false });
    expect(restored.container.querySelector("button")).toBeNull();
    act(() => {
      other.root.unmount();
      restored.root.unmount();
    });
  });

  it("says so when the stop failed", async () => {
    const stop = vi.fn(async () => {
      throw new Error("offline");
    });
    const { container, root } = render(placeholder, { stop, running: () => true });
    await act(async () => container.querySelector("button")!.click());
    expect(container.textContent).toContain("Could not stop the reply");
    act(() => root.unmount());
  });
});
