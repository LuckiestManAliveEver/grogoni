import { useState } from "react";
import { readThemePreference, saveThemePreference, type ThemePreference } from "./theme";

const choices: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "Match phone" }
];

/** Light, dark, or the phone's setting, saved on this device (docs/frontend/light-mode.md). */
export function AppearanceChoice() {
  const [preference, setPreference] = useState(readThemePreference);
  return (
    <fieldset className="appearance-choice">
      <legend>Appearance</legend>
      <div className="appearance-choice-options">
        {choices.map((choice) => (
          <label key={choice.value}>
            <input
              type="radio"
              name="appearance"
              value={choice.value}
              checked={preference === choice.value}
              onChange={() => {
                saveThemePreference(choice.value);
                setPreference(choice.value);
              }}
            />
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
