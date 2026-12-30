/**
 * Call-control phrases a live voice call acts on by itself, before anything reaches the agent or
 * a model: deterministic, local and instant, so "goodbye" ends a call even when the network or
 * the model is down.
 *
 * A phrase ends the call only when the WHOLE utterance is a closing (optionally addressed to the
 * agent by name and wrapped in politeness): "Amani, hang up please", "ok thanks, bye",
 * "sawa, kata simu". Anything else is an ordinary turn for the agent: a request that merely
 * mentions a closing ("say goodbye to the customer", "don't hang up"), quoted speech
 * ("he said 'bye'"), or a closing followed by more ("bye, but first add sugar").
 */

export type CallEndLanguage = "en" | "sw";

export interface CallEndDecision {
  end: boolean;
  /** The language of the closing phrase heard, for the farewell. */
  language: CallEndLanguage | null;
  /** Whether the utterance named the agent (or a close-sounding variant of its name). */
  addressed: boolean;
}

/** Lowercase, accents removed, punctuation as spaces, apostrophes dropped ("that's" → "thats"). */
export function normalizeSpeech(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’`]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export const words = (text: string) => (text === "" ? [] : text.split(" "));

/** Closing phrases, longest first within each language so a longer match wins. */
const closings: ReadonlyArray<readonly [CallEndLanguage, string]> = (
  [
    ["en", "that is all for now"],
    ["en", "thats all for now"],
    ["en", "thats it for now"],
    ["en", "that is it for now"],
    ["en", "talk to you later"],
    ["en", "you can hang up"],
    ["en", "you can end the call"],
    ["en", "end this call"],
    ["en", "end the call"],
    ["en", "stop the call"],
    ["en", "that is all"],
    ["en", "thats all"],
    ["en", "bye for now"],
    ["en", "good bye"],
    ["en", "bye bye"],
    ["en", "hang up"],
    ["en", "end call"],
    ["en", "talk later"],
    ["en", "see you"],
    ["en", "goodbye"],
    ["en", "disconnect"],
    ["en", "bye"],
    ["sw", "kwaheri ya kuonana"],
    ["sw", "maliza mazungumzo"],
    ["sw", "unaweza kukata simu"],
    ["sw", "kata simu"],
    ["sw", "maliza simu"],
    ["sw", "funga simu"],
    ["sw", "kwa heri"],
    ["sw", "tutaonana"],
    ["sw", "nimemaliza"],
    ["sw", "kwaheri"],
    ["sw", "bai"]
  ] as const
)
  .map(([language, phrase]) => [language, phrase] as const)
  .sort((a, b) => words(b[1]).length - words(a[1]).length);

/** Words that may surround a closing (or a navigation command) without changing what it means. */
export const fillers: ReadonlySet<string> = new Set([
  "ok",
  "okay",
  "okey",
  "alright",
  "right",
  "so",
  "well",
  "now",
  "please",
  "thanks",
  "thank",
  "you",
  "hey",
  "hi",
  "and",
  "then",
  "for",
  "today",
  "very",
  "much",
  "sawa",
  "basi",
  "poa",
  "asante",
  "sana",
  "tafadhali",
  "sasa",
  "na",
  "leo",
  "haya",
  "aya"
]);

/** Up to this many words: a closing is short. Longer utterances always go to the agent. */
const maxClosingWords = 14;

/** Levenshtein distance, bounded: stops counting past `limit`. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const value = Math.min(
        previous[j]! + 1,
        row[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length]!;
}

/**
 * The forms an agent can be addressed by: each configured name or alias in full and its first
 * word ("Mama Amani" → "mama amani", "mama"; "Amani"), normalized. Generic words ("agent",
 * "assistant", "grogoni") are kept: people say "assistant, hang up".
 */
export function agentNameForms(names: ReadonlyArray<string | null | undefined>): string[][] {
  const forms = new Map<string, string[]>();
  for (const name of names) {
    const normalized = normalizeSpeech(name ?? "");
    if (normalized === "") continue;
    const parts = words(normalized);
    forms.set(normalized, parts);
    for (const part of parts)
      if (part.length >= 3 && !fillers.has(part) && !["the", "shop"].includes(part))
        forms.set(part, [part]);
  }
  for (const generic of ["assistant", "agent"]) forms.set(generic, [generic]);
  return [...forms.values()].sort((a, b) => b.length - a.length);
}

/**
 * Whether a transcribed word sounds like a name word: equal, or (for names of 5+ letters) one
 * edit away, which covers common mis-transcriptions ("Amany" for "Amani", "Wanjeru" for "Wanjiru").
 */
function soundsLike(heard: string, name: string): boolean {
  if (heard === name) return true;
  return name.length >= 5 && editDistance(heard, name, 1) <= 1;
}

/** Whether `phrase` starts at `tokens[at]`; `fuzzy` allows one wrong letter in longer name words. */
export function matchesAt(
  tokens: readonly string[],
  at: number,
  phrase: readonly string[],
  fuzzy: boolean
) {
  if (at + phrase.length > tokens.length) return false;
  return phrase.every((word, offset) =>
    fuzzy ? soundsLike(tokens[at + offset]!, word) : tokens[at + offset] === word
  );
}

/**
 * Whether the utterance addresses the agent by one of its names (anywhere in it, allowing one
 * mis-transcribed letter in longer names). Recognition only: never authentication.
 */
export function addressesAgent(text: string, names: ReadonlyArray<string | null | undefined>) {
  const tokens = words(normalizeSpeech(text));
  const forms = agentNameForms(names).filter(
    (form) => !(form.length === 1 && ["assistant", "agent"].includes(form[0]!))
  );
  return tokens.some((_, at) => forms.some((form) => matchesAt(tokens, at, form, true)));
}

/** Decides whether an utterance in a live call asks to end the call. */
export function detectCallEnd(
  text: string,
  names: ReadonlyArray<string | null | undefined> = []
): CallEndDecision {
  const none: CallEndDecision = { end: false, language: null, addressed: false };
  // Quoted speech is someone else's words ("he said "bye""), never a command.
  if (/["“”«»]/u.test(text) || /(^|\s)'[^']*'(\s|$|[.,!?])/u.test(text)) return none;
  const tokens = words(normalizeSpeech(text));
  if (tokens.length === 0 || tokens.length > maxClosingWords) return none;
  const nameForms = agentNameForms(names);
  let at = 0;
  let language: CallEndLanguage | null = null;
  let addressed = false;
  while (at < tokens.length) {
    const closing = closings.find(([, phrase]) => matchesAt(tokens, at, words(phrase), false));
    if (closing) {
      language ??= closing[0];
      at += words(closing[1]).length;
      continue;
    }
    const name = nameForms.find((form) => matchesAt(tokens, at, form, true));
    if (name) {
      addressed = true;
      at += name.length;
      continue;
    }
    if (fillers.has(tokens[at]!)) {
      at += 1;
      continue;
    }
    return none;
  }
  return language === null ? none : { end: true, language, addressed };
}

/** What the call says as it hangs up (fixed text, never generated). */
export const callFarewellText: Readonly<Record<CallEndLanguage, string>> = {
  en: "Goodbye. Ending the call now.",
  sw: "Kwaheri. Ninakata simu sasa."
};

/** The longest a farewell may hold the call open; past it the call ends anyway. */
export const callFarewellTimeoutMs = 2_500;

const yesWords: Readonly<Record<string, CallEndLanguage>> = {
  yes: "en",
  yeah: "en",
  yep: "en",
  sure: "en",
  ok: "en",
  okay: "en",
  confirm: "en",
  "go ahead": "en",
  "do it": "en",
  ndio: "sw",
  ndiyo: "sw",
  sawa: "sw",
  thibitisha: "sw",
  endelea: "sw",
  fanya: "sw"
};

/** The language of an utterance that says nothing but yes ("yes please", "ndiyo, sawa"), or null. */
export function detectSpokenYes(text: string): CallEndLanguage | null {
  const tokens = words(normalizeSpeech(text));
  let language: CallEndLanguage | null = null;
  for (let at = 0; at < tokens.length; at += 1) {
    const pair = `${tokens[at]} ${tokens[at + 1] ?? ""}`;
    const heard = yesWords[pair] ?? yesWords[tokens[at]!];
    if (heard !== undefined) {
      language ??= heard;
      if (yesWords[pair] !== undefined) at += 1;
    } else if (!fillers.has(tokens[at]!)) return null;
  }
  return language;
}

/** What the call says when a yes is spoken to a change that needs a tap. */
export const tapToConfirmText: Readonly<Record<CallEndLanguage, string>> = {
  en: "Tap Confirm on the screen and I will do it.",
  sw: "Gusa Confirm kwenye skrini, nami nitafanya."
};
