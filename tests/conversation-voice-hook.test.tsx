// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../apps/web/src/app-shell";
import type * as VoiceNote from "../apps/web/src/messaging/voice-note";
import type * as VoiceActivity from "../apps/web/src/messaging/voice-activity";
import type * as VoiceSpeech from "../apps/web/src/messaging/voice-speech";

const fakes = vi.hoisted(() => ({
  record: vi.fn(),
  watch: vi.fn(),
  transcribe: vi.fn(),
  speak: vi.fn(),
  stop: vi.fn(),
  close: vi.fn()
}));
vi.mock("../apps/web/src/messaging/voice-note", async (original) => ({
  ...(await original<typeof VoiceNote>()),
  startConversationRecording: fakes.record
}));
vi.mock("../apps/web/src/messaging/voice-activity", async (original) => ({
  ...(await original<typeof VoiceActivity>()),
  watchVoiceActivity: fakes.watch
}));
vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeech>()),
  browserSpeechEnvironment: () => ({}),
  createSpeechSession: () => ({ speak: fakes.speak, close: fakes.close }),
  transcribeRecording: fakes.transcribe
}));
const { useConversationVoice } = await import("../apps/web/src/hooks/useConversationVoice");
const { DictationError } = await import("../apps/web/src/messaging/voice-speech");
const { sendFailedNotice } = await import("../apps/web/src/messaging/conversation-voice");
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** About as large as the shortest real MediaRecorder file (tiny files are refused unsent). */
const recordedAudio = "a".repeat(1024);

function memoryQueue(initial: string | null = null) {
  let value = initial;
  return { read: () => value, write: (next: string | null) => void (value = next) };
}

