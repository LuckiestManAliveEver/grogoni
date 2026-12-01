// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessageSummary } from "@grogoni/shared-types";
import type { ChatMessage } from "../apps/web/src/app-shell";
import { mapConversationMessage } from "../apps/web/src/chat-message-plumbing";
import { inferenceHistory } from "../apps/web/src/chat-device-only-messages";
import { localRuntimeMessages } from "../apps/web/src/runtime-handoff";
import { VoiceCallButton, VoiceCallTitle } from "../apps/web/src/ChatVoiceCall";
import { VoiceCallPanel } from "../apps/web/src/VoiceCallPanel";
import { AgentTitleRow } from "../apps/web/src/AgentTitleRow";
import type { useConversationVoice } from "../apps/web/src/hooks/useConversationVoice";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Voice = ReturnType<typeof useConversationVoice>;
const voice = (overrides: Partial<Voice> = {}): Voice => ({
  state: "off",
  error: null,
  enabled: false,
  startedAt: null,
  heard: null,
  toggle: vi.fn(async () => {}),
  bargeIn: vi.fn(),
  finishUtterance: vi.fn(),
  dismissError: vi.fn(),
  muted: false,
  toggleMute: vi.fn(),
  ...overrides
});

let root: Root | null = null;
function render(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the call icon beside the agent's name", () => {
  it("starts a call with the named agent, and ends it while one runs", () => {
    const idle = voice();
    const view = render(<VoiceCallButton voice={idle} available agentName="Shopkeeper" />);
    const button = view.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Start voice call with Shopkeeper");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.querySelector(".call-icon")).not.toBeNull();
    act(() => button.click());
    expect(idle.toggle).toHaveBeenCalledOnce();

    const live = voice({ enabled: true, state: "listening" });
    act(() =>
      root!.render(<VoiceCallButton voice={live} available={false} agentName="Shopkeeper" />)
    );
    // A running call can always be ended, even when a new one could not start.
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("End voice call with Shopkeeper");
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("is disabled when no call can start (a draft or attachment is pending)", () => {
    const view = render(<VoiceCallButton voice={voice()} available={false} agentName="Juma" />);
    expect(view.querySelector("button")!.disabled).toBe(true);
  });
});

describe("the call view", () => {
  it("shows who is on the call, its state and length, what was heard, and hangs up", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
    const live = voice({
      enabled: true,
      state: "listening",
      startedAt: new Date("2026-11-29T09:58:55Z"),
      heard: "Two crates of soda"
    });
    const view = render(<VoiceCallPanel voice={live} agentName="Shopkeeper" />);
    const panel = view.querySelector("section")!;
    expect(panel.getAttribute("aria-label")).toBe("Voice call with Shopkeeper");
    expect(panel.className).toContain("voice-call-listening");
    expect(view.querySelector('[role="status"]')!.textContent).toBe("Listening");
    expect(view.querySelector('[role="timer"]')!.textContent).toBe("1:05");
    act(() => vi.advanceTimersByTime(2_000));
    expect(view.querySelector('[role="timer"]')!.textContent).toBe("1:07");
    expect(view.textContent).toContain("You said: “Two crates of soda”");
    expect(view.textContent).toContain("stays in this chat after the call");
    expect(view.querySelector(".voice-call-orb")!.textContent).toBe("S");
    // Interrupt is offered only while the agent is speaking.
    expect([...view.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Done speaking",
      "Mute",
      "End call",
      "Type instead"
    ]);
    act(() => [...view.querySelectorAll("button")][0]!.click());
    expect(live.finishUtterance).toHaveBeenCalledOnce();
    act(() => [...view.querySelectorAll("button")].at(-1)!.click());
    expect(live.toggle).toHaveBeenCalledOnce();
  });

  it("offers Interrupt while speaking, and shows a notice in place of the state", () => {
    const speaking = voice({
      enabled: true,
      state: "speaking",
      startedAt: new Date(),
      error: "Didn't catch that. Listening again."
    });
    const view = render(<VoiceCallPanel voice={speaking} agentName="Shopkeeper" />);
    expect(view.querySelector('[role="status"]')!.textContent).toBe(
      "Didn't catch that. Listening again."
    );
    const interrupt = [...view.querySelectorAll("button")].find(
      (button) => button.textContent === "Interrupt"
    )!;
    act(() => interrupt.click());
    expect(speaking.bargeIn).toHaveBeenCalledOnce();
  });
});

