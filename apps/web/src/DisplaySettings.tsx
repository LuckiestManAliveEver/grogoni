import "./menu-download.css";
import { AppearanceChoice } from "./AppearanceChoice";
import { KeepScreenAwakeSetting } from "./KeepScreenAwakeSetting";
import { SellerCanvasSetting } from "./SellerCanvasSetting";

/**
 * Settings → Display: device-only display choices, in the menu and on the settings page. The
 * one-canvas switch is for shop owners only, so the buyers' menu leaves it out.
 */
export function DisplaySettings({ sellerCanvas = false }: { sellerCanvas?: boolean } = {}) {
  return (
    <div className="display-settings">
      <AppearanceChoice />
      <KeepScreenAwakeSetting />
      {sellerCanvas ? <SellerCanvasSetting /> : null}
    </div>
  );
}
