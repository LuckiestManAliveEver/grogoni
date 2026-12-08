import { parsePhoneNumberFromString } from "libphonenumber-js";

/** A typed recipient as an email (lower case) or an E.164 number (Kenya by default), or null. */
export function normalizedRecipient(input: string): string | null {
  const text = input.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(text)) return text.toLowerCase();
  const number = parsePhoneNumberFromString(/^254\d{9}$/u.test(text) ? `+${text}` : text, "KE");
  return number?.isValid() ? number.number : null;
}
