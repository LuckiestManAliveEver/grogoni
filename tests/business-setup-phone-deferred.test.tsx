// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ApiHelpers from "../apps/web/src/api-helpers";

/**
 * Registering a shop normalizes its phone number with phone parsing, which now loads on demand
 * (phone-tools-loader.ts) instead of with the owner app. Both ways in, the setup form and the
 * marketplace agent's chat, must still send the server the normalized number, and a failed load
 * on the form must say so instead of registering nothing in silence.
 */
vi.mock("../apps/web/src/api-helpers", async () => {
  const actual = await vi.importActual<typeof ApiHelpers>("../apps/web/src/api-helpers");
  return { ...actual, getJson: vi.fn(), postJson: vi.fn(), putJson: vi.fn() };
});
const phoneTools = vi.hoisted(() => ({ fail: false }));
vi.mock("../apps/web/src/phone-tools-loader", () => ({
  loadPhoneTools: async () => {
    if (phoneTools.fail) throw new TypeError("Failed to fetch dynamically imported module");
    return import("../apps/web/src/phone-tools");
  }
}));

const { postJson } = await import("../apps/web/src/api-helpers");
const { useBusinessSetupState } = await import("../apps/web/src/hooks/useBusinessSetupState");
type Setup = ReturnType<typeof useBusinessSetupState>;

describe("shop registration with phone parsing loaded on demand", () => {
  let host: HTMLDivElement;
  let root: Root;
  let setup: Setup | null = null;
  const setStatusMessage = vi.fn();

  function Harness() {
    setup = useBusinessSetupState({
      setBusiness: vi.fn(),
      setSession: vi.fn(),
      setAgentSettings: vi.fn(),
      setMode: vi.fn(),
      setView: vi.fn(),
      refreshSession: vi.fn(async () => undefined),
      setConversationInbox: vi.fn(),
      setActiveConversationId: vi.fn(),
      loadConversationThread: vi.fn(async () => undefined),
      setStatusMessage,
      business: null,
      session: { account: { id: "account-1" } } as never,
      initialSetupDraft: { businessName: "Mama Mboga", language: "en" },
      initialCountryCode: "KE" as never,
      registerReset: () => undefined
    });
    return null;
  }

  beforeEach(async () => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    phoneTools.fail = false;
    localStorage.clear();
    setStatusMessage.mockClear();
    vi.mocked(postJson).mockReset();
    // Stop at the server's reply: these tests are about what was sent.
    vi.mocked(postJson).mockRejectedValue(new Error("stop here"));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const sentPhone = () =>
    (vi.mocked(postJson).mock.calls.find(([path]) => path === "/businesses")?.[1] ?? {}) as {
      phoneNumber?: string;
      phoneCountry?: string;
    };

  it("sends the setup form's number normalized", async () => {
    await act(async () => setup!.setShopPhoneNumber("0712 345678"));
    await act(async () => setup!.createBusiness());
    expect(sentPhone()).toMatchObject({ phoneNumber: "+254712345678", phoneCountry: "KE" });
  });

  it("sends the chat's number normalized, and none when the chat gave none", async () => {
    await act(async () =>
      setup!
        .registerShopFromChat({ name: "Mama Mboga", phoneNumber: "0712 345678" })
        .catch(() => undefined)
    );
    expect(sentPhone()).toMatchObject({ phoneNumber: "+254712345678", phoneCountry: "KE" });

    vi.mocked(postJson).mockClear();
    await act(async () =>
      setup!.registerShopFromChat({ name: "Mama Mboga", phoneNumber: null }).catch(() => undefined)
    );
    expect(sentPhone()).not.toHaveProperty("phoneNumber");
  });

  it("tells the person when phone parsing cannot load, and registers nothing", async () => {
    phoneTools.fail = true;
    await act(async () => setup!.setShopPhoneNumber("0712 345678"));
    await act(async () => setup!.createBusiness());
    expect(postJson).not.toHaveBeenCalledWith("/businesses", expect.anything());
    expect(setStatusMessage).toHaveBeenCalledTimes(1);
  });
});
