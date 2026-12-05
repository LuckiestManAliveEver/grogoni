import { useEffect, useId, useState } from "react";
import {
  readKeepScreenAwake,
  saveKeepScreenAwake,
  subscribeKeepScreenAwake
} from "./wake-lock/screen-wake-preference";
import { useWakeLockSnapshot } from "./wake-lock/screen-wake-lock";

/**
 * Settings → Display → "Keep screen awake while using Grogoni" (docs/frontend/screen-wake-lock.md).
 * On by default and saved on this device. It never changes the phone's own screen timeout, and the
 * power button still locks the phone.
 */
export function KeepScreenAwakeSetting() {
  const id = useId();
  const [enabled, setEnabled] = useState(readKeepScreenAwake);
  useEffect(() => subscribeKeepScreenAwake(setEnabled), []);
  const { status } = useWakeLockSnapshot();
  const note =
    status === "unsupported"
      ? "This browser cannot keep the screen awake, so your phone's normal screen timeout applies."
      : status === "blocked"
        ? "Your phone is not allowing it right now, often because of battery saver. Grogoni tries again when you come back to it."
        : "Only while Grogoni is open and you are signed in. Your phone still locks with the power button.";
  return (
    <div className="keep-screen-awake">
      <label htmlFor={id}>
        <span>Keep screen awake while using Grogoni</span>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={enabled}
          aria-describedby={`${id}-note`}
          onChange={(event) => {
            saveKeepScreenAwake(event.target.checked);
            setEnabled(event.target.checked);
          }}
        />
      </label>
      <small id={`${id}-note`}>
        {enabled ? note : "Your phone's normal screen timeout applies."}
      </small>
    </div>
  );
}
