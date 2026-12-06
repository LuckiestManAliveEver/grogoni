import type { ShopHubLanguage } from "./shop-hub-copy";

/** "Wateja wanalipaje" (PaymentSettingsCard.tsx): kept out of merchant-copy, which every owner
 * screen loads, because only the Duka settings card uses it (web bundle budget). */
const en = {
  payments: {
    title: "How buyers pay",
    hint: "M-Pesa into your own till or paybill, on delivery, or later",
    mpesa: "M-Pesa",
    none: "No M-Pesa",
    till: "Till (Buy Goods)",
    paybill: "Paybill",
    number: "Number",
    account: "Account buyers type",
    stk: "Send buyers an M-Pesa prompt (needs your Daraja app)",
    stkOn: "M-Pesa prompts are on.",
    shortcode: "Daraja shortcode (head office or store number)",
    environment: "Daraja environment",
    live: "Live",
    sandbox: "Sandbox (testing)",
    consumerKey: "Consumer key",
    consumerSecret: "Consumer secret",
    passkey: "Passkey",
    keysHint: "Saved encrypted. Leave blank to keep the saved keys.",
    clearKeys: "Turn M-Pesa prompts off",
    onDelivery: "Buyers may pay on delivery",
    later: "Buyers may ask to pay later",
    laterDays: "Longest pay-later, in days",
    save: "Save",
    saved: "Saved.",
    failed: "Could not save."
  }
};

const sw: typeof en = {
  payments: {
    title: "Wateja wanalipaje",
    hint: "M-Pesa kwenye till au paybill yako, wakipokea, au baadaye",
    mpesa: "M-Pesa",
    none: "Hakuna M-Pesa",
    till: "Till (Buy Goods)",
    paybill: "Paybill",
    number: "Namba",
    account: "Akaunti wanayoandika wateja",
    stk: "Mtumie mteja ombi la M-Pesa (inahitaji app yako ya Daraja)",
    stkOn: "Maombi ya M-Pesa yamewashwa.",
    shortcode: "Shortcode ya Daraja (head office au store number)",
    environment: "Mazingira ya Daraja",
    live: "Halisi",
    sandbox: "Sandbox (majaribio)",
    consumerKey: "Consumer key",
    consumerSecret: "Consumer secret",
    passkey: "Passkey",
    keysHint: "Huhifadhiwa kwa usiri. Acha wazi kubaki na funguo zilizohifadhiwa.",
    clearKeys: "Zima maombi ya M-Pesa",
    onDelivery: "Wateja walipe wakipokea",
    later: "Wateja waombe kulipa baadaye",
    laterDays: "Siku za juu za kulipa baadaye",
    save: "Hifadhi",
    saved: "Imehifadhiwa.",
    failed: "Haikuhifadhiwa."
  }
};

export function paymentSettingsCopy(language: ShopHubLanguage) {
  return language === "sw" ? sw.payments : en.payments;
}
