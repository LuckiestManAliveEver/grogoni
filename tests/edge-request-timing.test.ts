import { describe, expect, it } from "vitest";
import {
  clientRequestId,
  currentRequestTiming,
  messageAcceptedLogLine,
  recordStage,
  runWithRequestTiming,
  serverTimingHeader,
  timeStage
} from "../services/api/src/edge-request-timing";

describe("Edge request stage timing", () => {
  it("records stages per request and formats a Server-Timing header ending in total", async () => {
    const header = await runWithRequestTiming(async () => {
      recordStage("txOpen", 12.34);
      await timeStage("load", async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      // A retried attempt adds to the same stage instead of replacing it.
      recordStage("txOpen", 1);
      return serverTimingHeader(currentRequestTiming()!);
    });
    const entries = header.split(", ");
    expect(entries[0]).toBe("txOpen;dur=13.3");
    expect(entries[1]).toMatch(/^load;dur=\d+\.\d$/u);
    expect(Number(entries[1]!.split("=")[1])).toBeGreaterThanOrEqual(4);
    expect(entries.at(-1)).toMatch(/^total;dur=\d+\.\d$/u);
  });

  it("keeps concurrent requests apart", async () => {
    const [a, b] = await Promise.all([
      runWithRequestTiming(async () => {
        recordStage("load", 1);
        await new Promise((resolve) => setTimeout(resolve, 2));
        return [...currentRequestTiming()!.stages.keys()];
      }),
      runWithRequestTiming(async () => {
        recordStage("persist", 1);
        await new Promise((resolve) => setTimeout(resolve, 1));
        return [...currentRequestTiming()!.stages.keys()];
      })
    ]);
    expect(a).toEqual(["load"]);
    expect(b).toEqual(["persist"]);
  });

  it("ignores stages outside a request and rejects names that are not plain tokens", async () => {
    recordStage("load", 5);
    expect(currentRequestTiming()).toBeUndefined();
    await expect(timeStage("load", () => 7)).resolves.toBe(7);
    const keys = await runWithRequestTiming(async () => {
      recordStage("load, evil=1", 1);
      recordStage("bad name", 1);
      recordStage("nan", Number.NaN);
      return [...currentRequestTiming()!.stages.keys()];
    });
    expect(keys).toEqual([]);
  });

  it("still records a stage whose work throws", async () => {
    const keys = await runWithRequestTiming(async () => {
      await expect(timeStage("handler", () => Promise.reject(new Error("failed")))).rejects.toThrow(
        "failed"
      );
      return [...currentRequestTiming()!.stages.keys()];
    });
    expect(keys).toEqual(["handler"]);
  });
});

describe("message_accepted log line", () => {
  const body = (value: unknown) => Buffer.from(JSON.stringify(value));

  it("logs ids and the server duration of an accepted message, never its content", () => {
    const line = messageAcceptedLogLine(
      body({
        conversationId: "conversation-1",
        clientMessageId: "message-1795194322831-b1fbe357",
        content: { type: "text", text: "secret price list" },
        agent: { businessId: "business-1", message: "secret price list" }
      }),
      200,
      312.6
    );
    expect(JSON.parse(line!)).toEqual({
      event: "message_accepted",
      clientMessageId: "message-1795194322831-b1fbe357",
      conversationId: "conversation-1",
      agentTurn: true,
      serverMs: 313
    });
    expect(line).not.toContain("secret");
    expect(line).not.toContain("business-1");
  });

  it("logs nothing for a refused send, a body without an id, or an unsafe id", () => {
    expect(messageAcceptedLogLine(body({ clientMessageId: "m-00000001" }), 400, 5)).toBeNull();
    expect(messageAcceptedLogLine(body({ conversationId: "c" }), 200, 5)).toBeNull();
    expect(messageAcceptedLogLine(body({ clientMessageId: 'x"}\n{"event' }), 200, 5)).toBeNull();
    expect(messageAcceptedLogLine(Buffer.from("not json"), 200, 5)).toBeNull();
    expect(messageAcceptedLogLine(undefined, 200, 5)).toBeNull();
  });
});

describe("client request id", () => {
  it("keeps a plain bounded token and drops anything else", () => {
    expect(clientRequestId("0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11")).toBe(
      "0b9f0e8e-5c1b-4a4e-9f0f-0f5b8f7f2a11"
    );
    expect(clientRequestId("short")).toBeNull();
    expect(clientRequestId("a b c d e f g h")).toBeNull();
    expect(clientRequestId("x".repeat(129))).toBeNull();
    expect(clientRequestId(null)).toBeNull();
    expect(clientRequestId(undefined)).toBeNull();
  });
});
