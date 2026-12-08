import { describe, expect, it } from "vitest";
import { navigationSessionForChat } from "../apps/web/src/owner-navigation-session";

const saved = {
  activeConversationId: "chat-a",
  runtimeSessionId: "runtime-a",
  chatDraft: "half typed",
  chatMessages: []
};

describe("navigationSessionForChat", () => {
  it("keeps the saved thread for the chat it was saved in, or a URL that names none", () => {
    expect(navigationSessionForChat(saved, "chat-a")).toBe(saved);
    expect(navigationSessionForChat(saved, undefined)).toBe(saved);
  });

  it("does not carry one chat's messages and draft into another", () => {
    expect(navigationSessionForChat(saved, "chat-b")).toBeNull();
    expect(navigationSessionForChat({ ...saved, activeConversationId: null }, "chat-b")).toBeNull();
  });
});
