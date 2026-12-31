// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The shop room (docs/frontend/soko-design-system.md, "Shop room"): a personal group chat built
// with the existing create-chat and add-participant routes, so the server decides who may join.

const { createShopRoom } = await import("../apps/web/src/shop-room");
const { ShopRoomSetup } = await import("../apps/web/src/ShopRoomSetup");
const { merchantCopy } = await import("../apps/web/src/merchant-copy");

describe("createShopRoom", () => {
  it("creates a personal chat, then adds each member in order and the helpers last", async () => {
    const calls: [string, unknown][] = [];
    const post = vi.fn(async (path: string, body: Record<string, unknown>) => {
      calls.push([path, body]);
      if (body.recipient === "+254700000000")
        throw Object.assign(new Error("No Grogoni account matches."), {
          code: "recipient_not_found"
        });
      return { conversation: { id: "room-1" } };
    });
    const result = await createShopRoom(
      {
        title: "Chumba cha duka",
        members: [
          { name: "Otieno", recipient: "+254711000000" },
          { name: "Unknown", recipient: "+254700000000" },
          { name: "Kariuki", recipient: "network-node:n7" }
        ],
        withHelpers: true
      },
      post as never
    );
    expect(calls).toEqual([
      ["/v1/conversations", { kind: "personal", activeShopId: null, title: "Chumba cha duka" }],
      ["/v1/conversations/room-1/participants", { recipient: "+254711000000" }],
      ["/v1/conversations/room-1/participants", { recipient: "+254700000000" }],
      ["/v1/conversations/room-1/participants", { recipient: "network-node:n7" }],
      ["/v1/conversations/room-1/participants", { agent: true }]
    ]);
    expect(result).toEqual({
      conversationId: "room-1",
      added: ["Otieno", "Kariuki"],
      notAdded: [
        { name: "Unknown", code: "recipient_not_found", reason: "No Grogoni account matches." }
      ],
      helpersAdded: true
    });
  });
});

describe("shop room setup", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function setInput(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  it("sends the picked contacts, a typed number and the helpers, then opens the room", async () => {
    const create = vi.fn(async () => ({
      conversationId: "room-9",
      added: ["Otieno", "0722 000 000"],
      notAdded: [{ name: "Juma", code: "recipient_not_found", reason: "No Grogoni account." }],
      helpersAdded: true
    }));
    const onOpenRoom = vi.fn();
    act(() =>
      root.render(
        <ShopRoomSetup
          candidates={[
            { name: "Otieno", recipient: "+254711000000" },
            { name: "Achieng", recipient: "+254722000001" }
          ]}
          copy={merchantCopy("sw")}
          language="sw"
          onBack={vi.fn()}
          onOpenRoom={onOpenRoom}
          create={create}
        />
      )
    );
    expect(host.querySelector("h2")?.textContent).toBe("Chumba cha duka");
    const boxes = host.querySelectorAll<HTMLInputElement>(".soko-room-member input");
    act(() => boxes[0]!.click());
    const typed = host.querySelector<HTMLInputElement>(".soko-room-typed input")!;
    act(() => setInput(typed, "0722 000 000"));
    act(() => host.querySelector<HTMLButtonElement>(".soko-room-typed button")!.click());
    await act(async () =>
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true }))
    );
    expect(create).toHaveBeenCalledWith({
      title: "Chumba cha duka",
      members: [
        { name: "Otieno", recipient: "+254711000000" },
        { name: "0722 000 000", recipient: "0722 000 000" }
      ],
      withHelpers: true
    });
    expect(host.textContent).toContain("Chumbani: Otieno, 0722 000 000.");
    expect(host.textContent).toContain("Daftari, Msemaji na Stoo wako chumbani.");
    expect(host.textContent).toContain(
      "Juma hakuweza kuongezwa: hayuko Grogoni bado, au huwezi kumwongeza"
    );
    act(() =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Fungua chumba")!
        .click()
    );
    expect(onOpenRoom).toHaveBeenCalledWith("room-9");
  });

  it("asks for at least one member before creating anything", async () => {
    const create = vi.fn();
    act(() =>
      root.render(
        <ShopRoomSetup
          candidates={[]}
          copy={merchantCopy("en")}
          language="en"
          onBack={vi.fn()}
          onOpenRoom={vi.fn()}
          create={create}
        />
      )
    );
    act(() => host.querySelector<HTMLInputElement>(".soko-room-helpers input")!.click());
    await act(async () =>
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true }))
    );
    expect(create).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Choose at least one person or add the helpers.");
  });
});
