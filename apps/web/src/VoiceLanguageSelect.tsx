import { useState } from "react";
import {
  readVoiceLanguage,
  saveVoiceLanguage,
  type VoiceLanguage
} from "./messaging/voice-language";

export function VoiceLanguageSelect() {
  const [language, setLanguage] = useState<VoiceLanguage>(readVoiceLanguage);
  return (
    <label>
      <span className="visually-hidden">Voice language</span>
      <select
        aria-label="Voice language"
        value={language}
        onChange={(event) => {
          const selected = event.target.value === "sw" ? "sw" : "en";
          setLanguage(selected);
          saveVoiceLanguage(selected);
        }}
      >
        <option value="en">English</option>
        <option value="sw">Kiswahili</option>
      </select>
    </label>
  );
}
