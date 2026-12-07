import { useState, type FormEvent } from "react";

import type { CountryCode } from "libphonenumber-js";

import { normalizeOwnerPhoneInput } from "./phone-identity";
import { PhoneNumberField } from "./PhoneNumberField";

import { AuthenticationActionMessage } from "./AuthenticationActionMessage";

import {
  type CountryDialCode,
  type SupportedLanguage,
  phoneCountryOptions
} from "./grogoni-application-shared";

import { getCountryDialCode, getCountryDialCodeByCountry } from "./country-dial-codes";

import { getErrorMessage } from "./chat-message-plumbing";
import { useScreenWakeLock } from "./wake-lock/screen-wake-lock";

export interface BusinessSetupPanelProps {
  businessName: string;
  language: SupportedLanguage;
  phoneCountryCode: CountryDialCode;
  phoneNumber: string;
  statusMessage: string;
  isPending: boolean;
  onBusinessNameChange: (businessName: string) => void;
  onLanguageChange: (language: SupportedLanguage) => void;
  onPhoneCountryCodeChange: (countryCode: CountryDialCode) => void;
  onPhoneNumberChange: (phoneNumber: string) => void;
  onCancel: () => void;
  /** Registers the shop with the owner's phone, both from this one screen. */
  onCreateBusiness: (phone: { phoneNumber: string; country: CountryCode }) => void;
}

/**
 * Opening a shop is one screen: its name and the owner's phone together, one button. The phone is
 * saved with the shop (POST /businesses takes it), so there is no separate phone step.
 */
export function BusinessSetupPanel(props: BusinessSetupPanelProps) {
  // Screen stays awake while open: setting up a shop (docs/frontend/screen-wake-lock.md).
  useScreenWakeLock("onboarding");
  const [phoneError, setPhoneError] = useState("");
  const selectedCountry = getCountryDialCode(props.phoneCountryCode);

  function openShop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let phoneNumber: string;
    try {
      phoneNumber = normalizeOwnerPhoneInput(props.phoneNumber, selectedCountry.countryCode);
    } catch (error) {
      setPhoneError(getErrorMessage(error));
      return;
    }
    setPhoneError("");
    props.onPhoneNumberChange(phoneNumber);
    props.onCreateBusiness({ phoneNumber, country: selectedCountry.countryCode });
  }

  return (
    <main className="setup-grid business-setup-grid">
      <form className="panel auth-card" onSubmit={openShop}>
        <div className="section-heading">
          <p className="eyebrow">Open your shop</p>
          <h2>Your shop&apos;s name and your phone</h2>
          <p>
            Your phone number is for recovering your shop and for customer support in the last
            resort. It is not shown to customers unless you choose to in your shop settings.
          </p>
        </div>
        <label>
          Shop name
          <input
            autoFocus
            value={props.businessName}
            onChange={(event) => props.onBusinessNameChange(event.target.value)}
            placeholder="For example, Mwangaza Cereals"
          />
        </label>
        <PhoneNumberField
          country={selectedCountry.countryCode}
          countries={phoneCountryOptions}
          value={props.phoneNumber}
          error={phoneError}
          helpText="Your phone number is required to register and recover your shop."
          onCountryChange={(country) => {
            props.onPhoneCountryCodeChange(getCountryDialCodeByCountry(country).code);
            setPhoneError("");
          }}
          onValueChange={(value) => {
            props.onPhoneNumberChange(value);
            setPhoneError("");
          }}
        />
        <label>
          Language
          <select
            value={props.language}
            onChange={(event) => props.onLanguageChange(event.target.value as SupportedLanguage)}
          >
            <option value="en">English</option>
            <option value="sw">Swahili</option>
          </select>
        </label>
        <div className="compact-actions">
          <button
            type="submit"
            disabled={
              !props.businessName.trim() || props.phoneNumber.trim().length === 0 || props.isPending
            }
            aria-busy={props.isPending}
          >
            {props.isPending ? "Opening your shop…" : "Open my shop"}
          </button>
          <button className="secondary" type="button" onClick={props.onCancel}>
            Not now
          </button>
        </div>
        <p className="setup-status" role="status" aria-live="polite">
          <AuthenticationActionMessage message={props.statusMessage} />
        </p>
      </form>
    </main>
  );
}
