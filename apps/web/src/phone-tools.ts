/**
 * Everything the owner app's always-loaded code does with phone numbers, in one module loaded on
 * demand (loadPhoneTools in phone-tools-loader.ts). Phone parsing needs libphonenumber-js and its
 * country metadata, about 29 KiB gzip: the largest single piece the owner app would otherwise
 * download before its first screen (scripts/check-web-bundle-budgets.mjs). Each caller here runs
 * after a person acts or a request returns, so it can wait for this module.
 *
 * Panels that show a phone field (BusinessSetupPanel, RecipientPicker, PhoneSignup) import their
 * phone code directly: they are lazy themselves, so it arrives with them.
 */
export { normalizeOwnerPhoneInput } from "./phone-identity";
export { normalizedRecipient } from "./recipient-phone";
export {
  canonicalDeviceContactPhone,
  mergeDevicePhonebook,
  readDevicePhonebook
} from "./phonebook-device-cache";
export { buildSmsHandoffRequest } from "./messaging/sms-handoff";
export { contactDestination, parseDevicePhonebook } from "./device-contacts";
