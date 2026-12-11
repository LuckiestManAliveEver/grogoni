// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InferenceProviderSummary } from "@grogoni/shared-types";

const fetchFreshJson = vi.fn();
const putJson = vi.fn();

vi.mock("../apps/web/src/api-helpers", () => ({
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args),
  putJson: (...args: unknown[]) => putJson(...args)
}));

const { AiProvidersPanel } = await import("../apps/web/src/AiProvidersPanel");
const { providerCardState } = await import("../apps/web/src/ai-providers-view");
const { readClientInferencePreferences } = await import("../apps/web/src/inference/preferences");

function provider(overrides: Partial<InferenceProviderSummary> = {}): InferenceProviderSummary {
  return {
    id: "local",
    displayName: "Local AI (this device)",
    type: "local",
    executionTarget: "browser-local",
    enabled: true,
    ...overrides
  };
}

describe("AI providers settings view rules", () => {
  it("reports device-local availability and disabled providers", () => {
    expect(providerCardState({ provider: provider(), deviceLocalAvailable: false }).status).toBe(
      "Not available on this device"
    );
    expect(providerCardState({ provider: provider(), deviceLocalAvailable: true }).status).toBe(
      "Available on this device"
    );
    expect(
      providerCardState({ provider: provider({ enabled: false }), deviceLocalAvailable: true })
    ).toEqual({ status: "Unavailable", detail: "Turned off for this deployment." });
  });
});

describe("AiProvidersPanel", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    fetchFreshJson.mockReset();
    putJson.mockReset();
  });

  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("lists the configured providers read-only; the only key is the owner's own", async () => {
    // A member who is not the owner: the own-model-key read is refused and no key field shows.
    fetchFreshJson.mockImplementation(async (path: string) => {
      if (path === "/v1/ai/providers") return { providers: [provider()] };
      if (path.endsWith("/own-model-key")) throw new Error("Forbidden");
      return { models: [] };
    });
    const root = createRoot(host);
    await act(async () =>
      root.render(<AiProvidersPanel accountId="account-1" businessId="shop-1" />)
    );

    expect(fetchFreshJson).toHaveBeenCalledWith("/v1/ai/providers");
    expect(fetchFreshJson).not.toHaveBeenCalledWith(
      expect.stringContaining("/v1/ai/provider-connections")
    );
    const article = host.querySelector("article.ai-provider-card");
    expect(article?.textContent).toContain("Local AI (this device)");
    expect(article?.textContent).toContain("Nothing is sent to a cloud provider.");
    expect(host.querySelector("input[type='password']")).toBeNull();
    for (const label of ["Connect", "Replace", "Test", "Disconnect", "Save key"]) {
      expect(
        Array.from(host.querySelectorAll("button")).some((button) => button.textContent === label)
      ).toBe(false);
    }

    await act(async () => root.unmount());
  });

  it("shows the load error instead of an empty list", async () => {
    fetchFreshJson.mockRejectedValue(new Error("Providers could not be loaded."));
    const root = createRoot(host);
    await act(async () =>
      root.render(<AiProvidersPanel accountId="account-1" businessId="shop-1" />)
    );

    expect(host.textContent).toContain("Providers could not be loaded.");
    expect(host.querySelector("article.ai-provider-card")).toBeNull();

    await act(async () => root.unmount());
  });

  it("hides the shop-device choice where the deployment has no owner-node route", async () => {
    fetchFreshJson.mockResolvedValue({ providers: [provider()] });
    const root = createRoot(host);
    await act(async () =>
      root.render(<AiProvidersPanel accountId="account-1" businessId="shop-1" />)
    );
    expect(host.textContent).not.toContain("Allow another signed-in shop device");
    await act(async () => root.unmount());
  });

  it("saves the shop-device choice where chats read it", async () => {
    vi.stubEnv("VITE_INFERENCE_OWNER_NODE_ENABLED", "true");
    fetchFreshJson.mockResolvedValue({ providers: [provider()] });
    const root = createRoot(host);
    await act(async () =>
      root.render(<AiProvidersPanel accountId="account-1" businessId="shop-1" />)
    );
    const toggle = host.querySelector<HTMLInputElement>(
      'section[aria-label="Shop devices"] input[type="checkbox"]'
    )!;
    expect(toggle.checked).toBe(false);
    expect(readClientInferencePreferences("account-1", "shop-1").ownerNodeAllowed).toBe(false);

    await act(async () => toggle.click());
    expect(toggle.checked).toBe(true);
    expect(readClientInferencePreferences("account-1", "shop-1").ownerNodeAllowed).toBe(true);
    expect(readClientInferencePreferences("account-1", "shop-2").ownerNodeAllowed).toBe(false);
    expect(host.textContent).toContain("Chats may now run on another signed-in device");

    await act(async () => toggle.click());
    expect(readClientInferencePreferences("account-1", "shop-1").ownerNodeAllowed).toBe(false);
    await act(async () => root.unmount());
  });
});
