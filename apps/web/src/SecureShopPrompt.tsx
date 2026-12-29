import { useEffect, useState, type FormEvent } from "react";
import { browserSupportsWebAuthn } from "./browser-passkeys";
import { apiFetch } from "./lib/api";
import { usePasskeyEnrollment } from "./usePasskeyEnrollment";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./secure-shop-prompt.css";

/** How often a new shop checks whether its first order has come in. */
export const firstOrderCheckMs = 60_000;

/** How long "Not now" keeps the prompt away on this device before asking once more. */
export const secureShopSnoozeMs = 3 * 24 * 60 * 60_000;
const snoozeKey = (businessId: string) => `grogoni.secure-shop-snoozed:${businessId}`;

function isSnoozed(businessId: string, now = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(snoozeKey(businessId)));
    return Number.isFinite(at) && at > 0 && now - at < secureShopSnoozeMs;
  } catch {
    return false;
  }
}

function snooze(businessId: string) {
  try {
    localStorage.setItem(snoozeKey(businessId), String(Date.now()));
  } catch {
    // Private mode without storage: "Not now" then lasts for this visit only.
  }
}

/**
 * Whether the shop has had an order (an invoice, from its shop link or a sale). Checked until the
 * first one arrives; false while unknown, so nothing is shown on a failed check.
 */
function useHasFirstOrder(businessId: string): boolean {
  const [hasOrder, setHasOrder] = useState(false);
  useEffect(() => {
    if (hasOrder) return;
    let active = true;
    const check = async () => {
      try {
        const invoices = await apiFetch<unknown[]>(
          `/businesses/${encodeURIComponent(businessId)}/invoices`
        );
        if (active && invoices.length > 0) setHasOrder(true);
      } catch {
        // Checked again on the next tick.
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), firstOrderCheckMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [businessId, hasOrder]);
  return hasOrder;
}

/**
 * A guest who owns a shop has no way back in if this browser's data is lost. Registering a shop is
 * something they started, so it is the one time a guest is asked to add a sign-in. It is asked once
 * the shop has its first order, when there is something worth keeping, not while it is being set
 * up.
 */
export function SecureShopPrompt({
  businessId,
  shopName,
  onSecured
}: {
  businessId: string;
  shopName: string;
  onSecured: () => void | Promise<void>;
}) {
  const hasOrder = useHasFirstOrder(businessId);
  // "Not now" is remembered on this device, so the prompt does not return on every reload.
  const [dismissed, setDismissed] = useState(() => isSnoozed(businessId));
  // One line until tapped: it arrives with the first order, which must not be covered.
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const enrollment = usePasskeyEnrollment({ onCreated: onSecured });
  if (dismissed || !hasOrder) return null;

  async function createPin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await apiFetch("/auth/pin/setup", {
        method: "POST",
        body: { pin, pinConfirmation: pin }
      });
      await onSecured();
    } catch (error) {
      setMessage(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const pending = busy || enrollment.busy;
  const notNow = () => {
    snooze(businessId);
    setDismissed(true);
  };
  if (!open) {
    return (
      <section className="secure-shop-prompt" data-compact aria-label="Secure your shop">
        <strong>Keep {shopName} safe if this phone is lost</strong>
        <button type="button" onClick={() => setOpen(true)}>
          Add a log-in
        </button>
        <button type="button" className="secondary" onClick={notNow}>
          Not now
        </button>
      </section>
    );
  }
  return (
    <section className="record-form secure-shop-prompt" aria-label="Secure your shop">
      <strong>Keep {shopName} safe</strong>
      <p>
        Your shop has its first order. Add a way to log in, so clearing this browser or losing this
        phone does not lose it.
      </p>
      {browserSupportsWebAuthn() ? (
        <button type="button" disabled={pending} onClick={() => void enrollment.enroll()}>
          {enrollment.busy ? "Creating passkey…" : "Create passkey"}
        </button>
      ) : null}
      <form className="auth-fields" onSubmit={(event) => void createPin(event)}>
        <label>
          Or create a 4-digit PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/gu, ""))}
          />
        </label>
        <button type="submit" disabled={pending || pin.length !== 4}>
          {busy ? "Saving…" : "Create PIN"}
        </button>
      </form>
      <button type="button" className="secondary" disabled={pending} onClick={notNow}>
        Not now
      </button>
      {enrollment.stepUpForm}
      {message || enrollment.message ? <p role="alert">{message || enrollment.message}</p> : null}
    </section>
  );
}
