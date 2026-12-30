// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../apps/web/src/lib/api";
import type * as VoiceSpeechModule from "../apps/web/src/messaging/voice-speech";
import type { VoicePost } from "../apps/web/src/messaging/voice-speech";

const status = vi.hoisted(() => ({ answer: vi.fn() }));
vi.mock("../apps/web/src/messaging/voice-speech", async (original) => ({
  ...(await original<typeof VoiceSpeechModule>()),
  postVoice: ((...args: Parameters<VoicePost>) => status.answer(...args)) as VoicePost
}));
const { resetVoiceCallsOffered, voiceCallsOffered } =
  await import("../apps/web/src/messaging/voice-rollout");
const { VoiceCallTitle } = await import("../apps/web/src/ChatVoiceCall");
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

afterEach(() => {
  resetVoiceCallsOffered();
  status.answer.mockReset();
});

async function renderTitle(enabled = false) {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <VoiceCallTitle voice={{ enabled, toggle: vi.fn() }} available agentName="Shopkeeper" />
    )
  );
  await act(async () => {
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
  });
  return { container, root };
}

describe("voice call rollout in the app", () => {
  it("shows the call icon to an account the server offers calls", async () => {
    status.answer.mockResolvedValue({ calls: true });
    const { container, root } = await renderTitle();
    expect(container.querySelector(".voice-call-button")).not.toBeNull();
    expect(status.answer).toHaveBeenCalledWith("/v1/voice/status", {}, expect.anything());
    act(() => root.unmount());
  });

  it("hides it for an account outside the rollout, but keeps the agent's name", async () => {
    status.answer.mockResolvedValue({ calls: false });
    const { container, root } = await renderTitle();
    expect(container.querySelector(".voice-call-button")).toBeNull();
    expect(container.textContent).toContain("Shopkeeper");
    // Said, not silently missing.
    expect(container.querySelector('[role="note"]')?.textContent).toMatch(/calls are off/iu);
    act(() => root.unmount());
  });

  it("a call already running keeps its button, so it can always be ended", async () => {
    status.answer.mockResolvedValue({ calls: false });
    const { container, root } = await renderTitle(true);
    expect(container.querySelector(".voice-call-button")).not.toBeNull();
    act(() => root.unmount());
  });

  it("an older server without the route keeps offering calls; a network error is asked again", async () => {
    status.answer.mockRejectedValueOnce(new ApiRequestError(404, "Not found"));
    await expect(voiceCallsOffered()).resolves.toBe(true);
    await expect(voiceCallsOffered()).resolves.toBe(true);
    expect(status.answer).toHaveBeenCalledTimes(1); // the 404 is remembered
    resetVoiceCallsOffered();
    status.answer.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(voiceCallsOffered()).resolves.toBe(true);
    status.answer.mockResolvedValueOnce({ calls: false });
    await expect(voiceCallsOffered()).resolves.toBe(false); // asked again after the failure
  });
});