describe("a call's record in the thread", () => {
  const session = { account: { id: "account-1" }, user: { id: "user-1" } } as Parameters<
    typeof mapConversationMessage
  >[2];
  const record: ConversationMessageSummary = {
    id: "record-1",
    conversationId: "chat-1",
    clientMessageId: "record-1",
    idempotencyKey: "voice-call:user-1:call-1234",
    author: "system",
    authorId: "user-1",
    content: { type: "text", text: "Voice call · 2 min 14 s · 3 spoken messages" },
    status: "delivered",
    selectedChannel: "grogoni",
    actualChannel: "grogoni",
    sentAt: "2026-11-29T10:02:14Z",
    deliveredAt: "2026-11-29T10:02:14Z",
    readAt: null,
    clientTimestamp: null,
    createdAt: "2026-11-29T10:02:14Z"
  };

  it("is a server note, not a message from the person", () => {
    const mapped = mapConversationMessage(record, [], session);
    expect(mapped.system).toBe(true);
    expect(mapped.body).toBe("Voice call · 2 min 14 s · 3 spoken messages");
    const spoken = mapConversationMessage(
      { ...record, id: "said-1", author: "user", idempotencyKey: "said-1" },
      [],
      session
    );
    expect(spoken.system).toBeUndefined();
  });

  it("never reaches an on-device model or a runtime handoff as something the person said", () => {
    const thread: ChatMessage[] = [
      { id: "said-1", author: "merchant", body: "Add two crates" },
      { id: "reply-1", author: "grogoniclaw", body: "Added." },
      mapConversationMessage(record, [], session)
    ];
    expect(inferenceHistory(thread).map((message) => message.content)).toEqual([
      "Add two crates",
      "Added."
    ]);
    expect(localRuntimeMessages(thread).map((message) => message.id)).toEqual([
      "said-1",
      "reply-1"
    ]);
  });
});

describe("the agent's title row", () => {
  const row = (presence: "online" | null) =>
    render(
      <AgentTitleRow
        assistantName={null}
        agentName="Shopkeeper"
        hasBusiness
        onOpenAssistant={() => {}}
        onOpenAgentProfile={() => {}}
        presence={presence}
        onPresenceChange={() => {}}
      />
    );

  it("names the agent and, being per message, carries no call icon (the pinned title row does)", () => {
    const view = row(null);
    expect([...view.querySelectorAll("button")].map((button) => button.textContent)).toEqual([
      "Shopkeeper"
    ]);
  });

  it("shows the shop presence buttons only when given a presence (the seller's own shop)", () => {
    expect(row(null).querySelectorAll("button")).toHaveLength(1);
    act(() => root!.unmount());
    root = null;
    expect(row("online").querySelectorAll("button").length).toBeGreaterThan(1);
  });
});

describe("the agent chat's title row", () => {
  it("shows the agent's name and the call icon, and explains why a call cannot start", () => {
    const view = render(
      <VoiceCallTitle voice={voice()} available={false} agentName="Shopkeeper" />
    );
    const row = view.querySelector(".voice-call-title")!;
    expect(row.textContent).toBe("Shopkeeper");
    const button = row.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Start voice call with Shopkeeper");
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Clear your message to call");
  });
});

describe("server messages with a card", () => {
  it("keep rendering as their card (status broadcast, checkout), not as a note", () => {
    const session = { account: { id: "account-1" }, user: { id: "user-1" } } as Parameters<
      typeof mapConversationMessage
    >[2];
    const broadcast = mapConversationMessage(
      {
        id: "status-1",
        conversationId: "chat-1",
        clientMessageId: "status-1",
        idempotencyKey: "status-1",
        author: "system",
        authorId: "user-1",
        content: { type: "status-broadcast", statusBroadcastId: "broadcast-1" },
        status: "delivered",
        selectedChannel: "grogoni",
        actualChannel: "grogoni",
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        clientTimestamp: null,
        createdAt: "2026-11-29T10:00:00Z"
      } as ConversationMessageSummary,
      [],
      session
    );
    expect(broadcast.system).toBeUndefined();
    expect(broadcast.content).toMatchObject({ type: "status-broadcast" });
  });
});
