// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A storefront customer's hands-free call (docs/commerce/live-storefront.md).

const postJson = vi.fn(async () => ({}));
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  postJson: (...args: unknown[]) => postJson(...(args as []))
}));
vi.mock("../apps/web/src/messaging/voice-note", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  browserVoiceNoteEnvironment: () => ({})
}));
vi.mock("../apps/web/src/messaging/voice-speech", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  serverTranscriptionAvailable: () => true,
  createSpeechSession: () => ({ speak: vi.fn(), close: vi.fn() })
}));
type Deps = {
  send: (text: string) => boolean;
  transcribe: (file: File, signal: AbortSignal, turnId?: string) => Promise<string>;
  changed: (state: string, reason?: string) => void;
};
let deps: Deps | null = null;
const engine = { start: vi.fn(), stop: vi.fn(), final: vi.fn(), bargeIn: vi.fn() };
const transcribeForCall = vi.fn(async () => "sawa");
vi.mock("../apps/web/src/messaging/conversation-voice", () => ({
  createCallVoice: (given: Deps) => {
    deps = given;
    return engine;
  },
  transcribeForCall: (...args: unknown[]) => transcribeForCall(...(args as []))
}));

const { useStorefrontCall } = await import("../apps/web/src/hooks/useStorefrontCall");
const { StorefrontCallBar } = await import("../apps/web/src/StorefrontCallBar");

type Message = { id: string; author: "customer" | "agent" | "shop"; body: string };
const sent: string[] = [];
let setThread: (update: (current: Message[]) => Message[]) => void = () => {};
const post = vi.fn();

function Page() {
  const [messages, setMessages] = useState<Message[]>([
    { id: "old", author: "agent", body: "Karibu!" }
  ]);
  setThread = setMessages;
  const call = useStorefrontCall({
    agentId: "duka",
    capabilityToken: "cap-1",
    post,
    environment: {} as never,
    messages,
    busy: false,
    send: (text) => sent.push(text),
    names: ["Duka"]
  });
  return <StorefrontCallBar call={call} shopName="Duka" />;
}

async function flush() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe("storefront call", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    postJson.mockClear();
    for (const fn of Object.values(engine)) fn.mockClear();
    sent.length = 0;
    deps = null;
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("calls through the shared engine, sends turns, speaks new replies, and tells the server", async () => {
    await act(async () => {
      root.render(<Page />);
      await flush();
    });
    const start = host.querySelector<HTMLButtonElement>(".storefront-call-start")!;
    expect(start.textContent).toBe("Piga simu · Talk to Duka");
    await act(async () => {
      start.click();
      await flush();
    });
    expect(engine.start).toHaveBeenCalledOnce();
    expect(postJson).toHaveBeenCalledWith("/public/storefronts/duka/call", {
      capabilityToken: "cap-1",
      state: "start"
    });

    // Transcribed on the guest's storefront voice route, not the signed-in one.
    await deps!.transcribe(new File(["x"], "a.webm"), new AbortController().signal, "t1");
    expect(transcribeForCall).toHaveBeenCalledWith(
      expect.any(File),
      expect.any(AbortSignal),
      "t1",
      post
    );
    expect(deps!.send("Mna sukari?")).toBe(true);
    expect(sent).toEqual(["Mna sukari?"]);

    act(() => deps!.changed("listening"));
    expect(host.querySelector(".storefront-call.is-active")?.textContent).toContain(
      "Speak, we're listening"
    );

    // What was on the page before the call is not read out; new replies are, the shop's too.
    act(() =>
      setThread((current) => [
        ...current,
        { id: "c1", author: "customer", body: "Mna sukari?" },
        { id: "a1", author: "agent", body: "Ndiyo, kilo mbili ni 300." },
        { id: "s1", author: "shop", body: "Nitakuletea jioni." }
      ])
    );
    expect(engine.final.mock.calls.map((call) => call[0])).toEqual([
      "Ndiyo, kilo mbili ni 300.",
      "Nitakuletea jioni."
    ]);

    await act(async () => {
      host.querySelector<HTMLButtonElement>(".storefront-call-end")!.click();
      await flush();
    });
    expect(engine.stop).toHaveBeenCalledOnce();
    expect(postJson).toHaveBeenLastCalledWith("/public/storefronts/duka/call", {
      capabilityToken: "cap-1",
      state: "end"
    });
    expect(host.querySelector(".storefront-call-start")).not.toBeNull();
  });
});
