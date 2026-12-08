// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MarketplaceOnboardingView } from "../packages/shared-types/src";
import { ProductNestedEditor } from "../apps/web/src/CatalogueNestedCard";
import { emptyProductForm } from "../apps/web/src/grogoni-application-shared";
import { ApiRequestError } from "../apps/web/src/lib/api";
import {
  MarketplaceOnboardingCard,
  type OnboardingApi
} from "../apps/web/src/MarketplaceOnboardingCard";
import { createDefaultProductFieldDrafts } from "../apps/web/src/owner-app-bootstrap";
import { busyServerMessage, getUserFacingErrorMessage } from "../apps/web/src/user-facing-error";
import { defaultProductFieldDefinitions } from "../services/api/src/cp2/domains/sales/shared";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function view(overrides: Partial<MarketplaceOnboardingView>): MarketplaceOnboardingView {
  return {
    participantRoles: ["small_business"],
    needsShop: true,
    steps: {
      account: "done",
      consent: "done",
      shop: "done",
      agent: "pending",
      marketplace: "not_needed",
      handover: "pending"
    },
    nextStep: "provision_agent",
    businessId: "shop-1",
    businessDescription: null,
    status: "in_progress",
    completedAt: null,
    introduction: null,
    ...overrides
  };
}

const done = view({ nextStep: null, status: "completed", introduction: null });

async function renderCard(api: OnboardingApi) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <MarketplaceOnboardingCard
        hasBusiness
        onCreateShop={() => undefined}
        api={api}
        retryDelaysMs={[20, 20]}
      />
    );
  });
  return { host, root };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 80)));

describe("a busy server during shop handover", () => {
  it("retries quietly, showing Retrying… and never Failed to fetch", async () => {
    let calls = 0;
    const seen: string[] = [];
    const api: OnboardingApi = {
      load: async () => view({}),
      update: async () => view({}),
      provision: async () => {
        calls += 1;
        if (calls === 1) throw new TypeError("Failed to fetch");
        return view({ nextStep: "handover" });
      },
      handover: async () => done
    };
    const { host, root } = await renderCard(api);
    seen.push(host.textContent ?? "");
    await settle();
    seen.push(host.textContent ?? "");

    expect(seen[0]).toContain("Retrying…");
    expect(calls).toBe(2);
    expect(seen.join(" ")).not.toContain("Failed to fetch");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    act(() => root.unmount());
  });

  it("shows plain words and Try again once the retries run out", async () => {
    let calls = 0;
    const api: OnboardingApi = {
      load: async () => view({}),
      update: async () => view({}),
      provision: async () => {
        calls += 1;
        throw new ApiRequestError(503, "upstream connect error");
      },
      handover: async () => done
    };
    const { host, root } = await renderCard(api);
    await settle();

    expect(calls).toBe(3);
    expect(host.textContent).not.toContain("Retrying…");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(busyServerMessage);
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toContain("Try again");
    act(() => root.unmount());
  });

  it("does not retry an error the server explained", async () => {
    let calls = 0;
    const api: OnboardingApi = {
      load: async () => view({}),
      update: async () => view({}),
      provision: async () => {
        calls += 1;
        throw new ApiRequestError(409, "This shop already has an assistant.");
      },
      handover: async () => done
    };
    const { host, root } = await renderCard(api);
    await settle();

    expect(calls).toBe(1);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "This shop already has an assistant."
    );
    act(() => root.unmount());
  });
});

describe("user-facing error words", () => {
  it("calls an overloaded or rate-limited server busy", () => {
    expect(getUserFacingErrorMessage(new ApiRequestError(503, "Service Unavailable"))).toBe(
      busyServerMessage
    );
    expect(getUserFacingErrorMessage(new ApiRequestError(502, "Bad Gateway"))).toBe(
      busyServerMessage
    );
    expect(getUserFacingErrorMessage(new ApiRequestError(429, "Too Many Requests"))).toBe(
      busyServerMessage
    );
  });

  it("keeps Grogoni's own explanation for a coded 5xx", () => {
    expect(
      getUserFacingErrorMessage(
        new ApiRequestError(503, "Voice is not available on this server.", {
          code: "voice_unavailable"
        })
      )
    ).toBe("Voice is not available on this server.");
  });

  it("never shows Failed to fetch", () => {
    expect(getUserFacingErrorMessage(new TypeError("Failed to fetch"))).not.toContain(
      "Failed to fetch"
    );
  });
});

describe("adding a product", () => {
  const html = renderToStaticMarkup(
    <ProductNestedEditor
      fields={[]}
      form={{ ...emptyProductForm, name: "Maize" }}
      isEdit={false}
      products={[]}
      onAddField={() => undefined}
      onBack={() => undefined}
      onChangeForm={() => undefined}
      onEditProduct={() => undefined}
      onSave={() => Promise.resolve()}
    />
  );

  it("marks SKU optional and offers bag as a unit", () => {
    expect(html).toContain("SKU (optional)");
    expect(html).not.toContain("SKU *");
    expect(html).toContain('<option value="bag">bag</option>');
  });

  it("can be saved with a name and no SKU", () => {
    expect(html).toMatch(/<button[^>]*>Save<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/);
  });

  it("does not require SKU in a new shop's product fields", () => {
    expect(defaultProductFieldDefinitions().find((field) => field.id === "sku")?.required).toBe(
      false
    );
    expect(createDefaultProductFieldDrafts().find((field) => field.id === "sku")?.required).toBe(
      false
    );
  });
});
