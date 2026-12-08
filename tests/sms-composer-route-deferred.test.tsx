// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The SMS handoff needs phone parsing, which loads on demand (phone-tools-loader.ts) so the owner
 * app does not download it up front. While it loads the person can move on, and offline it may not
 * load at all. These tests hold the load back (or fail it) to check what the composer does then.
 */
const phoneTools = vi.hoisted(() => {
  const state = {
    gate: null as Promise<void> | null,
    release: () => {},
    fail: false,
    // When set, each load waits for its own release, so a test can finish them out of order.
    perCall: null as Array<() => void> | null,
    hold() {
      state.gate = new Promise<void>((resolve) => {
        state.release = resolve;
      });
    }
  };
  return state;
});
vi.mock("../apps/web/src/phone-tools-loader", () => ({
  loadPhoneTools: async () => {
    const perCall = phoneTools.perCall;
    if (perCall) await new Promise<void>((resolve) => perCall.push(resolve));
    if (phoneTools.gate) await phoneTools.gate;
    if (phoneTools.fail) throw new TypeError("Failed to fetch dynamically imported module");
    return import("../apps/web/src/phone-tools");
  }
}));
// The idle warm-up has its own test (tests/messaging-warmup.test.ts).
vi.mock("../apps/web/src/prefetch", () => ({ scheduleMessagingWarmup: () => () => undefined }));

const { useChatComposerState } = await import("../apps/web/src/hooks/useChatComposerState");
const { SmsHandoffUnavailable } = await import("../apps/web/src/messaging/SmsHandoffUnavailable");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Composer = ReturnType<typeof useChatComposerState>;
let composer!: Composer;
let root: ReturnType<typeof createRoot>;

function Probe({ conversationId, draft }: { conversationId: string; draft: string }) {
  composer = useChatComposerState({
    activeConversationId: conversationId,
    channelEndpoints: [],
    chatDraft: draft,
    initialEmailSubject: "",
    nearbyScope: null,
    smsDefaultCountry: "KE",
    onDraftChange: vi.fn(),
    onPlatformHandoff: vi.fn(),
    onSend: vi.fn()
  });
  return null;
}

async function settle() {
  // The real phone-tools module still has to load after the gate opens.
  for (let tries = 0; tries < 20; tries += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  }
}

async function waitForRequest() {
  for (let tries = 0; tries < 100 && composer.smsHandoffRequest === null; tries += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  }
}

beforeEach(() => {
  phoneTools.gate = null;
  phoneTools.fail = false;
  phoneTools.perCall = null;
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  phoneTools.release();
  await act(async () => root.unmount());
});

describe("the SMS handoff, built once phone parsing has loaded", () => {
  it("opens with the recipient normalized and the draft", async () => {
    await act(async () => root.render(<Probe conversationId="c-1" draft="Two crates of eggs" />));

    act(() => composer.openSmsHandoff("0712 345678", "Mama Njeri"));
    await waitForRequest();

    expect(composer.smsHandoffRequest).toEqual({
      body: "Two crates of eggs",
      label: "Mama Njeri",
      recipient: "+254712345678"
    });
    expect(composer.smsHandoffFailed).toBe(false);
  });

  it("does not open over another conversation the person switched to while it loaded", async () => {
    phoneTools.hold();
    await act(async () => root.render(<Probe conversationId="c-1" draft="For Njeri" />));

    act(() => composer.openSmsHandoff("0712 345678", "Mama Njeri"));
    await act(async () => root.render(<Probe conversationId="c-2" draft="For Otieno" />));
    phoneTools.release();
    await settle();

    expect(composer.smsHandoffRequest).toBeNull();
  });

  it("opens only the newest of two requests, even when the older one loads last", async () => {
    const releases: Array<() => void> = [];
    phoneTools.perCall = releases;
    await act(async () => root.render(<Probe conversationId="c-1" draft="Eggs" />));

    act(() => composer.openSmsHandoff("0712 345678", "Mama Njeri"));
    act(() => composer.openSmsHandoff("0722 000101", "Wanjiru"));
    await settle();
    expect(releases).toHaveLength(2);
    releases[1]();
    await waitForRequest();
    releases[0]();
    await settle();

    expect(composer.smsHandoffRequest).toMatchObject({
      label: "Wanjiru",
      recipient: "+254722000101"
    });
  });

  it("says so when phone parsing cannot load, keeps the draft, and clears on dismiss", async () => {
    phoneTools.fail = true;
    await act(async () => root.render(<Probe conversationId="c-1" draft="Eggs" />));

    act(() => composer.openSmsHandoff("0712 345678", "Mama Njeri"));
    await settle();

    expect(composer.smsHandoffRequest).toBeNull();
    expect(composer.smsHandoffFailed).toBe(true);
    expect(composer.liveDraft).toBe("Eggs");

    act(() => composer.dismissSmsHandoffFailure());
    expect(composer.smsHandoffFailed).toBe(false);
  });

  it("drops the failure dialog when the conversation changes", async () => {
    phoneTools.fail = true;
    await act(async () => root.render(<Probe conversationId="c-1" draft="Eggs" />));
    act(() => composer.openSmsHandoff("0712 345678", "Mama Njeri"));
    await settle();
    expect(composer.smsHandoffFailed).toBe(true);

    await act(async () => root.render(<Probe conversationId="c-2" draft="" />));

    expect(composer.smsHandoffFailed).toBe(false);
  });
});

// "Send as SMS" also runs from the picker in the inbox drawer, so the failure is a dialog at the
// chat surface's level, where the handoff itself would have opened, not a note under the composer.
describe("the SMS handoff could not open", () => {
  it("shows a dialog that keeps focus on OK and closes from it or Escape", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onClose = vi.fn();
    const surface = createRoot(host);
    await act(async () => surface.render(<SmsHandoffUnavailable open={false} onClose={onClose} />));
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();

    await act(async () => surface.render(<SmsHandoffUnavailable open onClose={onClose} />));
    const dialog = host.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("Your message is kept");
    expect(dialog?.textContent).toContain("Try again in a moment");
    const ok = host.querySelector("button");
    expect(document.activeElement).toBe(ok);
    act(() => ok?.click());
    act(() =>
      dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    );
    expect(onClose).toHaveBeenCalledTimes(2);

    await act(async () => surface.unmount());
    host.remove();
  });

  // Online, the load fails because a newer build is being set up (a call can hold the reload), so
  // "once you are online" would be wrong there.
  it("asks to come back online only when the device is offline", async () => {
    const host = document.createElement("div");
    const surface = createRoot(host);
    const offline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => surface.render(<SmsHandoffUnavailable open onClose={vi.fn()} />));
    expect(host.textContent).toContain("Try again once you are online");
    offline.mockRestore();
    await act(async () => surface.unmount());
  });

  it("is wired to the composer's failure state in the chat surface", () => {
    const surface = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
    expect(surface).toContain(
      "<SmsHandoffUnavailable open={smsHandoffFailed} onClose={dismissSmsHandoffFailure} />"
    );
  });
});
