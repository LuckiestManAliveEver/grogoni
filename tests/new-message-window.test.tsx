// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NewMessageWindow } from "../apps/web/src/NewMessageWindow";
import { useNewMessage } from "../apps/web/src/hooks/useNewMessage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A new message is started in the chat window, and its recipient is chosen there. */
describe("the new message window", () => {
  let host: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn();

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    onClose.mockClear();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const picker = () => host.querySelector(".recipient-picker");
  async function mount(onChoose: (recipient: string, name: string) => Promise<boolean>) {
    await act(async () =>
      root.render(
        <NewMessageWindow
          contacts={[{ name: "Amina", phone: "+254712345678", email: null, nodeId: null }]}
          recent={[]}
          onChoose={onChoose}
          onOpen={vi.fn()}
          onSms={vi.fn()}
          onClose={onClose}
        />
      )
    );
    for (let tries = 0; tries < 100 && picker() === null; tries += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  }
  const pick = () =>
    act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Phone: +254712345678")!
        .click()
    );

  it("stays, and takes no second choice, until the chosen chat is open", async () => {
    let opened: (value: boolean) => void = () => {};
    const onChoose = vi.fn(() => new Promise<boolean>((resolve) => (opened = resolve)));
    await mount(onChoose);
    await pick();
    expect(host.querySelector("[role=status]")?.textContent).toContain(
      "Opening a chat with Amina…"
    );
    expect(picker()?.hasAttribute("inert")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await pick();
    expect(onChoose).toHaveBeenCalledTimes(1);
    await act(async () => opened(true));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the window and says why when the chat cannot be opened", async () => {
    const onChoose = vi.fn(async () => {
      throw new Error("No such number.");
    });
    await mount(onChoose);
    await pick();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("No such number.");
    expect(picker()?.hasAttribute("inert")).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    await pick();
    expect(onChoose).toHaveBeenCalledTimes(2);
  });

  it("closes on Escape", async () => {
    await mount(async () => true);
    await act(async () =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("can be cancelled while the chat is opening", async () => {
    await mount(() => new Promise<boolean>(() => {}));
    await pick();
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".new-message-heading button")!.click()
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("useNewMessage", () => {
  let root: Root;
  let message: ReturnType<typeof useNewMessage>;
  const clearComposer = vi.fn();
  const onCreateConversation = vi.fn();
  function Probe(props: { active: string | null; taps?: number; canShow?: boolean }) {
    message = useNewMessage({
      canShow: props.canShow ?? true,
      activeConversationId: props.active,
      todayTaps: props.taps ?? 0,
      onCreateConversation,
      onSelectConversation: vi.fn(),
      clearComposer
    });
    return null;
  }
  const render = (props: Parameters<typeof Probe>[0]) =>
    act(async () => root.render(<Probe {...props} />));
  beforeEach(async () => {
    clearComposer.mockClear();
    onCreateConversation.mockReset();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => act(async () => root.unmount()));

  it("ends on another chat, on Today and on sign-out, but not as the first chat arrives", async () => {
    await render({ active: null });
    await act(async () => message.start());
    await render({ active: "assistant" });
    expect(message.open).toBe(true);
    await render({ active: "other" });
    expect(message.open).toBe(false);
    await act(async () => message.start());
    await render({ active: "other", taps: 1 });
    expect(message.open).toBe(false);
    await act(async () => message.start());
    await render({ active: "other", taps: 1, canShow: false });
    await render({ active: "other", taps: 1 });
    expect(message.open).toBe(false);
  });

  it("empties the composer as the chat changes, so nothing written to one person reaches another", async () => {
    let carryOn: (open: boolean) => void = () => {};
    onCreateConversation.mockImplementation(async (_to, _name, beforeOpen) => {
      if (!beforeOpen("new")) return null;
      await new Promise((resolve) => (carryOn = resolve as never));
      return "new";
    });
    await render({ active: "old" });
    await act(async () => message.start());
    let result: Promise<boolean> = Promise.resolve(false);
    await act(async () => void (result = message.choose("+254712345678", "Amina")));
    expect(clearComposer).toHaveBeenCalledTimes(1);
    // The chat changed, but it is still loading: the window stays until it is ready.
    await render({ active: "new" });
    expect(message.open).toBe(true);
    await act(async () => carryOn(true));
    expect(await result).toBe(true);
  });

  it("calls off a chat still opening once cancelled, and keeps the draft", async () => {
    let answer: () => void = () => {};
    onCreateConversation.mockImplementation(async (_to, _name, beforeOpen) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return beforeOpen("new") ? "new" : null;
    });
    await render({ active: "old" });
    await act(async () => message.start());
    let result: Promise<boolean> = Promise.resolve(true);
    await act(async () => void (result = message.choose("+254712345678", "Amina")));
    await act(async () => message.close());
    await act(async () => answer());
    expect(await result).toBe(false);
    expect(clearComposer).not.toHaveBeenCalled();
  });

  it("keeps the draft when the person chosen is the one already open", async () => {
    onCreateConversation.mockImplementation(async (_to, _name, beforeOpen) =>
      beforeOpen("old") ? "old" : null
    );
    await render({ active: "old" });
    await act(async () => message.start());
    await act(async () => void (await message.choose("+254712345678", "Amina")));
    expect(clearComposer).not.toHaveBeenCalled();
  });
});
