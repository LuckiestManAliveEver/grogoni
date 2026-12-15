import { useEffect, useId, useState } from "react";
import {
  readSellerCanvas,
  saveSellerCanvas,
  subscribeSellerCanvas
} from "./seller-canvas-preference";

/**
 * Settings → Display → "One-canvas home" (docs/frontend/frontend.md, "Seller canvas"). On by
 * default and saved on this device. Off brings back the Leo · Kazi · Duka · Mimi bar.
 */
export function SellerCanvasSetting() {
  const id = useId();
  const [enabled, setEnabled] = useState(readSellerCanvas);
  useEffect(() => subscribeSellerCanvas(setEnabled), []);
  return (
    <div className="seller-canvas-setting">
      <label htmlFor={id}>
        <span>One-canvas home for my shop</span>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={enabled}
          aria-describedby={`${id}-note`}
          onChange={(event) => {
            saveSellerCanvas(event.target.checked);
            setEnabled(event.target.checked);
          }}
        />
      </label>
      <small id={`${id}-note`}>
        {enabled
          ? 'Everything happens in one conversation. Say or type "fungua mipangilio" to come back here.'
          : "Your shop uses the Leo · Kazi · Duka · Mimi bar."}
      </small>
    </div>
  );
}
