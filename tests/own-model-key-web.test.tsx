// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The owner's own model key card (docs/agents/own-model-key.md): hidden from anyone the server
// refuses, off until turned on, and the key is sent once and never shown.

const fetchFreshJson = vi.fn();
const putJson = vi.fn();
const deleteJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  putJson: (...args: unknown[]) => putJson(...args),
  deleteJson: (...args: unknown[]) => deleteJson(...args)
}));

const { OwnModelKeyCard } = await import("../apps/web/src/OwnModelKeyCard");

const off = {
  businessId: "shop-1",
  provider: "openrouter",
  configured: false,
  enabled: false,
  hint: null,
  updatedAt: null
};

async function flush() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("OwnModelKeyCard", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetchFreshJson.mockReset();
    putJson.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows nothing to someone who is not the owner", async () => {
    fetchFreshJson.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    await act(async () => {
      root.render(<OwnModelKeyCard businessId="shop-1" />);
      await flush();
    });
    expect(host.querySelector(".soko-model-key")).toBeNull();
  });

  it("starts off, then saves and turns on the owner's key", async () => {
    fetchFreshJson.mockResolvedValue(off);
    putJson.mockResolvedValue({ ...off, configured: true, enabled: true, hint: "WXYZ" });
    await act(async () => {
      root.render(<OwnModelKeyCard businessId="shop-1" />);
      await flush();
    });
    const card = host.querySelector(".soko-model-key")!;
    expect(card.textContent).toContain("Off · your shop uses Soko's model");
    const [keyInput, useBox] = [...card.querySelectorAll<HTMLInputElement>("input")];
    expect(keyInput!.type).toBe("password");
    expect(useBox!.disabled).toBe(true);
    act(() => typeInto(keyInput!, "sk-or-v1-0123456789abcdefWXYZ"));
    act(() => useBox!.click());
    await act(async () => {
      card.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
      await flush();
    });
    expect(putJson).toHaveBeenCalledWith("/businesses/shop-1/own-model-key", {
      enabled: true,
      apiKey: "sk-or-v1-0123456789abcdefWXYZ"
    });
    expect(card.textContent).toContain("On · chats run on your OpenRouter key (…WXYZ)");
    expect(keyInput!.value).toBe("");
  });
});
