// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StorefrontPreviewCard } from "../apps/web/src/StorefrontPreviewCard";

describe("StorefrontPreviewCard", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows the public commerce address under the business name, not the raw grogoniId", () => {
    act(() => {
      root = createRoot(host);
      root.render(
        <StorefrontPreviewCard
          businessName="Mama Mboga"
          grogoniId="grogoni.mama-mboga"
          onBack={() => {}}
          onDraft={() => {}}
          onDone={() => {}}
        />
      );
    });

    expect(host.textContent).toContain("mama-mboga@grogoni.com");
    expect(host.textContent).not.toContain("grogoni.mama-mboga");
  });

  it("shows only the welcome, three quick questions, a message box and the try-it button", () => {
    const drafts: string[] = [];
    let closed = 0;
    const opened: string[] = [];
    const originalOpen = window.open;
    window.open = ((url?: string | URL) => {
      opened.push(String(url));
      return null;
    }) as typeof window.open;
    act(() => {
      root = createRoot(host);
      root.render(
        <StorefrontPreviewCard
          businessName="Mama Mboga"
          grogoniId="grogoni.mama-mboga"
          onBack={() => {}}
          onDraft={(text) => drafts.push(text)}
          onDone={() => (closed += 1)}
        />
      );
    });

    expect(host.textContent).toContain("Karibu! Ask about stock, prices or delivery.");
    const labels = [...host.querySelectorAll("button")].map((b) => b.textContent);
    expect(labels).toEqual([
      "",
      "What's in stock?",
      "Prices",
      "Delivery",
      "Message Mama Mboga…",
      "Try it as a customer"
    ]);

    const button = (label: string) =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;
    act(() => button("What's in stock?").click());
    act(() => button("Delivery").click());
    act(() => button("Message Mama Mboga…").click());
    act(() => button("Try it as a customer").click());

    window.open = originalOpen;

    expect(drafts).toEqual([
      "Hello Mama Mboga, what do you have in stock?",
      "Hello Mama Mboga, do you deliver today?",
      "Hello Mama Mboga, "
    ]);
    expect(closed).toBe(3);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("mama-mboga");
  });
});
