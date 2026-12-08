// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// Hold the picker's module back so the test sees the panel before it arrives. Statically
// imported, the picker would block this file's import of ConversationListPanel instead.
const picker = vi.hoisted(() => {
  let release: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release: () => release() };
});
vi.mock("../apps/web/src/RecipientPicker", async (importOriginal) => {
  await picker.ready;
  return importOriginal();
});

/**
 * The new-message picker carries phone parsing (libphonenumber-js), so it loads when the person
 * opens it, not with the owner app (scripts/check-web-bundle-budgets.mjs). Opening it must still
 * land on the working picker, and a choice from it must still reach the inbox.
 */
const { ConversationListPanel } = await import("../apps/web/src/ConversationListPanel");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function waitFor(check: () => boolean) {
  for (let tries = 0; tries < 100 && !check(); tries += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  }
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("the new-message picker, loaded when opened", () => {
  it("shows a loading line, then the picker, and sends a typed number to the inbox", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onCreateConversation = vi.fn();
    const setIsNewConversationOpen = vi.fn();
    const props = {
      showHeading: true,
      isSessionListView: false,
      isAuthenticated: true,
      inboxSearch: "",
      setInboxSearch: vi.fn(),
      isNewConversationOpen: true,
      setIsNewConversationOpen,
      isNewSessionOpen: false,
      setIsNewSessionOpen: vi.fn(),
      newSessionTitle: "",
      setNewSessionTitle: vi.fn(),
      visibleConversations: [],
      activeConversationId: null,
      onCreateConversation,
      onCreateAgentSession: vi.fn(),
      onRequireSignIn: vi.fn(),
      onEnableNotifications: vi.fn(),
      onSelectConversation: vi.fn(),
      onInboxOpenChange: vi.fn(),
      onConversationPreference: vi.fn(),
      openSmsHandoff: vi.fn(),
      onOpenRecycleBin: vi.fn(),
      deletingConversationId: null,
      setDeletingConversationId: vi.fn(),
      onDeleteConversation: vi.fn()
    } as unknown as Parameters<typeof ConversationListPanel>[0];
    const root = createRoot(host);

    await act(async () => root.render(<ConversationListPanel {...props} />));
    const recipientPicker = () => host.querySelector('[aria-label="New message recipient"]');
    expect(recipientPicker()).toBeNull();
    expect(host.querySelector(".recipient-picker-loading")?.textContent).toBe("Opening contacts…");

    picker.release();
    await waitFor(() => recipientPicker() !== null);
    expect(recipientPicker()).not.toBeNull();
    expect(host.querySelector(".recipient-picker-loading")).toBeNull();

    const input = host.querySelector<HTMLInputElement>(".recipient-picker input");
    expect(input).not.toBeNull();
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(input, "0712 345678");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // The typed number, normalized, with its Message button.
    expect(recipientPicker()?.textContent).toContain("+254712345678");
    const choose = [...host.querySelectorAll(".recipient-picker button")].find(
      (button) => button.textContent?.trim() === "Open Grogoni chat"
    );
    expect(choose).toBeDefined();
    await act(async () => choose?.click());

    expect(onCreateConversation).toHaveBeenCalledWith("+254712345678", expect.any(String));
    await act(async () => root.unmount());
  });
});
