import { describe, expect, it, vi } from "vitest";
import type { PublicDaemonTask } from "@grogoni/shared-types";
import { createCp2Store } from "../services/api/src/cp2/store";

function fixture() {
  const sent: unknown[] = [];
  const store = createCp2Store({
    pushNotificationSender: async (_subscription, payload) => {
      sent.push(payload);
      return "sent";
    }
  });
  const actor = store.continueWithChannelPin({
    channel: "phone",
    destination: "+442079460112",
    pin: "3927"
  });
  const context = store.getGrogoniSessionContext({ sessionId: actor.session.id });
  const conversationId = context.conversationId;
  store.createConversationMessage({
    sessionId: actor.session.id,
    conversationId,
    clientMessageId: "origin-user-message",
    content: { type: "text", text: "Remember this." }
  });
  const task: PublicDaemonTask = {
    id: "11111111-1111-4111-8111-111111111111",
    key: "user-task",
    payload: {
      kind: "agent",
      message: "Remember this.",
      modelId: "selected",
      agentAdapterId: "grogoni",
      conversation: {
        id: conversationId,
        clientMessageId: "origin-user-message",
        scope: "test",
        kind: "reply"
      }
    },
    status: "completed",
    runAt: new Date().toISOString(),
    intervalMs: null,
    attempts: 1,
    maxAttempts: 3,
    executions: 1,
    leaseUntil: null,
    result: { text: "I remember." },
    errorCode: null,
    lane: "server",
    createdAt: new Date(Date.now() - 1000).toISOString(),
    updatedAt: new Date().toISOString()
  };
  return { store, actor, task, conversationId, sent };
}
describe("Phase 6 durable daemon message projection", () => {
  it("words a failed task neutrally in an agent session that is not My Assistant", () => {
    const { store, actor, task } = fixture();
    const session = store.createConversation({
      sessionId: actor.session.id,
      kind: "personal",
      activeShopId: null,
      title: "Restock maize"
    }).conversation;
    store.createConversationMessage({
      sessionId: actor.session.id,
      conversationId: session.id,
      clientMessageId: "session-origin",
      content: { type: "text", text: "Check stock." }
    });
    store.deliverDaemonTask(
      {
        ...task,
        status: "failed",
        result: null,
        errorCode: "PROVIDER_UNAVAILABLE",
        executions: 0,
        payload: {
          ...task.payload,
          conversation: {
            id: session.id,
            clientMessageId: "session-origin",
            scope: "test",
            kind: "reply"
          }
        } as PublicDaemonTask["payload"]
      },
      actor.user.id
    );
    const messages = store.getConversation({
      sessionId: actor.session.id,
      conversationId: session.id
    }).messages;
    expect(messages.find((message) => message.author === "agent")!.content).toEqual({
      type: "text",
      text: "This background task could not finish. You can retry it here."
    });
    for (const message of messages)
      if (message.content.type === "text") expect(message.content.text).not.toMatch(/daemon/iu);
  });
  it("delivers into the existing history exactly once without an authenticated browser", () => {
    const { store, actor, task, conversationId } = fixture();
    store.deliverDaemonTask(task, actor.user.id);
    store.deliverDaemonTask(task, actor.user.id);
    const view = store.getConversation({ sessionId: actor.session.id, conversationId });
    expect(view.messages).toHaveLength(2);
    expect(view.messages[1]).toMatchObject({
      author: "agent",
      content: { type: "text", text: "I remember." },
      replyToMessageId: view.messages[0]!.id,
      execution: { status: "completed", modelId: "selected" }
    });
    expect(view.messages[0]!.execution?.status).toBe("completed");
  });
  it("holds a voice-call reply until its message is saved, and leaves no note when it was cancelled", () => {
    const { store, actor, task, conversationId } = fixture();
    // The call's reply ran while its message ("Ongeza sukari") was still being saved.
    const voice: PublicDaemonTask = {
      ...task,
      id: "22222222-2222-4222-8222-222222222222",
      result: { text: "Sawa." },
      payload: {
        ...task.payload,
        conversation: {
          id: conversationId,
          clientMessageId: "voice-utterance",
          scope: "test",
          kind: "reply"
        }
      } as PublicDaemonTask["payload"]
    };
    const count = () =>
      store.getConversation({ sessionId: actor.session.id, conversationId }).messages.length;
    const before = count();
    expect(store.deliverDaemonTask(voice, actor.user.id, { awaitSource: true })).toBe(
      "source_pending"
    );
    expect(count()).toBe(before);
    store.createConversationMessage({
      sessionId: actor.session.id,
      conversationId,
      clientMessageId: "voice-utterance",
      content: { type: "text", text: "Ongeza sukari" }
    });
    expect(store.deliverDaemonTask(voice, actor.user.id, { awaitSource: true })).toBe("delivered");
    const messages = store.getConversation({
      sessionId: actor.session.id,
      conversationId
    }).messages;
    expect(messages.at(-1)).toMatchObject({
      author: "agent",
      content: { type: "text", text: "Sawa." },
      replyToMessageId: messages.at(-2)!.id
    });
    // The save failed and the call cancelled the reply: nothing to answer, so no note at all.
    const cancelled: PublicDaemonTask = {
      ...voice,
      id: "33333333-3333-4333-8333-333333333333",
      status: "cancelled",
      result: null,
      payload: {
        ...voice.payload,
        conversation: {
          id: conversationId,
          clientMessageId: "never-saved",
          scope: "test",
          kind: "reply"
        }
      } as PublicDaemonTask["payload"]
    };
    const settled = count();
    expect(store.deliverDaemonTask(cancelled, actor.user.id)).toBe("skipped");
    expect(count()).toBe(settled);
  });
  it("rejects cross-account projection and preserves failed-task history through successful retry", () => {
    const { store, actor, task, conversationId } = fixture();
    const stranger = store.continueWithChannelPin({
      channel: "phone",
      destination: "+442079460113",
      pin: "3927"
    });
    expect(() => store.deliverDaemonTask(task, stranger.user.id)).toThrow();
    store.deliverDaemonTask(
      { ...task, status: "failed", result: null, errorCode: "PROVIDER_UNAVAILABLE", executions: 0 },
      actor.user.id
    );
    store.deliverDaemonTask(
      { ...task, updatedAt: new Date(Date.parse(task.updatedAt) + 100).toISOString() },
      actor.user.id
    );
    const view = store.getConversation({ sessionId: actor.session.id, conversationId });
    expect(view.messages).toHaveLength(3);
    expect(view.messages[1]!.execution).toMatchObject({
      status: "failed",
      retryable: true,
      errorCode: "PROVIDER_UNAVAILABLE"
    });
    // The permanent conversation is "your assistant" in every reply, never "the daemon".
    expect(view.messages[1]!.content).toEqual({
      type: "text",
      text: "Your assistant could not finish this task. You can retry it here."
    });
    expect(view.messages[0]!.execution?.status).toBe("completed");
    store.deliverDaemonTask(
      { ...task, status: "queued", updatedAt: task.createdAt },
      actor.user.id
    );
    expect(
      store.getConversation({ sessionId: actor.session.id, conversationId }).messages[0]!.execution
        ?.status
    ).toBe("completed");
  });
  it("notifies a reply that lands in the same millisecond as its question at once", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-09T08:00:00.000Z"), toFake: ["Date"] });
    try {
      const { store, actor, task, conversationId, sent } = fixture();
      store.registerPushSubscription({
        sessionId: actor.session.id,
        endpoint: "https://push.example.test/same-ms",
        expirationTime: null,
        keys: {
          auth: "AAAAAAAAAAAAAAAAAAAAAA",
          p256dh: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
        }
      });
      store.deliverDaemonTask({ ...task, updatedAt: new Date().toISOString() }, actor.user.id);
      await store.deliverPendingMessageNotifications();
      expect(sent).toContainEqual(expect.objectContaining({ type: "message.new", conversationId }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("queues a private push notification for the daemon owner and preserves it through restore", async () => {
    const { store, actor, task, conversationId, sent } = fixture();
    store.registerPushSubscription({
      sessionId: actor.session.id,
      endpoint: "https://push.example.test/phase6",
      expirationTime: null,
      keys: {
        auth: "AAAAAAAAAAAAAAAAAAAAAA",
        p256dh: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
      }
    });
    store.deliverDaemonTask(task, actor.user.id);
    await store.deliverPendingMessageNotifications();
    expect(sent).toContainEqual(
      expect.objectContaining({
        type: "message.new",
        conversationId,
        body: "Open Grogoni to read your message."
      })
    );
    expect(JSON.stringify(sent)).not.toContain("I remember.");
    const restored = createCp2Store();
    restored.hydrateSnapshot(store.snapshot());
    expect(
      restored.getConversation({ sessionId: actor.session.id, conversationId }).messages
    ).toHaveLength(2);
  });
});
