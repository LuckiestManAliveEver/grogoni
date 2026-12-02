// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A message sent just before the page is closed or reloaded must survive: either its outbox write
// (an IndexedDB transaction that commits after an await) or, earlier still, its preparing record.

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("outbox writes interrupted by a page leaving", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("BroadcastChannel", undefined);
    localStorage.clear();
  });

  it("copies uncommitted device-database writes to local storage, and the next load adopts them", async () => {
    const factory = new IDBFactory();
    vi.stubGlobal("indexedDB", factory);
    const storage = await import("../apps/web/src/messaging/outbox-storage");
    await storage.hydrateMessagingOutbox();
    const device = storage.messagingOutboxStorage();
    device.setItem("grogoni.messaging-outbox.committed", '{"n":1}');
    await storage.flushMessagingOutbox();
    // Written but not yet committed when the page goes away.
    device.setItem("grogoni.messaging-outbox.in-flight", '{"n":2}');
    expect(storage.rescueUnsavedOutbox()).toBe(1);
    expect(localStorage.getItem("grogoni.messaging-outbox.in-flight")).toBe('{"n":2}');
    expect(localStorage.getItem("grogoni.messaging-outbox.committed")).toBeNull();

    // Next load: a fresh module over the same database adopts the rescued value.
    await storage.flushMessagingOutbox();
    vi.resetModules();
    vi.stubGlobal("indexedDB", factory);
    const next = await import("../apps/web/src/messaging/outbox-storage");
    await next.hydrateMessagingOutbox();
    expect(next.messagingOutboxStorage().getItem("grogoni.messaging-outbox.in-flight")).toBe(
      '{"n":2}'
    );
    expect(localStorage.getItem("grogoni.messaging-outbox.in-flight")).toBeNull();
  });

  it("rescues nothing once every write has committed", async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    const storage = await import("../apps/web/src/messaging/outbox-storage");
    await storage.hydrateMessagingOutbox();
    storage.messagingOutboxStorage().setItem("grogoni.messaging-outbox.x", "1");
    await storage.flushMessagingOutbox();
    expect(storage.rescueUnsavedOutbox()).toBe(0);
  });
});

describe("preparing sends", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });

  const send = (id: string, conversationId = "chat-a") => ({
    clientMessageId: id,
    conversationId,
    text: `message ${id}`
  });

  it("are not taken by the page that is still preparing them", async () => {
    const prep = {
      ...(await import("../apps/web/src/messaging/preparing-sends")),
      ...(await import("../apps/web/src/messaging/preparing-sends-take"))
    };
    prep.notePreparingSend("acct", send("m1"));
    expect(prep.takeLeftPreparingSends("acct", "chat-a")).toEqual([]);
  });

  it("left by an earlier page are taken once, in order, only in their own conversation", async () => {
    const prep = {
      ...(await import("../apps/web/src/messaging/preparing-sends")),
      ...(await import("../apps/web/src/messaging/preparing-sends-take"))
    };
    const t = Date.now() - 60_000; // past the grace for pages that cannot be told apart
    const earlier = (id: string, conversationId: string, createdAt: number) => ({
      ...send(id, conversationId),
      pageId: "closed-page",
      createdAt
    });
    localStorage.setItem(
      "grogoni.preparing-sends.v1:acct",
      JSON.stringify([
        earlier("m2", "chat-a", t + 2),
        earlier("m1", "chat-a", t + 1),
        earlier("m3", "chat-b", t)
      ])
    );
    expect(
      prep.takeLeftPreparingSends("acct", "chat-a").map((item) => item.clientMessageId)
    ).toEqual(["m1", "m2"]);
    expect(prep.takeLeftPreparingSends("acct", "chat-a")).toEqual([]);
    expect(prep.takeLeftPreparingSends("other-account", "chat-b")).toEqual([]);
    expect(prep.takeLeftPreparingSends("acct", "chat-b").map((item) => item.text)).toEqual([
      "message m3"
    ]);
  });

  it("are dropped once settled, and after a day", async () => {
    const prep = {
      ...(await import("../apps/web/src/messaging/preparing-sends")),
      ...(await import("../apps/web/src/messaging/preparing-sends-take"))
    };
    prep.notePagePreparingSend("acct", send("m1"));
    prep.settlePagePreparingSend("m1");
    expect(localStorage.getItem("grogoni.preparing-sends.v1:acct")).toBeNull();
    localStorage.setItem(
      "grogoni.preparing-sends.v1:acct",
      JSON.stringify([
        { ...send("old"), pageId: "closed-page", createdAt: Date.now() - 2 * 86_400_000 }
      ])
    );
    expect(prep.takeLeftPreparingSends("acct", "chat-a")).toEqual([]);
    expect(localStorage.getItem("grogoni.preparing-sends.v1:acct")).toBeNull();
  });

  it("from a page that may still be open (no Web Locks) wait out the grace", async () => {
    const prep = {
      ...(await import("../apps/web/src/messaging/preparing-sends")),
      ...(await import("../apps/web/src/messaging/preparing-sends-take"))
    };
    localStorage.setItem(
      "grogoni.preparing-sends.v1:acct",
      JSON.stringify([{ ...send("m1"), pageId: "other-tab", createdAt: Date.now() - 1_000 }])
    );
    expect(prep.takeLeftPreparingSends("acct", "chat-a")).toEqual([]);
    expect(
      prep.takeLeftPreparingSends(
        "acct",
        "chat-a",
        undefined,
        Date.now() + prep.unknownPagesGraceMs
      )
    ).toHaveLength(1);
  });
});
