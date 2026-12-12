import { useId, useState } from "react";
import { readThemePreference, saveThemePreference, type ThemePreference } from "./theme";

const choices: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match phone" }
];

/** Light, dark, or the phone's setting, saved on this device (docs/frontend/light-mode.md). */
export function AppearanceChoice() {
  const [preference, setPreference] = useState(readThemePreference);
  // Unique per instance: Settings → Display and the menu can both be in the page at once.
  const name = useId();
  return (
    <fieldset className="appearance-choice">
      <legend>Appearance</legend>
      <div className="appearance-choice-options">
        {choices.map((choice) => (
          <label key={choice.value}>
            <input
              type="radio"
              name={name}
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
