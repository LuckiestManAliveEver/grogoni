import {
  agentNameForms,
  fillers,
  matchesAt,
  normalizeSpeech,
  words,
  type CallEndLanguage
} from "./voice-call-commands";
import type { VoiceDestination } from "./voice-destinations";

/**
 * Navigation phrases a live voice call acts on by itself, before anything reaches the agent:
 * "open my customers", "fungua bidhaa", "go back to the chat". Local, deterministic and instant,
 * like the call's closings (voice-call-commands.ts).
 *
 * A phrase navigates only when the WHOLE utterance is one: a verb ("open", "go to", "fungua",
 * "nipeleke kwa"), then exactly one destination the person can open right now, wrapped at most in
 * politeness, the agent's name, "my"/"the" and "page"/"screen". A bare destination ("customers")
 * is an answer, not a command, so it needs the verb. Anything more ("show me customers who owe
 * me", "open products and add sugar"), quoted speech, or a screen this person does not have goes
 * to the agent as an ordinary turn.
 */

export type { VoiceDestination } from "./voice-destinations";

export interface NavigationCommand {
  destination: VoiceDestination;
  /** The language of the verb heard, for the confirmation. */
  language: CallEndLanguage;
}

type Phrase = readonly [CallEndLanguage, string];

/** Verbs that take a destination after them. */
const verbs: readonly Phrase[] = [
  ["en", "take me back to"],
  ["en", "take me to"],
  ["en", "bring me to"],
  ["en", "go back to"],
  ["en", "navigate to"],
  ["en", "switch to"],
  ["en", "return to"],
  ["en", "go to"],
  ["en", "back to"],
  ["en", "show me"],
  ["en", "open up"],
  ["en", "bring up"],
  ["en", "open"],
  ["en", "browse"],
  ["en", "show"],
  ["en", "see"],
  ["sw", "nipeleke kwenye"],
  ["sw", "nipeleke kwa"],
  ["sw", "nenda kwenye"],
  ["sw", "nenda kwa"],
  ["sw", "rudi kwenye"],
  ["sw", "rudi kwa"],
  ["sw", "nionyeshe"],
  ["sw", "nipeleke"],
  ["sw", "onyesha"],
  ["sw", "fungua"],
  ["sw", "kuona"],
  ["sw", "nione"],
  ["sw", "nenda"]
];

/** Verbs that close the open screen and go back to the chat ("close this", "rudi"). */
const backVerbs: readonly Phrase[] = [
  ["en", "go back"],
  ["en", "close"],
  ["en", "back"],
  ["sw", "rudi nyuma"],
  ["sw", "funga"],
  ["sw", "rudi"]
];

/** What each destination is called, in either language (one word or several). */
const destinationPhrases: ReadonlyArray<readonly [VoiceDestination, string]> = [
  ["chat", "chat"],
  ["chat", "the chat"],
  ["chat", "conversation"],
  ["chat", "mazungumzo"],
  ["chat", "gumzo"],
  ["today", "today"],
  ["today", "leo"],
  ["today", "dashboard"],
  ["jobs", "jobs"],
  ["jobs", "tasks"],
  ["jobs", "kazi"],
  ["shop", "shop"],
  ["shop", "store"],
  ["shop", "shop hub"],
  ["shop", "duka"],
  ["settings", "settings"],
  ["settings", "account"],
  ["settings", "profile"],
  ["settings", "mimi"],
  ["settings", "mipangilio"],
  ["settings", "akaunti"],
  ["products", "products"],
  ["products", "product"],
  ["products", "catalogue"],
  ["products", "catalog"],
  ["products", "inventory"],
  ["products", "stock"],
  ["products", "bidhaa"],
  ["suppliers", "suppliers"],
  ["suppliers", "supplier"],
  ["suppliers", "wasambazaji"],
  ["customers", "customers"],
  ["customers", "customer"],
  ["customers", "clients"],
  ["customers", "wateja"],
  ["pos", "pos"],
  ["pos", "p o s"],
  ["pos", "point of sale"],
  ["pos", "till"],
  ["invoices", "invoices"],
  ["invoices", "invoice"],
  ["invoices", "ankara"],
  ["payments", "payments"],
  ["payments", "debts"],
  ["payments", "malipo"],
  ["payments", "madeni"],
  ["network", "network"],
  ["network", "mtandao"],
  ["imports", "purchase receipts"],
  ["imports", "receipts"],
  ["imports", "risiti"],
  ["logistics", "deliveries"],
  ["logistics", "logistics"],
  ["logistics", "usafirishaji"],
  ["reports", "reports"],
  ["reports", "report"],
  ["reports", "ripoti"],
  ["notifications", "notifications"],
  ["notifications", "alerts"],
  ["notifications", "arifa"],
  ["marketplace", "marketplace"],
  ["marketplace", "market place"],
  ["marketplace", "market"],
  ["marketplace", "shops"],
  ["marketplace", "stores"],
  ["marketplace", "soko"],
  ["marketplace", "sokoni"],
  ["marketplace", "maduka"],
  ["messages", "messages"],
  ["messages", "message history"],
  ["messages", "inbox"],
  ["messages", "chats"],
  ["messages", "conversations"],
  ["messages", "ujumbe"],
  ["messages", "jumbe"],
  ["messages", "historia ya ujumbe"],
  ["menu", "menu"],
  ["menu", "menyu"]
];

