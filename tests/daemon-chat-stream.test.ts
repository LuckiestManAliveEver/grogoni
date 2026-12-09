// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { submitChatDaemonTask } from "../apps/web/src/daemon-chat";
import { readEventStream } from "../apps/web/src/lib/api";

/** A server-sent-event answer whose chunks arrive `gapMs` apart (splitting frames anywhere). */
function streamedAnswer(chunks: string[], gapMs = 0): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const chunk of chunks) {
          if (gapMs) await new Promise((resolve) => setTimeout(resolve, gapMs));
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      }
    }),
    { status: 201, headers: { "content-type": "text/event-stream" } }
  );
}

const task = { id: "task-1", status: "completed", runAt: new Date().toISOString() };
const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;

describe("streamed answers", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hands each frame over as it arrives and resolves to the result frame's body", async () => {
    const events: unknown[] = [];
    const body = frame({ type: "text", text: "Sawa. " }) + frame({ type: "reset" });
    const result = await readEventStream(
      streamedAnswer([
        ": connected\n\n",
        body.slice(0, 7),
        body.slice(7),
        ": heartbeat\n\n",
        frame({ type: "result", body: { task } })
      ]),
      (event) => events.push(event)
    );
    expect(events).toEqual([{ type: "text", text: "Sawa. " }, { type: "reset" }]);
    expect(result).toEqual({ task });
  });

  it("fails like a lost answer when the stream ends or goes quiet without a result", async () => {
    await expect(
      readEventStream(streamedAnswer([frame({ type: "text", text: "Sa" })]), () => {})
    ).rejects.toThrow("ended before it was complete");
    await expect(
      readEventStream(streamedAnswer([frame({ type: "text", text: "Sa" }), "x"], 50), () => {}, 10)
    ).rejects.toThrow("stopped arriving");
  });

  it("streams a voice-call reply's text to the call and records the finished task", async () => {
    const requests: Array<{ accept: string | null; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        requests.push({
          accept: new Headers(init?.headers).get("accept"),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>
        });
        return streamedAnswer([
          frame({ type: "text", text: "Sawa. " }),
          frame({ type: "text", text: "Nimeongeza sukari." }),
          frame({ type: "result", body: { task } })
        ]);
      })
    );
    const heard: string[] = [];
    const returned = await submitChatDaemonTask({
      accountId: "account-1",
      scope: "assistant",
      conversationId: "11111111-1111-4111-8111-111111111111",
      clientMessageId: "voice-1",
      message: "Ongeza sukari",
      history: [],
      runNow: true,
      onReplyText: (text) => heard.push(text)
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.accept).toContain("text/event-stream");
    expect(requests[0]!.body).toMatchObject({ key: "chat:voice-1", runNow: true });
    expect(heard).toEqual(["Sawa. ", "Sawa. Nimeongeza sukari."]);
    expect(returned).toEqual(task);
    expect(localStorage.getItem("grogoni.daemon-chat.v1:account-1")).toContain("task-1");
  });

  it("asks for no stream for a typed message", async () => {
    const accepts: Array<string | null> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        accepts.push(new Headers(init?.headers).get("accept"));
        return Response.json({ task: { ...task, status: "queued" } }, { status: 201 });
      })
    );
    await submitChatDaemonTask({
      accountId: "account-1",
      scope: "assistant",
      conversationId: "11111111-1111-4111-8111-111111111111",
      clientMessageId: "typed-1",
      message: "Ongeza sukari",
      history: []
    });
    expect(accepts).toEqual([null]);
  });
});
