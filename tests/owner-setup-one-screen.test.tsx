// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("../apps/web/src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiFetch: (...args: unknown[]) => apiFetch(...args)
}));

import { BusinessSetupPanel } from "../apps/web/src/BusinessSetupPanel";
import { SecureShopPrompt, firstOrderCheckMs } from "../apps/web/src/SecureShopPrompt";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  apiFetch.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("opening a shop", () => {
  it("asks for the shop's name and the owner's phone on one screen, with one button", async () => {
    const onCreateBusiness = vi.fn();
    await act(async () =>
      root.render(
        <BusinessSetupPanel
          businessName="Mwangaza Cereals"
          language="en"
          phoneCountryCode="+254"
          phoneNumber="0712 345 678"
          statusMessage=""
          isPending={false}
          onBusinessNameChange={() => {}}
          onLanguageChange={() => {}}
          onPhoneCountryCodeChange={() => {}}
          onPhoneNumberChange={() => {}}
          onCancel={() => {}}
          onCreateBusiness={onCreateBusiness}
        />
      )
    );
    expect(host.querySelector('input[type="tel"]')).not.toBeNull();
    expect(host.textContent).toContain("Shop name");
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(onCreateBusiness).toHaveBeenCalledWith({ phoneNumber: "+254712345678", country: "KE" });
  });
});

describe("asking a new shop owner to add a PIN", () => {
  it("waits for the shop's first order", async () => {
    vi.useFakeTimers();
    apiFetch.mockResolvedValueOnce([]).mockResolvedValue([{ id: "invoice-1" }]);
    await act(async () =>
      root.render(
        <SecureShopPrompt businessId="b1" shopName="Mwangaza Cereals" onSecured={() => {}} />
      )
    );
    expect(apiFetch).toHaveBeenCalledWith("/businesses/b1/invoices");
    expect(host.textContent).toBe("");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(firstOrderCheckMs);
    });
    expect(host.textContent).toContain("Keep Mwangaza Cereals safe");
    expect(host.textContent).toContain("first order");
  });
});
