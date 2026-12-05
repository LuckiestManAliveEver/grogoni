/**
 * Classifies incoming SMS that must never enter a Grogoni conversation or an agent context
 * (Phase 9): one-time codes, banking and mobile-money notifications, password recovery and
 * authentication messages. This runs on the Grogoni backend AFTER the phone has transmitted the
 * message: it prevents storage and agent exposure, it does not prevent transmission. Upstream
 * Android SMS Gateway v1.79.5 cannot filter before sending (see audit.md).
 */
export type SensitiveSmsCategory =
  "one_time_code" | "mobile_money" | "banking" | "account_security" | "short_code_sender";

const patterns: { category: SensitiveSmsCategory; pattern: RegExp }[] = [
  {
    category: "one_time_code",
    pattern:
      /\b(otp|one[- ]time|verification|verify|security|confirmation|login|sign[- ]?in|auth(entication)?)\s*(code|pin|password|number)?\b[^\n]{0,40}\b\d{4,8}\b|\b\d{4,8}\b[^\n]{0,40}\b(is your|ni nambari|code|otp)\b|<#>/iu
  },
  {
    category: "mobile_money",
    pattern:
      /\b(m-?pesa|mpesa|airtel money|t-?kash|fuliza|m-?shwari|kcb m-?pesa|hustler fund|paybill|till number|lipa na)\b|\b[A-Z0-9]{10}\s+confirmed\b|\bconfirmed\.?\s*(ksh|kes)\b|\b(ksh|kes)\s?[\d,]+(\.\d{2})?\s+(sent|received|paid|withdrawn|deposited)/iu
  },
  {
    category: "banking",
    pattern:
      /\b(a\/c|acct|account)\b[^\n]{0,30}\b(debited|credited|balance)\b|\bavailable balance\b|\b(card ending|ending in)\s*\d{4}\b|\b(equity|kcb|co-?op|absa|stanbic|ncba|dtb|i&m|family bank)\b[^\n]{0,40}\b(debited|credited|transaction|balance)\b/iu
  },
  {
    category: "account_security",
    pattern:
      /\b(password|passcode|pin)\b[^\n]{0,30}\b(reset|recover|change|changed)\b|\breset (your )?password\b|\bdo not share\b|\busishiriki\b|\bnever share\b/iu
  }
];

export function classifySensitiveSms(sender: string, text: string): SensitiveSmsCategory | null {
  // Alphanumeric or short-code senders are institutions, never a person replying to a shop.
  if (!/^\+?\d{7,15}$/u.test(sender.replace(/[\s-]/gu, ""))) return "short_code_sender";
  for (const { category, pattern } of patterns) {
    if (pattern.test(text)) return category;
  }
  return null;
}
