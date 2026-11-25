// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { readVoiceLanguage, saveVoiceLanguage } from "../apps/web/src/messaging/voice-language";
import { VoiceLanguageSelect } from "../apps/web/src/VoiceLanguageSelect";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("voice language", () => {
  it("remembers the choice on this device", () => {
    saveVoiceLanguage("sw");
    expect(localStorage.getItem("grogoni.voice.language")).toBe("sw");
    expect(readVoiceLanguage()).toBe("sw");
    saveVoiceLanguage("en");
    expect(readVoiceLanguage()).toBe("en");
  });

  it("offers a language choice and saves a change", async () => {
    saveVoiceLanguage("en");
    const element = document.createElement("div");
    const root = createRoot(element);
    await act(async () => root.render(createElement(VoiceLanguageSelect)));
    const select = element.querySelector("select")!;
    expect(select.getAttribute("aria-label")).toBe("Voice language");
    await act(async () => {
      select.value = "sw";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(readVoiceLanguage()).toBe("sw");
    await act(async () => root.unmount());
    saveVoiceLanguage("en");
  });
});
