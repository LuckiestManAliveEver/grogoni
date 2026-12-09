// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

// Hold the picker's module back so the test sees the panel before it arrives. Statically
// imported, the picker would block this file's import of NewMessageWindow instead.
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
 * land on the working picker, and a choice from it must still start the chat.
 */
const { NewMessageWindow } = await import("../apps/web/src/NewMessageWindow");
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
  it("shows a loading line, then the picker, and starts a chat with a typed number", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onChoose = vi.fn(async () => true);
    const root = createRoot(host);

    await act(async () =>
      root.render(
        <NewMessageWindow
          contacts={[]}
          recent={[]}
          onChoose={onChoose}
          onOpen={vi.fn()}
          onSms={vi.fn()}
          onClose={vi.fn()}
        />
      )
    );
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

    expect(onChoose).toHaveBeenCalledWith("+254712345678", expect.any(String));
    await act(async () => root.unmount());
  });
});
