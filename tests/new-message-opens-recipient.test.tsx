// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ApiHelpers from "../apps/web/src/api-helpers";
import type { ChatMessage } from "../apps/web/src/app-shell";

vi.mock("../apps/web/src/api-helpers", async () => {
  const actual = await vi.importActual<typeof ApiHelpers>("../apps/web/src/api-helpers");
  const getJson = vi.fn();
  return {
    ...actual,
    getJson,
    fetchFreshJson: vi.fn((path: string) => getJson(path)),
    postJson: vi.fn(),
    patchJson: vi.fn(async () => ({}))
  };
});

const { fetchFreshJson, getJson, patchJson, postJson } =
  await import("../apps/web/src/api-helpers");
const { useChatInboxState } = await import("../apps/web/src/hooks/useChatInboxState");

/**
 * A new message must open the chat of the person chosen, whatever the inbox says: when the list
 * does not hold that chat yet, loadMessagingInbox opens the permanent daemon instead, and the next
 * thing typed would go there.
 */
describe("a new message opens its recipient's chat", () => {
  let host: HTMLDivElement;
  let root: Root;
  let inbox: ReturnType<typeof useChatInboxState> | null = null;
  const session = { account: { id: "account-1" }, user: { id: "user-1" } } as never;
  const agents = {
    "shop-session": { activeShopId: "shop-1", runtimeBindingId: "binding-shop" },
    "grogoni-session": { activeShopId: null, runtimeBindingId: "binding-grogoni" }
  } as const;
  const summary = (id: keyof typeof agents | string) => ({
    id,
    title: id,
    kind: "personal",
    conversationType: "DAEMON",
    hasHumanRecipient: false,
    isPermanentDaemon: false,
    helpTopic: null,
    lastMessage: null,
    unreadCount: 0,
    updatedAt: "2026-11-22T00:00:00Z",
    participant: { id: `p-${id}`, role: "account", accountId: "account-1" },
    ...(agents[id as keyof typeof agents] ?? { activeShopId: null, runtimeBindingId: null })
  });
  const daemon = { ...summary("daemon"), isPermanentDaemon: true };
  let setStatus: (message: string) => void = () => undefined;
  let started: string | null = null;
  /** The new chat is archived on this side: the list leaves it out. */
  let unlisted = false;
  const view = (id: string) => ({
    conversation: summary(id),
    participants: [{ role: "account", accountId: "account-1" }],
    messages: [],
    typing: []
  });

  function Harness() {
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [chatDraft, setChatDraft] = useState("");
    inbox = useChatInboxState({
      business: { id: "shop-1", name: "Bravo Bakery", role: "owner" } as never,
      session,
      e2eeIdentity: null,
      mode: "seller",
      setStatusMessage: (message) => setStatus(message),
      setView: () => undefined,
      applySessionContextForConversation: async () => null,
      requireMessagingSignIn: () => undefined,
      chatMessages,
      chatDraft,
      isSendInFlight: () => false,
      setChatMessages,
      setChatDraft,
      setReplyToMessageId: () => undefined,
      registerReset: () => undefined
    });
    return null;
  }

  beforeEach(async () => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false
    })) as never;
    let created = 0;
    unlisted = false;
    started = null;
    vi.mocked(getJson).mockImplementation(async (path: string) => {
      const listed = [summary("shop-session"), summary("grogoni-session"), daemon];
      // The inbox refresh reads a device copy made before the new chat existed.
      if (path === "/v1/conversations") return { conversations: listed };
      return view(String(path).split("?")[0]!.split("/").at(-1)!);
    });
    vi.mocked(fetchFreshJson).mockImplementation(async (path: string) => {
      if (path !== "/v1/conversations") return view(path.split("/").at(-1)!);
      const listed = [summary("shop-session"), summary("grogoni-session"), daemon];
      return { conversations: started && !unlisted ? [...listed, summary(started)] : listed };
    });
    vi.mocked(patchJson).mockImplementation(async (_path, body) => {
      if (body.archived === false) unlisted = false;
      return {};
    });
    vi.mocked(postJson).mockImplementation(async (path: string, body: Record<string, unknown>) => {
      if (path !== "/v1/conversations") return {};
      created += 1;
      started = `new-session-${created}`;
      return {
        ...view(`new-session-${created}`),
        conversation: { ...summary(`new-session-${created}`), ...body }
      };
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
    await act(async () => {
      await inbox!.loadMessagingInbox(null);
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.mocked(postJson).mockReset();
    vi.mocked(patchJson).mockClear();
  });

  it("opens the created chat and stays in it when a refresh reads a list without it", async () => {
    let opened: string | null = null;
    await act(async () => inbox!.selectConversation("shop-session"));
    await act(async () => {
      opened = await inbox!.createDirectConversation("0712 345678", "Amina");
    });
    expect(opened).toBe("new-session-1");
    expect(inbox!.activeConversationId).toBe("new-session-1");
    expect(vi.mocked(postJson)).toHaveBeenCalledWith(
      "/v1/conversations",
      expect.objectContaining({ recipient: "+254712345678", title: "Amina" })
    );
    await act(async () => inbox!.loadMessagingInbox("new-session-1"));
    expect(inbox!.activeConversationId).toBe("new-session-1");
    expect(inbox!.conversationInbox.map((item) => item.id)).toContain("new-session-1");
  });

  it("leaves the person in a chat they opened while the new one was being created", async () => {
    let answer: (value: unknown) => void = () => {};
    vi.mocked(postJson).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await act(async () => inbox!.selectConversation("shop-session"));
    let opened: Promise<string | null> = Promise.resolve("not started");
    await act(async () => {
      opened = inbox!.createDirectConversation("0712 345678", "Amina");
      await vi.waitFor(() => expect(postJson).toHaveBeenCalled());
    });
    await act(async () => inbox!.selectConversation("grogoni-session"));
    await act(async () => answer(view((started = "late"))));
    expect(await opened).toBeNull();
    expect(inbox!.activeConversationId).toBe("grogoni-session");
  });

  it("reports a number that is not one instead of opening anything", async () => {
    await act(async () => inbox!.selectConversation("shop-session"));
    await expect(inbox!.createDirectConversation("123", "", () => true)).rejects.toThrow(
      "valid phone number"
    );
    expect(inbox!.activeConversationId).toBe("shop-session");
  });

  it("brings an archived chat back, instead of leaving the person with the assistant", async () => {
    unlisted = true;
    await act(async () => inbox!.selectConversation("shop-session"));
    await act(async () => inbox!.createDirectConversation("0712 345678", "Amina"));
    expect(patchJson).toHaveBeenCalledWith("/v1/conversations/new-session-1", { archived: false });
    expect(inbox!.activeConversationId).toBe("new-session-1");
  });

  it("stays in the chat that was open when the new one is called off at the last moment", async () => {
    await act(async () => inbox!.selectConversation("shop-session"));
    const beforeOpen = vi.fn(() => false);
    let opened: string | null = "not started";
    await act(async () => {
      opened = await inbox!.createDirectConversation("0712 345678", "Amina", beforeOpen);
    });
    expect(beforeOpen).toHaveBeenCalledWith("new-session-1");
    expect(opened).toBeNull();
    expect(inbox!.activeConversationId).toBe("shop-session");
  });

  it("is in the new chat, with none of the old one's messages, when its thread fails to load", async () => {
    await act(async () => inbox!.selectConversation("shop-session"));
    const answer = vi.mocked(getJson).getMockImplementation()!;
    vi.mocked(getJson).mockImplementation(async (path, ...rest) => {
      if (String(path).includes("new-session")) throw new Error("timed out");
      return answer(path, ...rest);
    });
    let opened: string | null = null;
    await act(async () => {
      opened = await inbox!.createDirectConversation("0712 345678", "Amina");
    });
    expect(opened).toBe("new-session-1");
    expect(inbox!.activeConversationId).toBe("new-session-1");
  });

  it("opens a chat this device already has while the network is down, and tells any other failure", async () => {
    const status = vi.fn();
    setStatus = status;
    await act(async () => inbox!.selectConversation("shop-session"));
    const answer = vi.mocked(getJson).getMockImplementation()!;
    vi.mocked(getJson).mockImplementation(async (path, ...rest) =>
      String(path).includes("includeArchived")
        ? {
            conversations: [
              {
                ...summary("amina"),
                hasHumanRecipient: true,
                participant: { networkNodeId: "node-1" }
              }
            ]
          }
        : answer(path, ...rest)
    );
    vi.mocked(fetchFreshJson).mockRejectedValue(new Error("You are offline."));
    vi.mocked(postJson).mockRejectedValue(new Error("You are offline."));
    await act(async () => inbox!.createDirectConversation("network-node:node-1", "Amina"));
    expect(inbox!.activeConversationId).toBe("amina");
    await act(async () => inbox!.createDirectConversation("0712 345678", "Otieno"));
    expect(inbox!.activeConversationId).toBe("amina");
    expect(status).toHaveBeenCalledWith("You are offline.");
  });
});