/** Words that may stand around a destination: "my", "the", "page", "yangu", "ukurasa wa". */
const frameWords = new Set([
  "the",
  "my",
  "our",
  "all",
  "this",
  "that",
  "it",
  "page",
  "screen",
  "tab",
  "section",
  "list",
  "yangu",
  "zangu",
  "wangu",
  "langu",
  "ukurasa",
  "wa",
  "la",
  "ya",
  "za",
  "hii",
  "hiyo",
  "huu"
]);

/** How people ask: "can you open…", "I want to see…", "naomba unifungulie…". */
const requestWords = new Set([
  "can",
  "could",
  "would",
  "will",
  "i",
  "id",
  "want",
  "wanna",
  "like",
  "need",
  "to",
  "lets",
  "let",
  "us",
  "quickly",
  "just",
  "naomba",
  "nataka",
  "ningependa",
  "unaweza",
  "tafadhali"
]);

/** Up to this many words: a navigation command is short. Longer utterances go to the agent. */
const maxNavigationWords = 12;

const byLength = <T extends readonly [unknown, string]>(list: readonly T[]) =>
  [...list].sort((a, b) => words(b[1]).length - words(a[1]).length);
const sortedVerbs = byLength(verbs);
const sortedBackVerbs = byLength(backVerbs);
const sortedDestinations = byLength(destinationPhrases);

/**
 * Decides whether an utterance in a live call asks to open a screen. `available` holds what this
 * person can open right now (a buyer has no stock screen; "back to the chat" needs an open screen);
 * a command for anything else is left to the agent.
 */
export function detectNavigation(
  text: string,
  available: ReadonlySet<VoiceDestination>,
  names: ReadonlyArray<string | null | undefined> = []
): NavigationCommand | null {
  if (available.size === 0) return null;
  if (/["“”«»]/u.test(text) || /(^|\s)'[^']*'(\s|$|[.,!?])/u.test(text)) return null;
  const tokens = words(normalizeSpeech(text));
  if (tokens.length === 0 || tokens.length > maxNavigationWords) return null;
  const nameForms = agentNameForms(names);
  let language: CallEndLanguage | null = null;
  let back = false;
  let destination: VoiceDestination | null = null;
  let at = 0;
  while (at < tokens.length) {
    // A destination right after its verb, or a screen named after "close" ("close products").
    if (language !== null && destination === null) {
      const named = sortedDestinations.find(([, phrase]) =>
        matchesAt(tokens, at, words(phrase), false)
      );
      if (named) {
        destination = named[0];
        at += words(named[1]).length;
        continue;
      }
    }
    if (language === null) {
      const verb =
        sortedVerbs.find(([, phrase]) => matchesAt(tokens, at, words(phrase), false)) ??
        sortedBackVerbs.find(([, phrase]) => {
          if (!matchesAt(tokens, at, words(phrase), false)) return false;
          back = true;
          return true;
        });
      if (verb) {
        language = verb[0];
        at += words(verb[1]).length;
        continue;
      }
    }
    const name = nameForms.find((form) => matchesAt(tokens, at, form, true));
    if (name) {
      at += name.length;
      continue;
    }
    const word = tokens[at]!;
    // Politeness anywhere; "my", "the", "page" only once the command has started.
    if (
      fillers.has(word) ||
      requestWords.has(word) ||
      (language !== null && frameWords.has(word))
    ) {
      at += 1;
      continue;
    }
    return null;
  }
  if (language === null) return null;
  // "close", "rudi", "close products": back to the chat. "back to customers" opens customers.
  const target = back ? "chat" : destination;
  if (target === null || !available.has(target)) return null;
  return { destination: target, language };
}

/** What each destination is called in a confirmation. */
const destinationNames: Readonly<Record<CallEndLanguage, Record<VoiceDestination, string>>> = {
  en: {
    chat: "the chat",
    today: "today's summary",
    jobs: "your jobs",
    shop: "your shop",
    settings: "your settings",
    products: "products",
    suppliers: "suppliers",
    customers: "customers",
    pos: "the till",
    invoices: "invoices",
    payments: "payments",
    network: "your network",
    imports: "purchase receipts",
    logistics: "deliveries",
    reports: "reports",
    notifications: "alerts",
    marketplace: "the marketplace",
    messages: "your messages",
    menu: "the menu"
  },
  sw: {
    chat: "mazungumzo",
    today: "muhtasari wa leo",
    jobs: "kazi zako",
    shop: "duka lako",
    settings: "mipangilio yako",
    products: "bidhaa",
    suppliers: "wasambazaji",
    customers: "wateja",
    pos: "mauzo",
    invoices: "ankara",
    payments: "malipo",
    network: "mtandao wako",
    imports: "risiti za ununuzi",
    logistics: "usafirishaji",
    reports: "ripoti",
    notifications: "arifa",
    marketplace: "soko",
    messages: "jumbe zako",
    menu: "menyu"
  }
};

/** What the call says as it navigates (fixed text, never generated). */
export function navigationConfirmation({ destination, language }: NavigationCommand): string {
  const name = destinationNames[language][destination];
  if (destination === "chat")
    return language === "sw" ? "Tumerudi kwenye mazungumzo." : "Back to the chat.";
  return language === "sw" ? `Nafungua ${name}.` : `Opening ${name}.`;
}
