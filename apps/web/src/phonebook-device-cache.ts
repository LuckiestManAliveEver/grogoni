import { normalizePhoneInput } from "@grogoni/shared-types";
import { getCountryCallingCode, isSupportedCountry, type CountryCode } from "libphonenumber-js";

import {
  devicePhonebookStoragePrefix as storagePrefix,
  type DevicePhonebookContact
} from "./phonebook-device-storage";

// Storage-only helpers live in phonebook-device-storage.ts, which does not load libphonenumber-js,
// so the owner app can clear and write the device copy without it. Re-exported for callers here.
export {
  clearDevicePhonebooks,
  writeDevicePhonebook,
  type DevicePhonebookContact
} from "./phonebook-device-storage";

export function devicePhonebookContactKey(contact: {
  name: string;
  phone: string | null;
  email: string | null;
}): string {
  if (contact.phone !== null) return destinationKey("phone", contact.phone);
  if (contact.email !== null) return destinationKey("email", contact.email);
  return `name:${contact.name.trim().toLowerCase()}`;
}

/**
 * Merges newly picked contacts into the device copy: the picker returns only the selection, so a
 * sync adds to what the owner picked before instead of replacing it. A re-picked contact takes
 * the new name and node.
 */
export function mergeDevicePhonebook(
  existing: DevicePhonebookContact[],
  added: DevicePhonebookContact[]
): DevicePhonebookContact[] {
  const merged = new Map(existing.map((contact) => [devicePhonebookContactKey(contact), contact]));
  for (const contact of added) {
    merged.set(devicePhonebookContactKey(contact), contact);
  }
  return [...merged.values()];
}

/** Normalize the complete identity; never merge different country codes by a digit suffix. */
export function canonicalDeviceContactPhone(value: string, defaultCountry = "KE"): string | null {
  const country: CountryCode = isSupportedCountry(defaultCountry) ? defaultCountry : "KE";
  const normalized = normalizePhoneInput({
    rawInput: value,
    selectedCountry: country,
    selectedCallingCode: getCountryCallingCode(country)
  });
  return normalized.valid ? normalized.e164 : null;
}

export function destinationKey(
  channel: "phone" | "email",
  value: string,
  defaultCountry = "KE"
): string {
  if (channel === "email") return `email:${value.trim().toLowerCase()}`;
  const canonical = canonicalDeviceContactPhone(value, defaultCountry);
  return canonical
    ? `phone:${canonical}`
    : `phone:unparsed:${value.trim().replace(/[\s().-]/gu, "")}`;
}

export function readDevicePhonebook(userId: string): DevicePhonebookContact[] {
  try {
    const raw = localStorage.getItem(storagePrefix + userId);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(isDevicePhonebookContact).map((contact) => ({
          ...contact,
          phones:
            Array.isArray(contact.phones) && contact.phones.length
              ? contact.phones.filter(
                  (phone) => typeof phone?.e164 === "string" && typeof phone?.label === "string"
                )
              : contact.phone
                ? [
                    {
                      e164: canonicalDeviceContactPhone(contact.phone) ?? contact.phone,
                      label: "Phone"
                    }
                  ]
                : []
        }))
      : [];
  } catch {
    return [];
  }
}

function isDevicePhonebookContact(value: unknown): value is DevicePhonebookContact {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const nullableString = (field: unknown) => field === null || typeof field === "string";
  return (
    typeof record.name === "string" &&
    nullableString(record.phone) &&
    nullableString(record.email) &&
    nullableString(record.nodeId)
  );
}
