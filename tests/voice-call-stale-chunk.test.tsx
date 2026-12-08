// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as LazyModuleRecovery from "../apps/web/src/lazy-module-recovery";
import type { LazyModuleRecoveryEnvironment } from "../apps/web/src/lazy-module-recovery";
import type * as VoiceSpeech from "../apps/web/src/messaging/voice-speech";

/**
 * Deployment recovery waits for a voice call before reloading. When the stale chunk is the call's
 * own module, the call can never start, so that wait must end with it: the call fails, releases
 * its hold, and the recovery reload runs. A hold that outlived the failed call would leave the
 * person stuck on a build that cannot place calls.
 */

vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeech>()),
  browserSpeechEnvironment: () => ({}),
  createSpeechSession: () => ({ speak: vi.fn(), close: vi.fn() })
}));
/** Fails one chunk's request (`stale`) when the test says the 404 has come back. */
const chunk = vi.hoisted(() => {
  const state = { stale: "", fail: () => {}, answered: Promise.resolve() };
  return {
    state,
    arm(moduleKey: string) {
      state.stale = moduleKey;
      state.answered = new Promise<void>((resolve) => {
        state.fail = resolve;
      });
    },
    fail: () => state.fail()
  };
});

/** A fresh page: its own module instances, as after a real load (no recovery under way yet). */
async function loadPage() {
  vi.resetModules();
  // The real recovery loader, with one chunk gone as after a deployment.
  vi.doMock("../apps/web/src/lazy-module-recovery", async () => {
    const actual = await vi.importActual<typeof LazyModuleRecovery>(
      "../apps/web/src/lazy-module-recovery"
    );
    return {
      ...actual,
      loadLazyModuleWithRecovery: <T,>(
        moduleKey: string,
        load: () => Promise<T>,
        environment?: LazyModuleRecoveryEnvironment
      ) =>
        actual.loadLazyModuleWithRecovery(
          moduleKey,
          moduleKey === chunk.state.stale
            ? async () => {
                // A real 404 takes a network round trip; the call is "opening" by then.
                await chunk.state.answered;
                throw new TypeError(
                  `Failed to fetch dynamically imported module: /assets/${moduleKey}-old.js`
                );
              }
            : load,
          environment
        )
    };
  });
  const { useConversationVoice } = await import("../apps/web/src/hooks/useConversationVoice");
  const { registerPreReloadFlush } = await import("../apps/web/src/lazy-module-recovery");
  const { isReloadHeld, onReloadHoldChange } = await import("../apps/web/src/reload-guard");
  return { useConversationVoice, registerPreReloadFlush, isReloadHeld, onReloadHoldChange };
}
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("a voice call whose own module is stale", () => {
  // conversation-voice: the call's engine. voice-call: the call screen with Mute, Finish and the
  // Confirm tap. Either being stale must fail the call, never run a call with no controls.
  it.each(["conversation-voice", "voice-call"])(
    "%s: fails the call, releases its hold, and lets the recovery reload run",
    async (moduleKey) => {
      chunk.arm(moduleKey);
      const { useConversationVoice, registerPreReloadFlush, isReloadHeld, onReloadHoldChange } =
        await loadPage();
      vi.spyOn(console, "info").mockImplementation(() => undefined);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      // The flush hooks run at the moment the reload guard reloads, so they show when it did.
      const reloads: boolean[] = [];
      const unregister = registerPreReloadFlush(() => reloads.push(isReloadHeld()));
      const holdChanges: boolean[] = [];
      const unsubscribe = onReloadHoldChange((held) => holdChanges.push(held));
      let voice!: ReturnType<typeof useConversationVoice>;
      function Harness() {
        voice = useConversationVoice({
          conversationId: "one",
          accountId: "account-1",
          available: true,
          busy: false,
          messages: [],
          send: vi.fn(),
          stopOtherPlayback: () => {},
          toggleGuardMs: 0,
          callQueue: { read: () => null, write: () => {} }
        });
        return null;
      }
      const root = createRoot(document.createElement("div"));
      try {
        await act(async () => root.render(<Harness />));
        // Two act scopes, so "opening" commits (and holds reloads) before the chunk fails, as in a
        // browser where the failing request takes a round trip.
        let toggling!: Promise<void>;
        await act(async () => {
          toggling = voice.toggle();
        });
        expect(voice.state).toBe("opening");
        expect(isReloadHeld()).toBe(true);
        await act(async () => {
          chunk.fail();
          await toggling;
        });

        expect(voice.state).toBe("failed");
        expect(isReloadHeld()).toBe(false);
        // Exactly one recovery reload ran, and never while the call still held reloads.
        expect(reloads).toEqual([false]);
        // The call held reloads while opening, so the reload really waited for the failure.
        expect(holdChanges).toEqual([true, false]);
      } finally {
        unsubscribe();
        unregister();
        await act(async () => root.unmount());
      }
    }
  );
});
