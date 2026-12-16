import "./menu-download.css";
import { AppearanceChoice } from "./AppearanceChoice";
import { KeepScreenAwakeSetting } from "./KeepScreenAwakeSetting";

/** Settings → Display: device-only display choices, in the menu and on the settings page. */
export function DisplaySettings() {
  return (
    <div className="display-settings">
      <AppearanceChoice />
      <KeepScreenAwakeSetting />
    </div>
  );
}
