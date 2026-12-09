// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatRuntimeState } from "../apps/web/src/hooks/useChatRuntimeState";
import {
  parseMarketplaceBuyIntent,
  parseReminderIntent
} from "../apps/web/src/chat-assistant-intents";
import { daemonTaskUpdatedEvent, readChatDaemonTasks } from "../apps/web/src/daemon-chat";
import { applyThreadRead } from "../apps/web/src/messaging/recent-sends";
import type { ConversationView } from "@grogoni/shared-types";
import type { ChatAttachment, ChatMessage, GrogoniMode } from "../apps/web/src/app-shell";
import type {
  ActiveBusiness,
  AgentSettings,
  SessionResponse
} from "../apps/web/src/grogoni-application-shared";

describe("buyer and seller assistant journeys", () => {
  let root: Root;
  let send: (text: string) => Promise<void>;
  let sendInCall: (text: string) => Promise<void>;
  let messages: ChatMessage[];
  let status: string;
  let draft: string;
  let completed: boolean;
  let attachments: ChatAttachment[];
  let historyRefresh: () => Promise<void>;
  let requests: Array<{ path: string; method: string; body: Record<string, unknown> }>;
  let holdMessages: Promise<void> | null = null;
  /** How many daemon task submissions fail with 503 before one succeeds. */
  let daemonFailures = 0;
  let daemonFailureStatus = 503;
  const search = vi.fn(async () => undefined);
  const session = {
    account: { id: "review-account" },
    user: { id: "review-user" },
    session: { id: "session" }
  } as SessionResponse;
  const task = () => ({
    id: "task-1",
    payload: {
      kind: "agent",
      message: "fixture",
      modelId: "gpt-6-luna",
      agentAdapterId: "grogoni"
    },
    status: completed ? "completed" : "queued",
    executions: completed ? 1 : 0,
    runAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    result: completed
      ? { text: "3 baskets cost 1,350 shillings.", modelId: "gpt-6-luna", executedBy: "server" }
      : null
  });
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-16T20:00:00Z"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    localStorage.clear();
    historyRefresh = async () => undefined;
    holdMessages = null;
    daemonFailures = 0;
    daemonFailureStatus = 503;
    completed = false;
    attachments = [];
    requests = [];
    messages = [];
    status = "";
    search.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url, "http://localhost").pathname;
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        // Read-only recovery runs on mount; these journeys assert submitted actions and routing.
        if (!(path === "/v1/daemon/tasks" && method === "GET"))
          requests.push({ path, method, body });
        let response: unknown;
        if (path === "/v1/daemon/tasks" && method === "POST" && daemonFailures > 0) {
          daemonFailures -= 1;
          return new Response(JSON.stringify({ code: "daemon_down", message: "Daemon down." }), {
            status: daemonFailureStatus,
            headers: { "content-type": "application/json" }
          });
        }
        // A call's reply streams: the task id, the reply text, then the finished task.
        if (
          path === "/v1/daemon/tasks" &&
          method === "POST" &&
          body.runNow === true &&
          (new Headers(init?.headers).get("accept") ?? "").includes("text/event-stream")
        )
          return new Response(
            [
              { type: "accepted", taskId: "task-1" },
              { type: "text", text: "Sawa." },
              { type: "result", body: { task: task() } }
            ]
              .map((event) => `data: ${JSON.stringify(event)}\n\n`)
              .join(""),
            { status: 201, headers: { "content-type": "text/event-stream" } }
          );
        if (path === "/v1/daemon/tasks" && method === "POST")
          response = { task: { ...task(), runAt: body.runAt ?? task().runAt } };
        else if (path === "/v1/daemon/tasks" && method === "GET") response = { tasks: [] };
        else if (path === "/v1/daemon/tasks/task-1") response = { task: task() };
        else if (path === "/buy/assistant")
          response = {
            reply: "3 baskets cost 1,350 shillings.",
            pendingCheckout: null,
            checkoutId: null
          };
        else if (path === "/v1/chat/images/read")
          response = {
            fileName: "receipt.png",
            text: "RECEIPT ZXQ-4827\nTOTAL KES 570",
            format: "ocr",
            engine: "gpt-6-luna",
            warnings: []
          };
        else if (path === "/v1/messages" && holdMessages !== null && (await holdMessages, true))
          response = {
            id: "persisted",
            conversationId: body.conversationId,
            author: "merchant",
            content: body.content,
            createdAt: new Date().toISOString(),
            status: "delivered"
          };
        else if (path === "/v1/messages")
          response = {
            id: "persisted",
            conversationId: body.conversationId,
            author: "merchant",
            content: body.content,
            createdAt: new Date().toISOString(),
            status: "delivered",
            channel: "web",
            deliveryAttempts: []
          };
        else if (path.endsWith("/runtime/turns"))
          response = {
            session: { id: "runtime" },
            turn: {
              status: "completed",
              response: "3 baskets cost 1,350 shillings.",
              plan: {
                toolName: "unknown.clarify",
                input: {},
                executedAt: new Date().toISOString(),
                confirmationToken: null
              },
              model: { status: "available", modelId: "gpt-6-luna", executionTarget: "backend" },
              toolResult: null
            }
          };
        else if (path.startsWith("/buy/checkouts/"))
          response = { handoffs: [{ orderId: "order-1", status: "delivered" }] };
        else throw new Error(`Unexpected ${method} ${path}`);
        return new Response(JSON.stringify(response), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      })
    );
    root = createRoot(document.createElement("div"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  async function mount(
    mode: GrogoniMode = "marketplace",
    business: ActiveBusiness | null = null,
    conversation: ConversationView | null = null,
    initialAttachments: ChatAttachment[] = []
  ) {
    function Harness() {
      const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
      const [chatDraft, setChatDraft] = useState("");
      const [pendingAttachments, setPendingAttachments] = useState(initialAttachments);
      attachments = pendingAttachments;
      messages = chatMessages;
      draft = chatDraft;
      const noop = async () => undefined;
      const runtime = useChatRuntimeState({
        business,
        mode,
        session,
        authBootstrapState: "authenticated",
        ensureAuthenticatedSession: async () => session,
        rejectDefinitiveAuthenticationFailure: () => false,
        agentSettings: { name: "Shopkeeper", model: "gpt-6-luna" } as AgentSettings,
        setStatusMessage: (text) => {
          status = text;
        },
        navigateToView: () => undefined,
        requireMessagingSignIn: () => undefined,
        searchBuyFeed: search,
        loadProducts: noop,
        loadSuppliers: noop,
        loadCustomers: noop,
        loadInvoices: noop,
        loadReports: noop,
        loadNotifications: noop,
        loadRuntimeSessions: () => historyRefresh(),
        createManagedRuntimeSession: async () => "runtime",
        ensureRuntimeSession: async () => "runtime",
        loadDocumentImports: noop,
        chatMessages,
        setChatMessages,
        chatDraft,
        setChatDraft,
        pendingAttachments,
        setPendingAttachments,
        runtimeSessionId: null,
        setRuntimeSessionId: () => undefined,
        replyToMessageId: null,
        setReplyToMessageId: () => undefined,
        activeConversationId: conversation?.conversation.id ?? null,
        activeConversation: conversation,
        loadMessagingInbox: noop,
        registerReset: () => undefined
      });
      send = runtime.sendChatDraft;
      sendInCall = (text) =>
        runtime.sendChatDraft(text, "grogoni", undefined, undefined, { voiceCall: true });
      return null;
    }
    await act(async () => root.render(<Harness />));
  }
  const receipt = {
    id: "photo-1",
    name: "receipt.png",
    type: "image/png",
    size: 8,
    category: "image",
    dataUrl: "data:image/png;base64,cGhvdG8="
  } as ChatAttachment;
  it.each(["marketplace", "seller"] as const)(
    "reads a receipt before the %s assistant turn",
    async (mode) => {
      await mount(
        mode,
        mode === "seller" ? ({ id: "shop-1", name: "Shop" } as ActiveBusiness) : null,
        null,
        [receipt]
      );
      await act(async () => send("Read this receipt"));
      expect(requests[0]?.path).toBe("/v1/chat/images/read");
      const turn = requests.find((request) =>
        request.path.endsWith(mode === "seller" ? "/runtime/turns" : "/v1/daemon/tasks")
      );
      expect(turn?.body.message).toContain("RECEIPT ZXQ-4827");
      expect(turn?.body.message).toContain("TOTAL KES 570");
      expect(messages.find((message) => message.author === "merchant")?.attachments).toEqual([
        receipt
      ]);
      expect(attachments).toEqual([]);
    }
  );
  it("keeps a buyer receipt out of private shop records even when the account owns a shop", async () => {
    const fetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) =>
      input.endsWith("/v1/chat/images/read")
        ? new Response(
            JSON.stringify({
              fileName: "receipt.png",
              text: "TOTAL 570",
              receiptFields: { supplier: { supplierName: "Acacia" }, products: [] }
            }),
            { headers: { "content-type": "application/json" } }
          )
        : fetch(input, init)
    );
    await mount("marketplace", { id: "shop-1", name: "Shop" } as ActiveBusiness, null, [receipt]);
    await act(async () => send("Read this receipt"));
    expect(requests.some((request) => request.path.includes("receipt-ocr/jobs"))).toBe(false);
    expect(
      requests.some((request) => request.path === "/v1/daemon/tasks" && request.method === "POST")
    ).toBe(true);
  });
  it("includes Luna's reading in a saved seller conversation before server processing", async () => {
    const conversation = {
      conversation: { id: "receipt-chat", kind: "personal", activeShopId: "shop-1" },
      participants: [],
      messages: []
    } as unknown as ConversationView;
    await mount("seller", { id: "shop-1", name: "Shop" } as ActiveBusiness, conversation, [
      receipt
    ]);
    await act(async () => send("Read this receipt"));
    const saved = requests.find((request) => request.path === "/v1/messages");
    expect((saved?.body.agent as { message: string })?.message).toContain("RECEIPT ZXQ-4827");
    expect(requests.findIndex((request) => request.path === "/v1/chat/images/read")).toBeLessThan(
      requests.findIndex((request) => request.path === "/v1/messages")
    );
  });
  it("keeps the receipt and draft retryable when Luna cannot read it", async () => {
    const fetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) =>
      input.endsWith("/v1/chat/images/read")
        ? new Response(JSON.stringify({ message: "Luna unavailable" }), {
            status: 503,
            headers: { "content-type": "application/json" }
          })
        : fetch(input, init)
    );
    await mount("marketplace", null, null, [receipt]);
    await act(async () => send("Read this receipt"));
    expect(status).toContain("Your draft is saved");
    expect(draft).toBe("Read this receipt");
    expect(attachments).toEqual([receipt]);
    expect(requests.some((request) => request.path === "/v1/daemon/tasks")).toBe(false);
  });
  it("does not send a human-directed receipt to Luna", async () => {
    const conversation = {
      conversation: { id: "human-chat", kind: "personal", activeShopId: null },
      participants: [{ role: "account", accountId: "another-person" }],
      messages: []
    } as unknown as ConversationView;
    await mount("marketplace", null, conversation, [receipt]);
    await act(async () => send("Here is your receipt"));
    expect(requests.some((request) => request.path === "/v1/chat/images/read")).toBe(false);
  });
  it("answers buyer arithmetic through the queued daemon without duplicate delivery", async () => {
    await mount();
    await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
    expect(search).not.toHaveBeenCalled();
    expect(
      requests.find((request) => request.path === "/v1/daemon/tasks" && request.method === "POST")
        ?.body.message
    ).toContain("A basket costs 450 shillings");
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(1);
    completed = true;
    await act(async () => window.dispatchEvent(new Event(daemonTaskUpdatedEvent)));
    expect(messages.filter((message) => message.body.includes("1,350"))).toHaveLength(1);
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(0);
  });
  it.each(["marketplace", "seller"] as const)(
    "schedules and cancels a %s reminder",
    async (mode) => {
      await mount(
        mode,
        mode === "seller" ? ({ id: "shop-1", name: "Shop" } as ActiveBusiness) : null
      );
      await act(async () => send("Remind me in 2 minutes to check my stock."));
      expect(search).not.toHaveBeenCalled();
      expect(requests.find((request) => request.method === "POST")?.body.runAt).toBe(
        "2026-10-16T20:02:00.000Z"
      );
      expect(messages.at(-1)?.body).toContain("Reminder scheduled");
      await act(async () => send("Cancel my latest reminder"));
      expect(
        requests.some((request) => request.method === "DELETE" && request.path.endsWith("task-1"))
      ).toBe(true);
      expect(messages.at(-1)?.body).toBe("Your latest reminder is cancelled.");
    }
  );
  it("asks for a tracking reference then loads the authenticated checkout status", async () => {
    await mount();
    await act(async () => send("Track my delivery"));
    expect(messages.at(-1)?.body).toContain("checkout ID");
    expect(requests).toHaveLength(0);
    await act(async () => send("Track my delivery 990a066d-2a72-4ebf-a1fe-337ee1c9dc8a"));
    expect(messages.at(-1)?.body).toBe("Order order-1: delivered");
    expect(search).not.toHaveBeenCalled();
  });
  it("asks for an unambiguous reminder time without enqueuing work", async () => {
    await mount();
    await act(async () => send("Remind me tomorrow to check stock"));
    expect(messages.at(-1)?.body).toContain("When should I remind you?");
    expect(requests).toHaveLength(0);
  });
  it("keeps explicit shopping requests on marketplace search", async () => {
    await mount();
    await act(async () => send("Find me 50kg maize nearby"));
    expect(search).not.toHaveBeenCalled();
    expect(requests).toEqual([
      expect.objectContaining({
        path: "/buy/assistant",
        body: expect.objectContaining({ message: "Find me 50kg maize nearby" })
      })
    ]);
  });
  it("recovers queued replies after reload only in their originating buyer or seller scope", async () => {
    await mount();
    await act(async () => send("Remind me in 2 minutes to check stock."));
    await mount("seller", { id: "another-shop", name: "Other Shop" } as ActiveBusiness);
    completed = true;
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(messages).toHaveLength(0);
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(1);
    await mount();
    expect(messages.at(-1)?.body).toContain("Reminder: check stock");
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(0);
  });
  it("releases seller chat after the reply while runtime history is still refreshing", async () => {
    historyRefresh = () => new Promise<void>(() => {});
    await mount("seller", { id: "shop-1", name: "Shop" } as ActiveBusiness);
    await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
    expect(messages.at(-1)?.body).toContain("1,350");
    expect(messages.find((message) => message.author === "merchant")?.status).toBe("sent");
    expect(requests.some((request) => request.path === "/businesses/shop-1/runtime/turns")).toBe(
      true
    );
  });
  it("does not send human-directed shopping or reminder messages to marketplace search or the model", async () => {
    const conversation = {
      conversation: { id: "human-chat", kind: "personal", activeShopId: null },
      participants: [{ role: "account", accountId: "another-person" }],
      messages: []
    } as unknown as ConversationView;
    await mount("marketplace", null, conversation);
    await act(async () => send("Find me 50kg maize nearby"));
    await act(async () => send("Remind me in 2 minutes to check stock"));
    expect(search).not.toHaveBeenCalled();
    expect(requests.every((request) => request.path.endsWith("/encryption-devices"))).toBe(true);
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(0);
  });
  it("delivers the scheduled reminder text after reload regardless of model wording", async () => {
    await mount();
    await act(async () => send("Remind me in 2 minutes to check my stock."));
    completed = true;
    await mount();
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(messages.at(-1)?.body).toBe("Reminder: check my stock");
    expect(readChatDaemonTasks(session.account.id)).toHaveLength(0);
  });
  it("restores the seller draft after a temporary runtime outage", async () => {
    const fetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input.endsWith("/runtime/turns"))
        return new Response(
          JSON.stringify({ code: "service_unavailable", message: "Unavailable" }),
          { status: 503, headers: { "content-type": "application/json" } }
        );
      return fetch(input, init);
    });
    await mount("seller", { id: "shop-1", name: "Shop" } as ActiveBusiness);
    await act(async () => send("Show my products"));
    expect(draft).toBe("Show my products");
    expect(
      messages.some((message) => message.author === "merchant" && message.status === "pending")
    ).toBe(false);
    expect(messages.at(-1)?.body).toContain("Your draft is saved");
  });
  it("does not mistake an order status question for a purchase", () => {
    expect(parseMarketplaceBuyIntent("What is my order status?")).toBeNull();
    expect(parseMarketplaceBuyIntent("Track my order")).toBeNull();
    expect(
      parseMarketplaceBuyIntent("If I buy 3 baskets at 450 each, how much is that?")
    ).toBeNull();
    expect(parseMarketplaceBuyIntent("I want to order maize")).toBe("maize");
    expect(parseMarketplaceBuyIntent("Nitafutie mahindi")).toBe("mahindi");
    expect(parseReminderIntent("Remind me in 0 minutes to check stock")).toEqual({
      kind: "clarify"
    });
  });

  describe("in a voice call every turn is stored on the server", () => {
    const chat = {
      conversation: { id: "call-chat", kind: "personal", activeShopId: null },
      participants: [],
      messages: []
    } as unknown as ConversationView;
    const posted = () =>
      requests
        .filter((request) => request.path === "/v1/messages")
        .map((request) => (request.body.content as { text?: string } | undefined)?.text);
    const settle = async () => {
      for (let index = 0; index < 10; index += 1) await act(async () => Promise.resolve());
    };

    it("a shop owner's buy phrase goes to the server agent, not the on-device search", async () => {
      await mount("marketplace", { id: "shop-1", name: "Shop" } as ActiveBusiness, chat);
      await act(async () => sendInCall("Help me buy 2kg of sugar"));
      await settle();
      expect(search).not.toHaveBeenCalled();
      expect(posted()).toContain("Help me buy 2kg of sugar");
      expect(messages.some((message) => message.deviceOnlyIn !== undefined)).toBe(false);
      // Typed, the same phrase is searched on the device (unchanged).
      await act(async () => send("Help me buy 2kg of sugar"));
      await settle();
      expect(search).toHaveBeenCalled();
    });

    it("shop registration is never started from a transcription; the turn reaches the server", async () => {
      await mount("marketplace", null, chat);
      await act(async () => sendInCall("I want to create my shop"));
      await settle();
      expect(posted()).toContain("I want to create my shop");
      expect(messages.some((message) => message.deviceOnlyIn !== undefined)).toBe(false);
      // Typed, the on-device registration flow still answers.
      await act(async () => send("I want to create my shop"));
      await settle();
      expect(messages.some((message) => message.deviceOnlyIn !== undefined)).toBe(true);
    });

    it("a call turn ends a shop registration in progress, so later typing is not taken as its answer", async () => {
      await mount("marketplace", null, chat);
      await act(async () => send("I want to create my shop"));
      await settle();
      const asked = messages.length;
      await act(async () => sendInCall("Thanks, show me my orders"));
      await settle();
      await act(async () => send("Show me my orders"));
      await settle();
      expect(posted()).toContain("Show me my orders");
      // No new on-device registration question after the call.
      expect(messages.slice(asked).filter((message) => message.deviceOnlyIn !== undefined)).toEqual(
        []
      );
    });

    it("a buyer's first question goes to the server, not the guest classifier on the device", async () => {
      await mount("marketplace", null, chat);
      await act(async () => sendInCall("Find me 50kg maize nearby"));
      await settle();
      expect(posted()).toContain("Find me 50kg maize nearby");
      expect(messages.some((message) => message.deviceOnlyIn !== undefined)).toBe(false);
    });

    it("a call's reply starts while its message is still being saved", async () => {
      await mount("marketplace", null, chat);
      let release!: () => void;
      holdMessages = new Promise((resolve) => (release = resolve));
      let sent!: Promise<void>;
      await act(async () => {
        sent = sendInCall("Ongeza sukari");
      });
      await settle();
      const reply = requests.find(
        (request) => request.path === "/v1/daemon/tasks" && request.method === "POST"
      );
      expect(reply?.body).toMatchObject({ runNow: true, message: "Ongeza sukari" });
      // The message is still being saved: the reply did not wait for it.
      expect(posted()).toContain("Ongeza sukari");
      expect(messages.find((message) => message.id === "persisted")).toBeUndefined();
      release();
      await act(async () => sent);
      await settle();
      // The reply streamed into a live bubble the call speaks.
      expect(messages.some((message) => message.body.startsWith("Sawa."))).toBe(true);
      expect(
        requests.some(
          (request) => request.method === "DELETE" && request.path.startsWith("/v1/daemon/tasks/")
        )
      ).toBe(false);
    });

    it("cancels a call's reply when its message could not be saved, and shows none of it", async () => {
      await mount("marketplace", null, chat);
      holdMessages = Promise.reject(new Error("offline"));
      holdMessages.catch(() => {});
      await act(async () => sendInCall("Ongeza sukari"));
      await settle();
      expect(
        requests.some(
          (request) => request.method === "DELETE" && request.path === "/v1/daemon/tasks/task-1"
        )
      ).toBe(true);
      expect(
        messages.some(
          (message) => message.author === "grogoniclaw" && message.body.startsWith("Sawa.")
        )
      ).toBe(false);
      expect(draft).toBe("Ongeza sukari");
    });

    it("typed, a buyer's first question is still answered on the device (unchanged)", async () => {
      await mount("marketplace", null, chat);
      await act(async () => send("Find me 50kg maize nearby"));
      await settle();
      expect(messages.some((message) => message.deviceOnlyIn !== undefined)).toBe(true);
    });
  });

  it("a thread read that lands while a buyer send is in flight keeps its bubble, under the id the server stores", async () => {
    const chat = {
      conversation: { id: "buyer-chat", kind: "personal", activeShopId: null },
      participants: [],
      messages: []
    } as unknown as ConversationView;
    let release!: () => void;
    await mount("marketplace", null, chat);
    // A follow-up (the first message of a fresh chat goes to the guest classifier instead).
    await act(async () => send("Hello"));
    for (let index = 0; index < 5; index += 1) await act(async () => Promise.resolve());
    requests = [];
    holdMessages = new Promise((resolve) => (release = resolve));
    await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
    for (let index = 0; index < 5; index += 1) await act(async () => Promise.resolve());
    const sending = requests.find((request) => request.path === "/v1/messages");
    expect(sending).toBeDefined();
    // A read that started before the send was accepted answers without it.
    const read = applyThreadRead({
      conversationId: "buyer-chat",
      serverMessages: [],
      known: [],
      waiting: []
    });
    const after = read(messages);
    const bubbles = after.filter((message) => message.body.startsWith("A basket"));
    expect(bubbles).toHaveLength(1);
    expect(bubbles[0]!.id).toBe(sending!.body.clientMessageId);
    release();
    for (let index = 0; index < 5; index += 1) await act(async () => Promise.resolve());
  });

  describe("a buyer send the server accepted", () => {
    const chat = {
      conversation: { id: "buyer-chat", kind: "personal", activeShopId: null },
      participants: [],
      messages: []
    } as unknown as ConversationView;
    const settle = async () => {
      for (let index = 0; index < 10; index += 1) await act(async () => Promise.resolve());
    };
    async function followUp(text: string) {
      await mount("marketplace", null, chat);
      await act(async () => send("Hello"));
      await settle();
      requests = [];
      await act(async () => send(text));
      await settle();
    }

    it("is shown under its server id with its client id kept, so a read of either copy shows it once", async () => {
      await followUp("A basket costs 450 shillings. What do 3 baskets cost?");
      const posted = requests.find((request) => request.path === "/v1/messages");
      const bubble = messages.find((message) => message.body.startsWith("A basket"));
      expect(bubble).toMatchObject({
        id: "persisted",
        clientMessageId: posted!.body.clientMessageId,
        status: "sent"
      });
      const serverCopy = { ...bubble!, deviceOnlyIn: undefined };
      for (const server of [[], [serverCopy]]) {
        const read = applyThreadRead({
          conversationId: "buyer-chat",
          serverMessages: server,
          known: [],
          waiting: []
        });
        expect(
          read(read(messages)).filter((message) => message.body.startsWith("A basket"))
        ).toHaveLength(1);
      }
    });

    it("retries the assistant task through a brief outage, with no second message", async () => {
      await mount("marketplace", null, chat);
      await act(async () => send("Hello"));
      await settle();
      requests = [];
      daemonFailures = 1;
      await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
      for (let step = 0; step < 4; step += 1) {
        await act(async () => vi.advanceTimersByTimeAsync(2_000));
        await settle();
      }
      const sent = requests.find((request) => request.path === "/v1/messages");
      const tasks = requests.filter(
        (request) =>
          request.path === "/v1/daemon/tasks" &&
          request.body.key === `chat:${String(sent?.body.clientMessageId)}`
      );
      expect(tasks).toHaveLength(2);
      expect(new Set(tasks.map((request) => request.body.key)).size).toBe(1);
      expect(requests.filter((request) => request.path === "/v1/messages")).toHaveLength(1);
      expect(messages.some((message) => message.id.startsWith("agent-turn-failed-"))).toBe(false);
    });

    it("does not repeat a task the server refused for good", async () => {
      await mount("marketplace", null, chat);
      await act(async () => send("Hello"));
      await settle();
      requests = [];
      daemonFailures = Number.POSITIVE_INFINITY;
      daemonFailureStatus = 400;
      await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
      for (let step = 0; step < 4; step += 1) {
        await act(async () => vi.advanceTimersByTimeAsync(2_000));
        await settle();
      }
      expect(requests.filter((request) => request.path === "/v1/daemon/tasks")).toHaveLength(1);
      expect(messages.some((message) => message.id === "agent-turn-failed-persisted")).toBe(true);
    });

    it("stays sent when the assistant cannot be reached, says so under it, and is not resent", async () => {
      await mount("marketplace", null, chat);
      await act(async () => send("Hello"));
      await settle();
      requests = [];
      daemonFailures = Number.POSITIVE_INFINITY;
      await act(async () => send("A basket costs 450 shillings. What do 3 baskets cost?"));
      for (let step = 0; step < 4; step += 1) {
        await act(async () => vi.advanceTimersByTimeAsync(2_000));
        await settle();
      }
      const bubbles = messages.filter((message) => message.body.startsWith("A basket"));
      expect(bubbles).toHaveLength(1);
      expect(bubbles[0]).toMatchObject({ id: "persisted", status: "sent" });
      expect(draft).toBe("");
      expect(requests.filter((request) => request.path === "/v1/messages")).toHaveLength(1);
      // An agent notice under the saved message (a voice call speaks it and listens again).
      const notice = messages.find((message) => message.id === "agent-turn-failed-persisted");
      expect(notice).toMatchObject({ author: "grogoniclaw" });
      expect(notice?.body).toBe("Saved, but I could not answer. Ask again.");
      expect(messages.indexOf(notice!)).toBe(messages.indexOf(bubbles[0]!) + 1);
      // Nothing retries it, so it is not marked as waiting, and later reads keep it in place
      // (a waiting copy would be moved to the end of the thread on every read).
      expect(notice?.outboxState).toBeUndefined();
      const later = [
        {
          id: "persisted",
          author: "merchant",
          body: bubbles[0]!.body,
          createdAt: "2026-10-16T20:00:01Z"
        },
        { id: "s3", author: "merchant", body: "Q again", createdAt: "2026-10-16T20:00:09Z" },
        { id: "a3", author: "grogoniclaw", body: "Answer", createdAt: "2026-10-16T20:00:10Z" }
      ] as ChatMessage[];
      let thread = messages;
      for (let read = 0; read < 3; read += 1)
        thread = applyThreadRead({
          conversationId: "buyer-chat",
          serverMessages: later,
          known: [],
          waiting: []
        })(thread);
      const order = thread
        .map((message) => message.id)
        .filter((id) => ["persisted", "agent-turn-failed-persisted", "s3", "a3"].includes(id));
      expect(order).toEqual(["persisted", "agent-turn-failed-persisted", "s3", "a3"]);
    });
  });
});
