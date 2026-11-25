export type VoiceLanguage = "en" | "sw";

const storageKey = "grogoni.voice.language";
let current: VoiceLanguage = "en";

export function readVoiceLanguage(): VoiceLanguage {
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    if (saved === "en" || saved === "sw") current = saved;
    return current;
  } catch {
    return current;
  }
}

export function saveVoiceLanguage(language: VoiceLanguage): void {
  current = language;
  try {
    globalThis.localStorage?.setItem(storageKey, language);
  } catch {
    // Speech still works for this session when storage is unavailable.
  }
}
