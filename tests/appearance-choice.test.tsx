// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { AppearanceChoice } from "../apps/web/src/AppearanceChoice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AppearanceChoice", () => {
  it("shows the saved choice and switches the theme at once", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    );
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<AppearanceChoice />));
    const radio = (label: string) =>
      [...host.querySelectorAll("label")]
        .find((item) => item.textContent === label)!
        .querySelector("input")!;
    expect(host.querySelector("legend")?.textContent).toBe("Appearance");
    // Light (the Soko look) is the default.
    expect(radio("Light").checked).toBe(true);
    act(() => radio("Dark").click());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("grogoni.theme")).toBe("dark");
    act(() => radio("Light").click());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("grogoni.theme")).toBe("light");
    act(() => radio("Match phone").click());
    expect(radio("Match phone").checked).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("light");
    act(() => radio("Dark").click());
    expect(document.documentElement.dataset.theme).toBe("dark");
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });
});
