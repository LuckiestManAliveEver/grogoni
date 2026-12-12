// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nichukue (mockup 3, docs/commerce/live-storefront.md): listen, take over, reply, hand back.

const fetchFreshJson = vi.fn();
const putJson = vi.fn();
const deleteJson = vi.fn();
const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  putJson: (...args: unknown[]) => putJson(...args),
  deleteJson: (...args: unknown[]) => deleteJson(...args),
  postJson: (...args: unknown[]) => postJson(...args)
}));
const speakReply = vi.fn(() => ({ done: new Promise(() => {}), stop: vi.fn() }));
vi.mock("../apps/web/src/messaging/voice-speech", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  speakReply: (...args: unknown[]) => speakReply(...(args as []))
}));

let spoken: ((text: string) => void) | null = null;
const voiceToggle = vi.fn();
const voiceState = { listening: false, starting: false, transcribing: false, error: null };
vi.mock("../apps/web/src/hooks/useVoiceInput", () => ({
  useVoiceInput: (onTranscript: (text: string) => void) => {
    spoken = onTranscript;
    return { ...voiceState, canRetry: false, toggle: voiceToggle, retry: vi.fn() };
  }
}));

const { LiveStorefrontChats } = await import("../apps/web/src/LiveStorefrontChats");

const now = Date.now();
const message = (id: string, author: string, body: string, ago: number) => ({
  id,
  conversationId: "c-1",
  businessId: "shop-1",
  visitorId: "v-1",
  author,
  body,
  attachmentNames: [],
  createdAt: new Date(now - ago).toISOString()
});
const idle = {
  conversationId: "c-1",
  takenOverBy: null,
  takenOverAt: null,
  active: false,
  lapsesAt: null
};
const chat = {
  conversationId: "c-1",
  visitorId: "v-1",
  lastMessageAt: new Date(now - 5_000).toISOString(),
  takeover: idle,
  call: { active: false, startedAt: null },
  messages: [
    message("m1", "customer", "Mna unga wa ngano wa kilo mbili?", 100_000),
    message("m2", "agent", "Sawa sawa! Tuko na pakiti nane.", 5_000)
  ]
};

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe("LiveStorefrontChats", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    for (const mock of [fetchFreshJson, putJson, deleteJson, postJson]) mock.mockReset();
    speakReply.mockClear();
    voiceToggle.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows nothing while no customer is talking", async () => {
    fetchFreshJson.mockResolvedValue([]);
    await act(async () => {
      root.render(<LiveStorefrontChats businessId="shop-1" />);
      await flush();
    });
    expect(fetchFreshJson).toHaveBeenCalledWith("/businesses/shop-1/storefront/live");
    expect(host.querySelector(".soko-live")).toBeNull();
  });

  it("listens, takes over, replies as the shop and hands back", async () => {
    fetchFreshJson.mockResolvedValue([chat]);
    await act(async () => {
      root.render(<LiveStorefrontChats businessId="shop-1" />);
      await flush();
    });
    const card = host.querySelector(".soko-live")!;
    expect(card.textContent).toContain("A customer is talking with your helper");
    expect(card.textContent).toContain("Live · 01:40");
    expect(card.textContent).toContain("“Sawa sawa! Tuko na pakiti nane.”");

    const buttons = () => [
      ...card.querySelectorAll<HTMLButtonElement>(".soko-live-actions button")
    ];
    act(() => buttons()[0]!.click());
    expect(speakReply).toHaveBeenCalledWith(expect.anything(), "Sawa sawa! Tuko na pakiti nane.");
    expect(buttons()[0]!.textContent).toBe("Nyamazisha · Mute");

    const taken = {
      ...idle,
      takenOverBy: "user-1",
      takenOverAt: new Date(now).toISOString(),
      active: true,
      lapsesAt: new Date(now + 15 * 60_000).toISOString()
    };
    putJson.mockResolvedValue(taken);
    fetchFreshJson.mockResolvedValue([{ ...chat, takeover: taken }]);
    await act(async () => {
      buttons()[1]!.click();
      await flush();
    });
    expect(putJson).toHaveBeenCalledWith(
      "/businesses/shop-1/storefront/conversations/c-1/takeover",
      {}
    );
    expect(card.textContent).toContain("You are talking with the customer");

    const input = card.querySelector<HTMLInputElement>(".soko-live-reply input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "Ndiyo, leo jioni."
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    postJson.mockResolvedValue({});
    await act(async () => {
      card.querySelector<HTMLButtonElement>(".soko-live-reply button[type=submit]")!.click();
      await flush();
    });
    expect(postJson).toHaveBeenCalledWith(
      "/v1/messages",
      expect.objectContaining({
        conversationId: "c-1",
        content: { type: "text", text: "Ndiyo, leo jioni." }
      })
    );

    deleteJson.mockResolvedValue(idle);
    await act(async () => {
      buttons()[1]!.click();
      await flush();
    });
    expect(deleteJson).toHaveBeenCalledWith(
      "/businesses/shop-1/storefront/conversations/c-1/takeover"
    );
  });

  it("says when the customer is on a call, and that replies are spoken to them", async () => {
    const taken = {
      ...idle,
      takenOverBy: "u",
      takenOverAt: new Date(now).toISOString(),
      active: true,
      lapsesAt: new Date(now + 900_000).toISOString()
    };
    fetchFreshJson.mockResolvedValue([
      {
        ...chat,
        call: { active: true, startedAt: new Date(now - 65_000).toISOString() },
        takeover: taken
      }
    ]);
    await act(async () => {
      root.render(<LiveStorefrontChats businessId="shop-1" />);
      await flush();
    });
    const card = host.querySelector(".soko-live")!;
    expect(card.textContent).toContain("Live call · 01:05");
    expect(card.textContent).toContain("You are on a call with the customer");
    expect(card.textContent).toContain("Your replies are read aloud to the customer.");
  });

  it("lets the owner speak a reply instead of typing it", async () => {
    const stop = vi.fn();
    speakReply.mockImplementation(() => ({ done: new Promise(() => {}), stop }));
    const taken = {
      ...idle,
      takenOverBy: "u",
      takenOverAt: new Date(now).toISOString(),
      active: true,
      lapsesAt: new Date(now + 900_000).toISOString()
    };
    fetchFreshJson.mockResolvedValue([
      { ...chat, call: { active: true, startedAt: new Date(now).toISOString() }, takeover: taken }
    ]);
    postJson.mockResolvedValue({});
    await act(async () => {
      root.render(<LiveStorefrontChats businessId="shop-1" />);
      await flush();
    });
    const card = host.querySelector(".soko-live")!;
    // Listening reads the chat aloud; starting to speak stops that first.
    act(() => card.querySelector<HTMLButtonElement>(".soko-live-actions button")!.click());
    act(() => card.querySelector<HTMLButtonElement>(".soko-live-speak")!.click());
    expect(stop).toHaveBeenCalled();
    expect(voiceToggle).toHaveBeenCalledOnce();
    await act(async () => {
      spoken!("Ndiyo, nitakuletea saa kumi.");
      await flush();
    });
    expect(postJson).toHaveBeenCalledWith(
      "/v1/messages",
      expect.objectContaining({
        conversationId: "c-1",
        content: { type: "text", text: "Ndiyo, nitakuletea saa kumi." }
      })
    );
  });
});
