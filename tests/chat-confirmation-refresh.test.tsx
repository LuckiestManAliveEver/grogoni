// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("../apps/web/src/api-helpers", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  postJson: mocks.post
}));
import type { ChatMessage } from "../apps/web/src/app-shell";
import {
  keepDeviceOnlyMessages,
  readDeviceOnlyMessages
} from "../apps/web/src/chat-device-only-messages";
import { withoutSettledApprovals } from "../apps/web/src/messaging/settled-approvals";
import { useChatRuntimeState } from "../apps/web/src/hooks/useChatRuntimeState";

describe("chat confirmation completion", () => {
  it("finishes a saved action even while customer and history refreshes remain pending", async () => {
    const refresh = vi.fn(() => new Promise<void>(() => {}));
    const setStatusMessage = vi.fn();
    const setChatMessages = vi.fn();
    mocks.post.mockResolvedValue({
      session: { id: "runtime", turnCount: 2 },
      turn: {
        status: "completed",
        response: "Customer saved",
        plan: { toolName: "customer.create" }
      }
    });
    let hook: ReturnType<typeof useChatRuntimeState>;
    function Harness() {
      hook = useChatRuntimeState({
        business: { id: "shop" },
        session: null,
        mode: "seller",
        activeConversationId: null,
        chatMessages: [],
        runtimeSessionId: "runtime",
        setRuntimeSessionId: vi.fn(),
        setChatMessages,
        setStatusMessage,
        loadCustomers: refresh,
        loadRuntimeSessions: refresh,
        registerReset: vi.fn()
      } as unknown as Parameters<typeof useChatRuntimeState>[0]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    try {
      await act(async () => root.render(createElement(Harness)));
      await act(async () => {
        await hook.confirmRuntimeAction("approval");
      });
    } finally {
      await act(async () => root.unmount());
    }
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(setStatusMessage).toHaveBeenCalledWith("Runtime completed");
    expect(setChatMessages).toHaveBeenCalled();
  });

  describe("in a saved chat", () => {
    const asked = {
      id: "a1",
      clientMessageId: "agent-reply-m1",
      author: "grogoniclaw",
      body: "Add Akinyi?",
      confirmationToken: "t1",
      content: {
        type: "confirmation",
        confirmationToken: "t1",
        prompt: "Add Akinyi?",
        approvalScope: { businessId: "shop", runtimeSessionId: "r1", conversationId: "chat" }
      }
    } as ChatMessage;

    async function tap(
      run: (hook: ReturnType<typeof useChatRuntimeState>) => Promise<void>,
      answer: (path: string, body: Record<string, unknown>) => Promise<unknown>
    ) {
      localStorage.clear();
      mocks.post.mockReset();
      mocks.post.mockImplementation(answer);
      let messages: ChatMessage[] = [asked];
      let hook: ReturnType<typeof useChatRuntimeState>;
      function Harness() {
        hook = useChatRuntimeState({
          business: { id: "shop" },
          session: { account: { id: "acc" }, user: { id: "u" } },
          mode: "seller",
          activeConversationId: "chat",
          chatMessages: [asked],
          runtimeSessionId: null,
          setRuntimeSessionId: vi.fn(),
          setChatMessages: (next: ChatMessage[] | ((now: ChatMessage[]) => ChatMessage[])) => {
            messages = typeof next === "function" ? next(messages) : next;
          },
          setStatusMessage: vi.fn(),
          loadCustomers: vi.fn(async () => undefined),
          loadRuntimeSessions: vi.fn(async () => undefined),
          registerReset: vi.fn()
        } as unknown as Parameters<typeof useChatRuntimeState>[0]);
        return null;
      }
      const root = createRoot(document.createElement("div"));
      await act(async () => root.render(createElement(Harness)));
      await act(async () => run(hook));
      await act(async () => root.unmount());
      const saved = () =>
        mocks.post.mock.calls
          .filter(([path]) => path === "/v1/messages")
          .map(([, body]) => body as Record<string, unknown>);
      // What the 4-second refresh shows when the server has no more than the request.
      const refreshed = () =>
        withoutSettledApprovals(
          keepDeviceOnlyMessages([], [asked], "chat", readDeviceOnlyMessages("acc"))
        );
      return { messages: () => messages, saved, refreshed };
    }
    const done = {
      session: { id: "r1", turnCount: 2 },
      turn: { status: "completed", response: "Added.", plan: { toolName: "customer.create" } }
    };

    it("saves Confirm and its result, and takes the buttons away for good", async () => {
      const chat = await tap(
        (hook) => hook.confirmRuntimeAction("t1"),
        async (path) => (path === "/v1/messages" ? { id: "x" } : done)
      );
      expect(chat.saved()).toMatchObject([
        { conversationId: "chat", clientMessageId: "settled-a1", content: { text: "Confirm" } },
        { clientMessageId: "agent-reply-settled-a1", author: "agent", content: { text: "Added." } }
      ]);
      expect(chat.messages().map((message) => message.body)).toEqual([
        "Add Akinyi?",
        "Confirm",
        "Added."
      ]);
      expect(chat.messages()[0]).not.toHaveProperty("confirmationToken");
      expect(chat.refreshed().map((message) => message.body)).toEqual([
        "Add Akinyi?",
        "Confirm",
        "Added."
      ]);
      expect(chat.refreshed()[0]).not.toHaveProperty("confirmationToken");
    });

    it("saves Reject", async () => {
      const chat = await tap(
        (hook) => hook.rejectRuntimeAction("t1"),
        async () => ({})
      );
      expect(chat.saved()).toMatchObject([
        { clientMessageId: "settled-a1", content: { text: "Reject" } }
      ]);
      expect(chat.refreshed()[0]).not.toHaveProperty("confirmationToken");
    });

    it("records nothing and keeps the buttons when the action was not taken", async () => {
      const chat = await tap(
        (hook) => hook.confirmRuntimeAction("t1"),
        async () => {
          throw new Error("offline");
        }
      );
      expect(chat.saved()).toEqual([]);
      expect(chat.messages()).toEqual([asked]);
      expect(chat.refreshed()).toEqual([asked]);
    });

    it("tries a failed save again", async () => {
      let failures = 1;
      const chat = await tap(
        (hook) => hook.confirmRuntimeAction("t1"),
        async (path) => {
          if (path !== "/v1/messages") return done;
          if (failures-- > 0) throw new Error("offline");
          return { id: "x" };
        }
      );
      await vi.waitFor(() => expect(chat.saved()).toHaveLength(3), { timeout: 3000 });
      expect(chat.saved().map((body) => body.clientMessageId)).toEqual([
        "settled-a1",
        "settled-a1",
        "agent-reply-settled-a1"
      ]);
    });
  });
});
