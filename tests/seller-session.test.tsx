// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// The seller canvas's shop session (docs/frontend/frontend.md, "Seller canvas", PR 7): the
// hands-free call in My Assistant, for as long as the owner chooses.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const postJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", () => ({
  postJson: (...args: unknown[]) => postJson(...args),
  fetchFreshJson: vi.fn(),
  getJson: vi.fn(),
  putJson: vi.fn()
}));

const { SellerSessionCard, useSellerSession, sessionLengths } =
  await import("../apps/web/src/seller-session");
const { sellerCanvasNavigation } = await import("../apps/web/src/seller-menu-turn");
const { detectNavigation } = await import("../apps/web/src/messaging/voice-navigation");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  postJson.mockReset();
  vi.useRealTimers();
});

function mount(element: React.ReactElement) {
  if (root === null) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(element));
  return host!;
}

type Session = ReturnType<typeof useSellerSession>;

function Harness(props: {
  voice: { enabled: boolean; toggle: () => void };
  now: () => number;
  onSession: (session: Session) => void;
}) {
  const session = useSellerSession(props.voice, props.now);
  props.onSession(session);
  return <SellerSessionCard session={session} available />;
}

describe("a shop session", () => {
  it("offers four lengths, starts the call, and shows when it ends", () => {
    let now = new Date(2026, 11, 16, 6, 0).getTime();
    const voice = { enabled: false, toggle: vi.fn() };
    let session: Session | null = null;
    const page = mount(
      <Harness voice={voice} now={() => now} onSession={(value) => (session = value)} />
    );
    expect(sessionLengths.map((item) => item.id)).toEqual(["open", "shift", "day", "hour"]);
    expect([...page.querySelectorAll("label")].map((label) => label.textContent)).toEqual([
      "Until I say “funga”",
      "An 8-hour shift",
      "24 hours",
      "1 hour"
    ]);
    act(() => page.querySelector<HTMLInputElement>('input[value="shift"]')!.click());
    act(() => page.querySelector<HTMLButtonElement>("button")!.click());
    expect(voice.toggle).toHaveBeenCalledTimes(1);
    expect(session!.endsAt).toBe(now + 8 * 60 * 60 * 1000);

    // The call connects: the card shows the running session.
    voice.enabled = true;
    mount(
      <Harness voice={{ ...voice }} now={() => now} onSession={(value) => (session = value)} />
    );
    expect(page.textContent).toContain("Session running");
    expect(page.textContent).toContain("Ends at 14:00");
    now += 1000;
  });

  it("ends the call by itself when the time is up", () => {
    vi.useFakeTimers();
    let now = 1_000_000;
    const voice = { enabled: false, toggle: vi.fn() };
    let session: Session | null = null;
    mount(<Harness voice={voice} now={() => now} onSession={(value) => (session = value)} />);
    act(() => session!.start("hour"));
    expect(voice.toggle).toHaveBeenCalledTimes(1);
    const running = { enabled: true, toggle: vi.fn() };
    mount(<Harness voice={running} now={() => now} onSession={(value) => (session = value)} />);
    now += 60 * 60 * 1000;
    act(() => vi.advanceTimersByTime(30_000));
    expect(running.toggle).toHaveBeenCalledTimes(1);
    expect(session!.endsAt).toBeNull();
  });

  it("ends when the call ends another way, and End hangs up", () => {
    const voice = { enabled: false, toggle: vi.fn() };
    let session: Session | null = null;
    mount(<Harness voice={voice} now={() => 0} onSession={(value) => (session = value)} />);
    act(() => session!.start("open"));
    expect(session!.endsAt).toBeNull();
    const running = { enabled: true, toggle: vi.fn() };
    const page = mount(
      <Harness voice={running} now={() => 0} onSession={(value) => (session = value)} />
    );
    expect(page.textContent).toContain("Until you say “funga”");
    act(() => page.querySelector<HTMLButtonElement>("button")!.click());
    expect(running.toggle).toHaveBeenCalledTimes(1);
    // Said "funga": the call ended without the card.
    mount(<Harness voice={voice} now={() => 0} onSession={(value) => (session = value)} />);
    expect(session!.running).toBe(false);
  });

  it("cannot start while a message is being written", () => {
    const voice = { enabled: false, toggle: vi.fn() };
    const page = mount(
      <SellerSessionCard
        session={{ endsAt: null, running: false, start: vi.fn(), end: vi.fn() }}
        available={false}
      />
    );
    expect(page.querySelector("button")!.disabled).toBe(true);
    expect(page.textContent).toContain("Clear your message");
    expect(voice.toggle).not.toHaveBeenCalled();
  });
});

describe("asking for a session", () => {
  const home = { conversationId: "home-1", shopId: "shop-a" };

  it("is offered in My Assistant only, and answered with a card", async () => {
    postJson.mockResolvedValue({});
    const go = vi.fn();
    const navigation = sellerCanvasNavigation({ available: ["settings"], go }, home, vi.fn());
    expect(navigation.available).toContain("session");
    expect(
      sellerCanvasNavigation({ available: ["settings"], go }, null, vi.fn()).available
    ).not.toContain("session");
    const available = new Set(navigation.available);
    for (const phrase of [
      "fungua kikao",
      "anza kikao",
      "start the session",
      "open my shop session"
    ])
      expect(detectNavigation(phrase, available)?.destination, phrase).toBe("session");
    navigation.go("session");
    await act(async () => {});
    expect(postJson.mock.calls[0]?.[1].content).toEqual({
      type: "seller-menu",
      shopId: "shop-a",
      menu: "session"
    });
    expect(go).not.toHaveBeenCalled();
  });

  it("does not fall back to a screen when the card cannot be posted", async () => {
    postJson.mockRejectedValue(new Error("offline"));
    const go = vi.fn();
    sellerCanvasNavigation({ available: [], go }, home, vi.fn()).go("session");
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();
  });

  it("is wired beside the call in the thread", () => {
    const thread = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(thread).toContain("const sellerSession = useSellerSession(conversationVoice);");
    expect(thread).toMatch(/<SellerSessionCard\s+session=\{sellerSession\}/u);
  });
});
