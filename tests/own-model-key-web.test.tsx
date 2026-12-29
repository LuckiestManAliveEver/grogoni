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
  updatedAt: null,
  paused: null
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
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.endsWith("/spend")
        ? {
            status: "accepted",
            manageUrl: "https://example.invalid/keys",
            spend: {
              limit: 20,
              limitRemaining: 12.5,
              limitReset: "monthly",
              usageDaily: 0.4,
              usageMonthly: 7.5
            }
          }
        : off
    );
    putJson.mockResolvedValue({
      ...off,
      configured: true,
      enabled: true,
      hint: "WXYZ",
      updatedAt: "2026-12-12T00:00:00.000Z"
    });
    await act(async () => {
      root.render(<OwnModelKeyCard businessId="shop-1" />);
      await flush();
    });
    const card = host.querySelector(".soko-model-key")!;
    expect(card.textContent).toContain("Off · your shop uses Grogoni's model");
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
    // The key's own OpenRouter limit is the spending cap.
    await act(async () => {
      await flush();
    });
    expect(card.querySelector(".soko-model-key-spend")?.textContent).toContain(
      "Spent this month: $7.50 · limit $20.00 (monthly)."
    );
  });

  it("says when the key paused itself and lets the owner save it again", async () => {
    fetchFreshJson.mockImplementation(async (path: string) =>
      path.endsWith("/spend")
        ? { status: "accepted", spend: null, manageUrl: "https://example.invalid/keys" }
        : { ...off, configured: true, enabled: true, hint: "WXYZ", paused: "out_of_credit" }
    );
    await act(async () => {
      root.render(<OwnModelKeyCard businessId="shop-1" />);
      await flush();
      await flush();
    });
    const card = host.querySelector(".soko-model-key")!;
    expect(card.querySelector(".is-paused")?.textContent).toContain("ran out of credit");
    expect(card.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(false);
  });
});
