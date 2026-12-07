// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("../apps/web/src/lib/api", () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args)
}));

import {
  storefrontReplyPollMs,
  useStorefrontConversation
} from "../apps/web/src/hooks/useStorefrontConversation";
import type { StorefrontChatMessage } from "../apps/web/src/grogoni-application-shared";

let shown: StorefrontChatMessage[] = [];
let addLocal: (message: StorefrontChatMessage) => void = () => {};

function Page() {
  const [messages, setMessages] = useState<StorefrontChatMessage[]>([]);
  useStorefrontConversation({ agentId: "grogoni.shop", capabilityToken: "token", setMessages });
  shown = messages;
  addLocal = (message) => setMessages((current) => [...current, message]);
  return null;
}

const message = (id: string, author: string, body: string, second: number) => ({
  id,
  conversationId: "c",
  businessId: "b",
  visitorId: "v",
  author,
  body,
  attachmentNames: [],
  createdAt: `2026-12-07T10:00:${String(second).padStart(2, "0")}.000Z`
});

describe("useStorefrontConversation", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    apiFetch.mockReset();
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it("restores the conversation, then adds only the shop's new replies, once each", async () => {
    apiFetch
      .mockResolvedValueOnce({
        messages: [
          message("m1", "customer", "Do you deliver?", 1),
          message("m2", "shop", "Yes, within Westlands.", 2)
        ]
      })
      .mockResolvedValueOnce({
        messages: [
          message("m3", "customer", "Great, add rice", 3),
          message("m4", "agent", "Rice is in your order.", 4),
          message("m5", "shop", "Packed and ready.", 5)
        ]
      })
      .mockResolvedValue({ messages: [message("m5", "shop", "Packed and ready.", 5)] });

    await act(async () => {
      root = createRoot(host);
      root.render(<Page />);
    });
    expect(shown.map((m) => m.body)).toEqual(["Do you deliver?", "Yes, within Westlands."]);
    expect(apiFetch).toHaveBeenLastCalledWith("/public/storefronts/grogoni.shop/conversation", {
      headers: { "x-grogoni-storefront-capability": "token" }
    });

    // The page already shows what the guest typed and what the assistant answered.
    act(() => addLocal({ id: "m3", author: "customer", body: "Great, add rice" }));
    act(() => addLocal({ id: "local-agent", author: "agent", body: "Rice is in your order." }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(storefrontReplyPollMs);
    });
    expect(apiFetch).toHaveBeenLastCalledWith(
      "/public/storefronts/grogoni.shop/conversation?after=2026-12-07T10%3A00%3A02.000Z",
      { headers: { "x-grogoni-storefront-capability": "token" } }
    );
    expect(shown.map((m) => `${m.author}: ${m.body}`)).toEqual([
      "customer: Do you deliver?",
      "shop: Yes, within Westlands.",
      "customer: Great, add rice",
      "agent: Rice is in your order.",
      "shop: Packed and ready."
    ]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(storefrontReplyPollMs);
    });
    expect(shown.filter((m) => m.body === "Packed and ready.")).toHaveLength(1);
  });

  it("does not check while the page is hidden", async () => {
    apiFetch.mockResolvedValue({ messages: [] });
    await act(async () => {
      root = createRoot(host);
      root.render(<Page />);
    });
    const calls = apiFetch.mock.calls.length;
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(storefrontReplyPollMs * 3);
    });
    expect(apiFetch.mock.calls.length).toBe(calls);
    visibility.mockRestore();
  });
});
