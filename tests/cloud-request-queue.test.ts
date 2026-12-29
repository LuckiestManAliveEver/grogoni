import { describe, expect, it } from "vitest";
import {
  createCloudRequestQueue,
  isSnapshotRequest,
  requestPriority
} from "../apps/web/src/lib/cloud-request-queue";

describe("snapshot request coordination", () => {
  it("runs one snapshot request at a time and prioritizes user mutations over waiting reads", async () => {
    const queue = createCloudRequestQueue();
    const started: string[] = [];
    let release: () => void = () => undefined;
    const first = queue(async () => {
      started.push("first read");
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    await Promise.resolve();
    const read = queue(async () => {
      started.push("background read");
    });
    const turn = queue(async () => {
      started.push("chat turn");
    }, requestPriority.action);
    const confirm = queue(async () => {
      started.push("confirm");
    }, requestPriority.action);
    expect(started).toEqual(["first read"]);
    release();
    await Promise.all([first, read, turn, confirm]);
    expect(started).toEqual(["first read", "chat turn", "confirm", "background read"]);
  });
  it("serves a screen the person opened before background reads, and after their mutations", async () => {
    const queue = createCloudRequestQueue();
    const started: string[] = [];
    let release: () => void = () => undefined;
    const first = queue(() => new Promise<void>((resolve) => (release = resolve)));
    await Promise.resolve();
    const add = (name: string, priority: 0 | 1 | 2 | 3) =>
      queue(async () => void started.push(name), priority);
    const all = [
      add("startup 1", requestPriority.background),
      add("poll", requestPriority.fresh),
      add("startup 2", requestPriority.background),
      add("shop panel", requestPriority.opened),
      add("save", requestPriority.action),
      add("second panel", requestPriority.opened)
    ];
    release();
    await Promise.all([first, ...all]);
    expect(started).toEqual([
      "save",
      "shop panel",
      "second panel",
      "poll",
      "startup 1",
      "startup 2"
    ]);
  });

  it("continues after failure and does not execute an aborted queued request", async () => {
    const queue = createCloudRequestQueue();
    let release: () => void = () => undefined;
    const first = queue(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      throw new Error("unavailable");
    });
    const failed = expect(first).rejects.toThrow("unavailable");
    await Promise.resolve();
    const controller = new AbortController();
    let ran = false;
    const cancelled = queue(
      async () => {
        ran = true;
      },
      requestPriority.background,
      controller.signal
    );
    const rejected = expect(cancelled).rejects.toThrow("cancelled");
    controller.abort(new Error("cancelled"));
    const next = queue(async () => "ready");
    release();
    await failed;
    await rejected;
    expect(await next).toBe("ready");
    expect(ran).toBe(false);
  });
  it("keeps leases, authentication, health and live previews independent of snapshot loading", () => {
    for (const path of [
      "/auth/bootstrap",
      "/health",
      "/v1/daemon/claims",
      "/v1/agent-turns/turn-1",
      "/v1/chat/images/read",
      "/v1/ai/turn-stream/123"
    ])
      expect(isSnapshotRequest(`https://grogoni.com/api${path}`)).toBe(false);
    for (const path of ["/businesses/shop/runtime/turns", "/v1/conversations", "/v1/messages"])
      expect(isSnapshotRequest(`https://grogoni.com/api${path}`)).toBe(true);
  });
});
