// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The live host in the Soko redesign (docs/commerce/live-host.md): Swahili words for visitors
// whose browser prefers Swahili and for Swahili-speaking owners, and questions asked by voice.

const fetchFreshJson = vi.fn();
vi.mock("../apps/web/src/api-helpers", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchFreshJson: (...args: unknown[]) => fetchFreshJson(...args)
}));
const merchantLanguage = vi.fn(() => "sw" as const);
vi.mock("../apps/web/src/merchant-copy", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  merchantLanguage: () => merchantLanguage()
}));

const { liveHostLanguage, liveHostCopy, ownerLiveHostCopy } =
  await import("../apps/web/src/live-host-copy");
const { startVoiceInput } = await import("../apps/web/src/chat-message-plumbing");
const { LiveHostSettingsCard } = await import("../apps/web/src/LiveHostSettingsCard");

describe("live host words", () => {
  it("follows the visitor's browser: Swahili when it prefers Swahili", () => {
    expect(liveHostLanguage(["sw-KE", "en"])).toBe("sw");
    expect(liveHostLanguage(["en-KE", "sw"])).toBe("sw");
    expect(liveHostLanguage(["en-US"])).toBe("en");
    expect(liveHostCopy("sw").addToCart).toBe("Weka kwenye oda");
    expect(liveHostCopy("sw").speech).toBe("sw-KE");
    expect(ownerLiveHostCopy("sw").watch).toBe("Tazama mubashara");
  });

  it("listens for a voice question in the feed's language", () => {
    const started: { lang: string }[] = [];
    class FakeRecognition {
      lang = "";
      interimResults = true;
      onresult: ((event: { results: { 0: { transcript: string } }[] }) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        started.push({ lang: this.lang });
        this.onresult?.({ results: [{ 0: { transcript: "Mnafikisha Roysambu?" } }] });
      }
      stop() {}
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    const heard: string[] = [];
    startVoiceInput((text) => heard.push(text), undefined, undefined, "sw-KE");
    expect(started).toEqual([{ lang: "sw-KE" }]);
    expect(heard).toEqual(["Mnafikisha Roysambu?"]);
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });
});

describe("live host settings in Swahili", () => {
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

  it("speaks to a Swahili owner in Swahili", async () => {
    fetchFreshJson.mockResolvedValue({ platformEnabled: false, profile: null, photoUrl: null });
    await act(async () => root.render(<LiveHostSettingsCard businessId="shop-1" />));
    expect(host.querySelector("h3")?.textContent).toBe("Mwenyeji wa AI mubashara");
    expect(host.textContent).toContain("bado hawajawashwa");
    expect(host.querySelector("button[type=submit]")?.textContent).toBe("Hifadhi mwenyeji");
  });

  it("fills the shop notes by voice, after what is typed", async () => {
    class FakeRecognition {
      lang = "";
      interimResults = true;
      onresult: ((event: { results: { 0: { transcript: string } }[] }) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        expect(this.lang).toBe("sw-KE");
        this.onresult?.({ results: [{ 0: { transcript: "Lipa kwa M-Pesa." } }] });
        this.onend?.();
      }
      stop() {}
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeRecognition;
    fetchFreshJson.mockResolvedValue({
      platformEnabled: true,
      profile: {
        name: "Amina",
        pronoun: "she",
        look: "A woman at a counter.",
        shopNotes: "Tunafungua saa 1."
      },
      photoUrl: null
    });
    await act(async () => root.render(<LiveHostSettingsCard businessId="shop-1" />));
    const sayNotes = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Sema: Maelezo ya duka mwenyeji anaweza kusema"]'
    )!;
    await act(async () => sayNotes.click());
    const notes = [...host.querySelectorAll("textarea")].at(-1)!;
    expect(notes.value).toBe("Tunafungua saa 1. Lipa kwa M-Pesa.");
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });
});