describe("conversation voice hook", () => {
  it("sends speech, reads a streamed reply, and handles a spoken interruption", async () => {
    let activity!: (value: "speech" | "silence") => void;
    const recording = () => ({
      startedAt: new Date(),
      stream: {} as MediaStream,
      cancel: vi.fn(),
      stop: vi.fn(async () => new File([recordedAudio], "note.webm", { type: "audio/webm" }))
    });
    fakes.record.mockReset().mockImplementation(async () => recording());
    fakes.watch.mockReset().mockImplementation((_stream, callback) => {
      activity = callback;
      return vi.fn();
    });
    fakes.transcribe.mockReset().mockResolvedValue("One crate");
    fakes.speak.mockReset().mockReturnValue({ done: new Promise(() => {}), stop: fakes.stop });
    fakes.stop.mockReset();
    fakes.close.mockReset();
    const send = vi.fn();
    let voice!: ReturnType<typeof useConversationVoice>;
    function Harness({ messages, busy }: { messages: ChatMessage[]; busy: boolean }) {
      voice = useConversationVoice({
        conversationId: "one",
        accountId: "account-1",
        available: true,
        busy,
        messages,
        send,
        stopOtherPlayback: () => {},
        toggleGuardMs: 0,
        callQueue: memoryQueue()
      });
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Harness messages={[]} busy={false} />));
    expect(voice.enabled).toBe(false);
    await act(async () => voice.toggle());
    expect(voice.state).toBe("listening");
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(voice.state).toBe("paused");
    expect(voice.enabled).toBe(true);
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(voice.state).toBe("listening");
    await act(async () => {
      voice.finishUtterance();
    });
    // Each utterance carries the call's id, so it is stored as spoken (content.interaction).
    expect(send).toHaveBeenCalledWith("One crate", {
      voiceCall: true,
      voiceSessionId: expect.stringMatching(/^[A-Za-z0-9_-]{8,80}$/u)
    });
    expect(voice.state).toBe("waiting");
    await act(async () =>
      root.render(
        <Harness
          busy
          messages={[
            { id: "agent-preview-live", author: "grogoniclaw", body: "First sentence. More" }
          ]}
        />
      )
    );
    expect(fakes.speak).toHaveBeenCalledWith("First sentence.");
    expect(voice.state).toBe("speaking");
    await act(async () => activity("speech"));
    expect(fakes.stop).toHaveBeenCalledOnce();
    // Interrupted by speech: the person is talking now.
    expect(voice.state).toBe("user_speaking");
    await act(async () => activity("silence"));
    expect(voice.state).toBe("queued");
    await act(async () => root.render(<Harness busy={false} messages={[]} />));
    expect(send).toHaveBeenCalledTimes(2);
    expect(voice.state).toBe("waiting");
    await act(async () => root.unmount());
    expect(fakes.close).toHaveBeenCalledOnce();
  });

  const flushAll = async () => {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
  };

  /** A chat whose thread shows each sent utterance, as the real composer does. */
  type Reflect = (text: string, index: number) => ChatMessage;
  const asServer: Reflect = (text, index) => ({
    id: `server-${index}`,
    clientMessageId: `client-message-${index}`,
    author: "merchant",
    body: text
  });

  function setup(transcript: () => Promise<string>, reflect: Reflect = asServer) {
    let editSent!: (update: (messages: ChatMessage[]) => ChatMessage[]) => void;
    let sentCount = 0;
    let activity!: (value: "speech" | "silence") => void;
    fakes.record.mockReset().mockImplementation(async () => ({
      startedAt: new Date(),
      stream: {} as MediaStream,
      cancel: vi.fn(),
      stop: vi.fn(async () => new File([recordedAudio], "note.webm", { type: "audio/webm" }))
    }));
    fakes.watch.mockReset().mockImplementation((_stream, callback) => {
      activity = callback;
      return vi.fn();
    });
    fakes.transcribe.mockReset().mockImplementation(transcript);
    fakes.close.mockReset();
    fakes.speak.mockReset().mockImplementation(() => ({
      done: Promise.resolve("finished"),
      stop: vi.fn()
    }));
    const send = vi.fn();
    const saveCall = vi.fn<(path: string, body: Record<string, unknown>) => Promise<unknown>>(
      async () => ({})
    );
    const queue = memoryQueue();
    let voice!: ReturnType<typeof useConversationVoice>;
    function Harness({
      conversationId,
      messages = [],
      busy = false,
      accountId = "account-1"
    }: {
      conversationId: string;
      messages?: ChatMessage[];
      busy?: boolean;
      accountId?: string | null;
    }) {
      const [sent, setSent] = useState<ChatMessage[]>([]);
      editSent = setSent;
      voice = useConversationVoice({
        conversationId,
        accountId,
        available: true,
        busy,
        messages: [...sent, ...messages],
        send: (text) => {
          send(text);
          const message = reflect(text, (sentCount += 1));
          setSent((list) => [...list, message]);
        },
        stopOtherPlayback: () => {},
        saveCall,
        toggleGuardMs: 0,
        callQueue: queue
      });
      return null;
    }
    const root = createRoot(document.createElement("div"));
    return {
      root,
      send,
      saveCall,
      queue,
      Harness,
      voice: () => voice,
      editSent: async (update: (messages: ChatMessage[]) => ChatMessage[]) => {
        await act(async () => editSent(update));
        await act(flushAll);
      },
      say: async () => {
        await act(async () => {
          activity("speech");
          activity("silence");
        });
        await act(flushAll);
      }
    };
  }

  const agent = (id: string, body: string): ChatMessage => ({ id, author: "grogoniclaw", body });

  it("saves one record of a call when it is hung up, naming the messages it sent", async () => {
    const t = setup(async () => "Two crates");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    const before = Date.now();
    await act(async () => t.voice().toggle());
    expect(t.voice().startedAt).toBeInstanceOf(Date);
    await t.say();
    expect(t.voice().heard).toBe("Two crates");
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.voice().enabled).toBe(false);
    expect(t.voice().startedAt).toBeNull();
    expect(t.saveCall).toHaveBeenCalledOnce();
    const [path, body] = t.saveCall.mock.calls[0]!;
    expect(path).toBe("/v1/conversations/chat-a/voice-calls");
    expect(body).toMatchObject({
      messageIds: ["client-message-1"],
      callId: expect.stringMatching(/^[\w-]{8,80}$/u)
    });
    expect(body).not.toHaveProperty("accountId");
    expect(Date.parse(String(body.startedAt))).toBeGreaterThanOrEqual(before - 1);
    expect(t.queue.read()).toBeNull();
    await act(async () => t.root.unmount());
    expect(t.saveCall).toHaveBeenCalledOnce();
  });

  it("saves nothing for a call in which nothing was said", async () => {
    const t = setup(async () => "unused");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await act(async () => t.voice().toggle());
    await act(async () => t.root.unmount());
    expect(t.saveCall).not.toHaveBeenCalled();
  });

  it("a call cut short by switching chats is saved to the chat it happened in", async () => {
    const t = setup(async () => "Restock maize");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    await act(async () => t.root.render(<t.Harness conversationId="chat-b" />));
    await act(flushAll);
    expect(t.voice().enabled).toBe(false);
    expect(t.saveCall).toHaveBeenCalledOnce();
    expect(t.saveCall.mock.calls[0]![0]).toBe("/v1/conversations/chat-a/voice-calls");
    await act(async () => t.root.unmount());
  });

  it("a spent voice allowance ends the call with its reason and still saves what was said", async () => {
    let calls = 0;
    const t = setup(async () => {
      calls += 1;
      if (calls === 1) return "First order";
      throw new DictationError("quota", "You have used today's voice allowance.");
    });
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" messages={[agent("reply-1", "Noted.")]} />)
    );
    await act(flushAll);
    expect(fakes.speak).toHaveBeenCalledWith("Noted.");
    expect(t.voice().state).toBe("listening");
    await t.say();
    expect(t.voice().state).toBe("failed");
    expect(t.voice().enabled).toBe(false);
    expect(t.voice().error).toBe("You have used today's voice allowance.");
    expect(t.saveCall).toHaveBeenCalledOnce();
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ messageIds: ["client-message-1"] });
    act(() => t.voice().dismissError());
    expect(t.voice().error).toBeNull();
    await act(async () => t.root.unmount());
  });

  it("never speaks a stand-in: the real reply after 'Working on a reply…' is what is heard", async () => {
    const t = setup(async () => "Check stock");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const pending = agent("agent-turn-pending-server-1", "Working on a reply…");
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" busy messages={[pending]} />)
    );
    await act(flushAll);
    expect(fakes.speak).not.toHaveBeenCalled();
    expect(t.voice().state).toBe("waiting");
    await act(async () =>
      t.root.render(
        <t.Harness conversationId="chat-a" messages={[agent("reply-1", "You have 4 crates.")]} />
      )
    );
    await act(flushAll);
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual(["You have 4 crates."]);
    await act(async () => t.root.unmount());
  });

  it("speaks an on-device reply as it streams, not its empty '…' start", async () => {
    const t = setup(async () => "Price of sugar");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const id = "inference-agent-1-abc";
    for (const body of [
      "…",
      "Sugar is 180 shillings. It",
      "Sugar is 180 shillings. It is in stock."
    ])
      await act(async () =>
        t.root.render(<t.Harness conversationId="chat-a" busy messages={[agent(id, body)]} />)
      );
    await act(async () =>
      t.root.render(
        <t.Harness
          conversationId="chat-a"
          messages={[agent(id, "Sugar is 180 shillings. It is in stock.")]}
        />
      )
    );
    await act(flushAll);
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual([
      "Sugar is 180 shillings.",
      "It is in stock."
    ]);
    await act(async () => t.root.unmount());
  });

  it("an on-device reply that never got past '…' is not spoken", async () => {
    const t = setup(async () => "Price of sugar");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    await act(async () =>
      t.root.render(
        <t.Harness conversationId="chat-a" messages={[agent("inference-agent-2-x", "…")]} />
      )
    );
    await act(flushAll);
    expect(fakes.speak).not.toHaveBeenCalled();
    await act(async () => t.root.unmount());
  });

  it("does not read out the chat's earlier messages when a call starts", async () => {
    const t = setup(async () => "unused");
    const history = [agent("old-1", "Yesterday's answer.")];
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={history} />));
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.voice().state).toBe("listening");
    expect(fakes.speak).not.toHaveBeenCalled();
    await act(async () => t.root.unmount());
  });

  it("speaks a reply that arrives late, while listening, unless the person is talking", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(async () => "Slow question");
      await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
      await act(async () => t.voice().toggle());
      await t.say();
      // No reply in 120 s: the call listens again.
      await act(async () => vi.advanceTimersByTimeAsync(120_000));
      await act(flushAll);
      expect(t.voice().state).toBe("listening");
      await act(async () =>
        t.root.render(
          <t.Harness conversationId="chat-a" messages={[agent("late-1", "Done at last.")]} />
        )
      );
      await act(flushAll);
      expect(fakes.speak).toHaveBeenCalledWith("Done at last.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a reply that arrives after hanging up is never spoken: the chat is back to text", async () => {
    const t = setup(async () => "How much is rice?");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    expect(t.send).toHaveBeenCalledWith("How much is rice?");
    await act(async () => t.voice().toggle());
    expect(t.voice().state).toBe("off");
    fakes.speak.mockClear();
    await act(async () =>
      t.root.render(
        <t.Harness conversationId="chat-a" messages={[agent("after-1", "Rice is 150.")]} />
      )
    );
    await act(flushAll);
    expect(fakes.speak).not.toHaveBeenCalled();
    await act(async () => t.root.unmount());
  });

  it("speaks every agent message of a turn, in order, once", async () => {
    const t = setup(async () => "Check stock");
    const finishes: Array<() => void> = [];
    fakes.speak.mockReset().mockImplementation(() => ({
      done: new Promise((resolve) => finishes.push(() => resolve("finished"))),
      stop: vi.fn()
    }));
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const card = agent("reply-card", "Stock card.");
    const answer = agent("reply-text", "You have 4 crates.");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={[card]} />));
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" messages={[card, answer]} />)
    );
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" messages={[card, answer]} />)
    );
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual(["Stock card."]);
    await act(async () => {
      finishes[0]!();
      await flushAll();
    });
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual([
      "Stock card.",
      "You have 4 crates."
    ]);
    await act(async () => {
      finishes[1]!();
      await flushAll();
    });
    expect(t.voice().state).toBe("listening");
    await act(async () => t.root.unmount());
  });

  const waitingRecord = (accountId: string, callId: string) => ({
    callId,
    conversationId: "chat-z",
    accountId,
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: new Date().toISOString(),
    messageIds: ["client-message-9"]
  });

  it("sends this account's waiting records when the app opens and when it comes back online", async () => {
    const t = setup(async () => "unused");
    t.queue.write(
      JSON.stringify([
        waitingRecord("account-1", "call-left-behind"),
        waitingRecord("account-2", "call-of-someone-else")
      ])
    );
    t.saveCall.mockRejectedValueOnce(new TypeError("offline"));
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(flushAll);
    expect(t.saveCall).toHaveBeenCalledOnce();
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ callId: "call-left-behind" });
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await flushAll();
    });
    expect(t.saveCall).toHaveBeenCalledTimes(2);
    // Another account's record stays on the device for that account, never sent under this one.
    expect(JSON.parse(t.queue.read()!).map((r: { callId: string }) => r.callId)).toEqual([
      "call-of-someone-else"
    ]);
    expect(t.saveCall.mock.calls.every(([, body]) => body.callId !== "call-of-someone-else")).toBe(
      true
    );
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" accountId="account-2" />)
    );
    await act(flushAll);
    expect(t.saveCall.mock.calls.at(-1)![1]).toMatchObject({ callId: "call-of-someone-else" });
    expect(t.queue.read()).toBeNull();
    await act(async () => t.root.unmount());
  });

  it("tries again shortly when the server cannot take a record yet", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(async () => "unused");
      t.queue.write(JSON.stringify([waitingRecord("account-1", "call-pending-1")]));
      const pendingError = Object.assign(new Error("pending"), {});
      t.saveCall.mockRejectedValueOnce(pendingError).mockResolvedValueOnce({});
      await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
      await act(flushAll);
      expect(t.saveCall).toHaveBeenCalledOnce();
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
      await act(flushAll);
      expect(t.saveCall).toHaveBeenCalledTimes(2);
      expect(t.queue.read()).toBeNull();
      await act(async () => t.root.unmount());
    } finally {
      vi.useRealTimers();
    }
  });

  it("a double tap on hang-up does not start a new call, and hanging up is never delayed", async () => {
    fakes.record.mockReset().mockImplementation(async () => ({
      startedAt: new Date(),
      stream: {} as MediaStream,
      cancel: vi.fn(),
      stop: vi.fn(async () => null)
    }));
    fakes.watch.mockReset().mockImplementation(() => vi.fn());
    let voice!: ReturnType<typeof useConversationVoice>;
    function Guarded() {
      voice = useConversationVoice({
        conversationId: "chat-a",
        accountId: "account-1",
        available: true,
        busy: false,
        messages: [],
        send: vi.fn(),
        stopOtherPlayback: () => {},
        callQueue: memoryQueue(),
        toggleGuardMs: 600
      });
      return null;
    }
    const now = vi.spyOn(Date, "now");
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Guarded />));
    now.mockReturnValue(10_000);
    await act(async () => voice.toggle());
    expect(voice.enabled).toBe(true);
    // Hang up 100 ms after starting: immediate.
    now.mockReturnValue(10_100);
    await act(async () => voice.toggle());
    expect(voice.enabled).toBe(false);
    // The second tap of a double tap does not ring again.
    now.mockReturnValue(10_300);
    await act(async () => voice.toggle());
    expect(voice.enabled).toBe(false);
    now.mockReturnValue(11_000);
    await act(async () => voice.toggle());
    expect(voice.enabled).toBe(true);
    await act(async () => root.unmount());
    now.mockRestore();
  });

  const inFlight: Reflect = (text, index) => ({
    id: `message-local-${index}`,
    author: "merchant",
    body: text,
    status: "queued"
  });

  it("speaks a reply once, though its local copy is replaced by the server's", async () => {
    const t = setup(async () => "Remind me at five");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const local = agent("agent-local-1", "Reminder scheduled.");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={[local]} />));
    await act(flushAll);
    expect(t.voice().state).toBe("listening");
    const server = {
      ...agent("2f9c-server-uuid", "Reminder scheduled."),
      clientMessageId: local.id
    };
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={[server]} />));
    await act(flushAll);
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual(["Reminder scheduled."]);
    await act(async () => t.root.unmount());
  });

  it("a send that fails keeps the call going, says so, and is left out of the record", async () => {
    let said = 0;
    const t = setup(
      async () => ((said += 1) === 1 ? "First, which fails" : "Second, which works"),
      inFlight
    );
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    expect(t.voice().state).toBe("waiting");
    // The send fails: the bubble goes and its words go back to the composer.
    await t.editSent((messages) =>
      messages.filter((message) => message.body !== "First, which fails")
    );
    expect(t.voice().enabled).toBe(true);
    expect(t.voice().error).toBe(sendFailedNotice);
    expect(t.voice().state).toBe("listening");
    await t.say();
    // The second reaches the server.
    await t.editSent((messages) =>
      messages.map((message) => ({
        ...message,
        id: `server-for-${message.id}`,
        clientMessageId: message.id
      }))
    );
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.saveCall).toHaveBeenCalledOnce();
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ messageIds: ["message-local-2"] });
    await act(async () => t.root.unmount());
  });

  it("names a message still in the outbox (it will reach the server), not one refused for good", async () => {
    const t = setup(async () => "Queued words", inFlight);
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    await t.editSent((messages) =>
      messages.map((message) => ({
        ...message,
        status: "failed",
        outboxState: "retrying",
        deviceOnlyIn: "chat-a"
      }))
    );
    expect(t.voice().error).toBeNull();
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ messageIds: ["message-local-1"] });

    const u = setup(async () => "Refused words", inFlight);
    await act(async () => u.root.render(<u.Harness conversationId="chat-a" />));
    await act(async () => u.voice().toggle());
    await u.say();
    await u.editSent((messages) =>
      messages.map((message) => ({
        ...message,
        status: "failed",
        outboxState: "rejected",
        deviceOnlyIn: "chat-a"
      }))
    );
    await act(async () => u.voice().toggle());
    await act(flushAll);
    expect(u.saveCall).not.toHaveBeenCalled();
    await act(async () => t.root.unmount());
    await act(async () => u.root.unmount());
  });

  it("a turn kept on this device by design (a marketplace search) leaves no server record", async () => {
    const t = setup(
      async () => "Find cheap sugar",
      (text, index) => ({
        id: `search-${index}`,
        author: "merchant",
        body: text,
        deviceOnlyIn: "chat-a",
        deviceOnlyAfter: ""
      })
    );
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    expect(t.voice().error).toBeNull();
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.saveCall).not.toHaveBeenCalled();
    expect(t.queue.read()).toBeNull();
    await act(async () => t.root.unmount());
  });

  it("speaks an on-device reply once when its streaming bubble is swapped for the stored message", async () => {
    const t = setup(async () => "Price of rice");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const streaming = agent("inference-agent-9-x", "Rice is 150 shillings. It");
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" busy messages={[streaming]} />)
    );
    const stored = agent("stored-reply-1", "Rice is 150 shillings. It is fresh.");
    // As the app does: the streaming bubble is removed and the stored reply appended, still busy.
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" busy messages={[stored]} />)
    );
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={[stored]} />));
    await act(flushAll);
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual([
      "Rice is 150 shillings.",
      "It is fresh."
    ]);
    await act(async () => t.root.unmount());
  });

  it("no retry timer outlives the chat: a record pending at close waits for the next start", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(async () => "Last words");
      t.saveCall.mockRejectedValue(new Error("pending"));
      await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
      await act(async () => t.voice().toggle());
      await t.say();
      await act(async () => t.root.unmount());
      await act(flushAll);
      expect(t.saveCall).toHaveBeenCalledOnce();
      for (let step = 0; step < 4; step += 1) {
        await act(async () => vi.advanceTimersByTimeAsync(30_000));
        await vi.dynamicImportSettled();
        await act(flushAll);
      }
      expect(t.saveCall).toHaveBeenCalledOnce();
      expect(t.queue.read()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a sent bubble replaced by a copy without its client id is not a failure, and the record names the id that was sent", async () => {
    const t = setup(async () => "Order rice", inFlight);
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    // The send's own response stands in briefly (server id only), then the thread read's copy.
    await t.editSent((messages) =>
      messages.map((message) => ({
        id: "srv-77",
        author: "merchant",
        body: message.body,
        status: "sent"
      }))
    );
    expect(t.voice().error).toBeNull();
    // Hung up while only that copy is showing: the record still names the id that was sent.
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ messageIds: ["message-local-1"] });
    await act(async () => t.root.unmount());
  });

  it("a buyer's device-only first turn that the app then sends is counted in the record", async () => {
    const t = setup(
      async () => "Do you have rice",
      (text, index) => ({
        id: `buyer-${index}`,
        author: "merchant",
        body: text,
        deviceOnlyIn: "chat-a",
        deviceOnlyAfter: ""
      })
    );
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    await t.editSent((messages) =>
      messages.map((message) => ({
        id: "srv-buyer-1",
        clientMessageId: message.id,
        author: "merchant",
        body: message.body
      }))
    );
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.saveCall.mock.calls[0]![1]).toMatchObject({ messageIds: ["buyer-1"] });
    await act(async () => t.root.unmount());
  });

  it("speaks the notice when a saved message could not be answered, then listens again at once", async () => {
    const t = setup(async () => "Price of oil");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    expect(t.voice().state).toBe("waiting");
    const notice = {
      ...agent("agent-turn-failed-server-1", "Saved, but I could not answer. Ask again."),
      status: "failed" as const,
      deviceOnlyIn: "chat-a",
      deviceOnlyAfter: "server-1"
    };
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" messages={[notice]} />));
    await act(flushAll);
    expect(fakes.speak).toHaveBeenCalledWith("Saved, but I could not answer. Ask again.");
    expect(t.voice().state).toBe("listening");
    await act(async () => t.root.unmount());
  });

  it("a thread still loading when the call starts is not read out", async () => {
    const t = setup(async () => "Hello");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await act(flushAll);
    expect(t.voice().state).toBe("listening");
    // The thread's history arrives after the call started, before anything was said.
    await act(async () =>
      t.root.render(
        <t.Harness
          conversationId="chat-a"
          messages={[
            {
              ...agent("history-1", "Karibu. How can I help?"),
              createdAt: new Date().toISOString()
            }
          ]}
        />
      )
    );
    await act(flushAll);
    expect(fakes.speak).not.toHaveBeenCalled();
    await act(async () => t.root.unmount());
  });

  it("after speaking, an old message that loads late is not heard, the reply is", async () => {
    const t = setup(async () => "Stock of sugar");
    await act(async () => t.root.render(<t.Harness conversationId="chat-a" />));
    await act(async () => t.voice().toggle());
    await t.say();
    const old = {
      ...agent("history-old", "Yesterday's answer."),
      createdAt: new Date(Date.now() - 10 * 60_000).toISOString()
    };
    const reply = {
      ...agent("reply-now", "You have 9 bags."),
      createdAt: new Date().toISOString()
    };
    await act(async () =>
      t.root.render(<t.Harness conversationId="chat-a" messages={[old, reply]} />)
    );
    await act(flushAll);
    expect(fakes.speak.mock.calls.map(([text]) => text)).toEqual(["You have 9 bags."]);
    await act(async () => t.root.unmount());
  });
});
