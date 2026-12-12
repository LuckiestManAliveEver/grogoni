// Words for the live host feed (docs/commerce/live-host.md). A storefront has no language of its
// own, so the feed follows the visitor's browser: Swahili when it prefers Swahili, else English.

export type LiveHostLanguage = "en" | "sw";

export function liveHostLanguage(
  languages: readonly string[] = typeof navigator === "undefined"
    ? []
    : (navigator.languages ?? [navigator.language])
): LiveHostLanguage {
  return languages.some((language) => language.toLowerCase().startsWith("sw")) ? "sw" : "en";
}

const en = {
  speech: "en-KE",
  live: "Live",
  connecting: "Connecting",
  offline: "Offline",
  ask: "Ask anything...",
  askLater: "Ask once the host is live",
  askLabel: (host: string) => `Ask ${host} a question`,
  send: "Send",
  speak: "Ask by voice",
  listening: "Listening…",
  noVoice: "Voice questions need a browser that can listen. Type it instead.",
  askPrice: "Ask for price",
  addToCart: "Add to cart",
  disclosure: "AI-generated host. Answers come from the shop's product list.",
  reconnect: "Reconnect",
  again: "Go live again",
  selling: (host: string, product: string) => `${host} selling ${product}`,
  liveLabel: (host: string) => `${host} live`,
  close: "Close live",
  back: "Back to the shop",
  ready: (host: string) => `Getting ${host} ready...`,
  added: (product: string) => `${product} added to your order`
};

const sw: typeof en = {
  speech: "sw-KE",
  live: "Mubashara",
  connecting: "Inaunganisha",
  offline: "Nje ya mtandao",
  ask: "Uliza chochote...",
  askLater: "Uliza mwenyeji akishaanza",
  askLabel: (host: string) => `Muulize ${host} swali`,
  send: "Tuma",
  speak: "Uliza kwa sauti",
  listening: "Nasikiliza…",
  noVoice: "Kivinjari hiki hakiwezi kusikiliza. Andika swali lako.",
  askPrice: "Uliza bei",
  addToCart: "Weka kwenye oda",
  disclosure: "Mwenyeji ametengenezwa na AI. Majibu yanatoka kwenye orodha ya bidhaa za duka.",
  reconnect: "Unganisha tena",
  again: "Anza tena",
  selling: (host: string, product: string) => `${host} anauza ${product}`,
  liveLabel: (host: string) => `${host} mubashara`,
  close: "Funga",
  back: "Rudi dukani",
  ready: (host: string) => `${host} anajiandaa...`,
  added: (product: string) => `${product} imeongezwa kwenye oda yako`
};

export function liveHostCopy(language: LiveHostLanguage = liveHostLanguage()) {
  return language === "sw" ? sw : en;
}

const ownerEn = {
  badPhoto: "Choose a JPEG, PNG or WebP photo.",
  bigPhoto: "Choose a photo under 2 MB.",
  needConsent: "Confirm the person in the photo agreed to be your live host.",
  needPhoto: "Add a photo of your host.",
  saved: "Live host saved.",
  removed: "Live host removed.",
  eyebrow: "Live host",
  title: "AI live host",
  intro:
    "An AI video host sells your in-stock products live on your storefront and answers buyers' questions out loud, using only your product names, prices and the notes below.",
  notOn:
    " Live hosts are not switched on for Grogoni yet; your settings are saved for when they are.",
  name: "Host name",
  pronoun: "Pronoun",
  she: "She",
  he: "He",
  they: "They",
  photo: "Host photo (chest up, facing the camera, 9:16 works best)",
  photoAlt: "Live host",
  look: "What the photo shows",
  lookExample:
    "A woman in her thirties in a green kitenge top, standing behind a wooden counter of fresh fruit.",
  notes: "Shop notes the host may say",
  notesExample: "We deliver within Westlands the same day. Open 8am to 8pm. Pay by M-Pesa.",
  consent: "The person in this photo agreed to be shown as an AI live host for this shop.",
  saving: "Saving...",
  save: "Save live host",
  remove: "Remove live host",
  sayIt: "Say it",
  sayItLabel: (field: string) => `Say it: ${field}`,
  watch: "Watch live",
  watchLabel: (host: string) => `Watch ${host} live`
};

const ownerSw: typeof ownerEn = {
  badPhoto: "Chagua picha ya JPEG, PNG au WebP.",
  bigPhoto: "Chagua picha iliyo chini ya MB 2.",
  needConsent: "Thibitisha kwamba mtu aliye kwenye picha amekubali kuwa mwenyeji wako.",
  needPhoto: "Ongeza picha ya mwenyeji wako.",
  saved: "Mwenyeji amehifadhiwa.",
  removed: "Mwenyeji ameondolewa.",
  eyebrow: "Mwenyeji mubashara",
  title: "Mwenyeji wa AI mubashara",
  intro:
    "Mwenyeji wa video wa AI anauza bidhaa zako zilizopo mubashara kwenye duka lako la mtandaoni na kujibu maswali ya wateja kwa sauti, akitumia majina, bei na maelezo yako hapa chini tu.",
  notOn: " Wenyeji mubashara bado hawajawashwa kwenye Grogoni; mipangilio yako imehifadhiwa.",
  name: "Jina la mwenyeji",
  pronoun: "Kiwakilishi",
  she: "Yeye (mwanamke)",
  he: "Yeye (mwanaume)",
  they: "Wao",
  photo: "Picha ya mwenyeji (kifua kwenda juu, akiangalia kamera, 9:16 ni bora)",
  photoAlt: "Mwenyeji mubashara",
  look: "Picha inaonyesha nini",
  lookExample:
    "Mwanamke wa miaka thelathini mwenye kitenge cha kijani, amesimama nyuma ya kaunta ya matunda.",
  notes: "Maelezo ya duka mwenyeji anaweza kusema",
  notesExample:
    "Tunafikisha Westlands siku hiyo hiyo. Tunafungua saa 2 asubuhi hadi saa 2 usiku. Lipa kwa M-Pesa.",
  consent: "Mtu aliye kwenye picha hii amekubali kuonyeshwa kama mwenyeji wa AI wa duka hili.",
  saving: "Inahifadhi...",
  save: "Hifadhi mwenyeji",
  remove: "Ondoa mwenyeji",
  sayIt: "Sema",
  sayItLabel: (field: string) => `Sema: ${field}`,
  watch: "Tazama mubashara",
  watchLabel: (host: string) => `Mtazame ${host} mubashara`
};

/** The owner's settings card follows the owner's app language; "Watch live" the visitor's. */
export function ownerLiveHostCopy(language: LiveHostLanguage) {
  return language === "sw" ? ownerSw : ownerEn;
}
